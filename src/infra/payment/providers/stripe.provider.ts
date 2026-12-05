import { Injectable } from '@nestjs/common'
import crypto from 'crypto'

import { IHttpAdapter } from '@/infra/http'
import { ISecretsAdapter } from '@/infra/secrets'
import { CryptoUtils } from '@/utils/crypto'
import { ApiBadRequestException, ApiInternalServerException, ApiUnauthorizedException } from '@/utils/exception'

import { IPaymentProvider } from '../adapter'
import {
  PaymentGatewayInitializeInput,
  PaymentGatewayInitializeOutput,
  PaymentGatewayVerifyInput,
  PaymentGatewayVerifyOutput,
  PaymentGatewayWebhookInput,
  PaymentGatewayWebhookOutput,
  PaymentProviderEnum,
  PaymentStatusEnum
} from '../types'
import { resolveProviderBaseUrl } from '../url'

type StripeCheckoutSession = {
  id: string
  url?: string | null
  status?: string | null
  payment_status?: string | null
  payment_intent?: string | null
  amount_total?: number | null
  currency?: string | null
  client_reference_id?: string | null
  metadata?: Record<string, string>
  created?: number
}

type StripeWebhookEvent = {
  id?: string
  type?: string
  created?: number
  data?: {
    object?: StripeCheckoutSession & {
      amount?: number
    }
  }
}

const STRIPE_WEBHOOK_TOLERANCE_SECONDS = 300

const ACTIONABLE_STRIPE_EVENTS = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'checkout.session.async_payment_failed',
  'checkout.session.expired',
  'payment_intent.succeeded',
  'payment_intent.payment_failed',
  'payment_intent.canceled',
  'payment_intent.processing'
])

@Injectable()
export class StripePaymentProvider implements IPaymentProvider {
  readonly provider = PaymentProviderEnum.STRIPE

  constructor(
    private readonly http: IHttpAdapter,
    private readonly secrets: ISecretsAdapter
  ) {}

  private getSecretKey(): string {
    const key = this.secrets.PAYMENT.STRIPE.SECRET_KEY
    if (!key) {
      throw new ApiInternalServerException('Stripe secret key is not configured')
    }
    return key
  }

  private getBaseUrl(): string {
    return resolveProviderBaseUrl(this.secrets.PAYMENT.STRIPE.BASE_URL, this.secrets)
  }

  async initialize(input: PaymentGatewayInitializeInput): Promise<PaymentGatewayInitializeOutput> {
    const secretKey = this.getSecretKey()
    const baseUrl = this.getBaseUrl()

    const successUrl =
      input.callbackUrl || `${this.secrets.HOST}/payments/success?reference=${encodeURIComponent(input.reference)}`
    const cancelUrl =
      input.cancelUrl ||
      input.callbackUrl ||
      `${this.secrets.HOST}/payments/cancel?reference=${encodeURIComponent(input.reference)}`

    const form = new URLSearchParams()
    form.append('mode', 'payment')
    // form.append('payment_method_types[0]', 'card')
    form.append('line_items[0][price_data][currency]', input.currency.toLowerCase())
    form.append('line_items[0][price_data][unit_amount]', String(input.amount))
    form.append('line_items[0][price_data][product_data][name]', input.description || `Payment ${input.reference}`)
    form.append('line_items[0][quantity]', '1')
    form.append('customer_email', input.customerEmail)
    form.append('client_reference_id', input.reference)
    form.append('success_url', successUrl)
    form.append('cancel_url', cancelUrl)
    form.append('metadata[reference]', input.reference)
    form.append('payment_intent_data[metadata][reference]', input.reference)

    if (input.metadata) {
      for (const [key, value] of Object.entries(input.metadata)) {
        if (key === 'reference') continue
        form.append(`metadata[${key}]`, String(value))
        form.append(`payment_intent_data[metadata][${key}]`, String(value))
      }
    }

    const session = await this.http.post<StripeCheckoutSession, string>(
      `${baseUrl}/v1/checkout/sessions`,
      form.toString(),
      {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          'Idempotency-Key': input.reference
        }
      }
    )

    return {
      provider: this.provider,
      providerReference: session.id,
      checkoutUrl: session.url ?? undefined,
      status: this.mapSessionStatus(session.status, session.payment_status),
      rawResponse: session as unknown as Record<string, unknown>
    }
  }

  async verify(input: PaymentGatewayVerifyInput): Promise<PaymentGatewayVerifyOutput> {
    const secretKey = this.getSecretKey()
    const baseUrl = this.getBaseUrl()

    const session = await this.http.get<StripeCheckoutSession>(
      `${baseUrl}/v1/checkout/sessions/${encodeURIComponent(input.providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${secretKey}`
        }
      }
    )

    const status = this.mapSessionStatus(session.status, session.payment_status)

    return {
      provider: this.provider,
      providerReference: session.id,
      reference: session.client_reference_id ?? session.metadata?.reference ?? input.reference,
      status,
      amount: session.amount_total ?? undefined,
      currency: session.currency ? session.currency.toUpperCase() : undefined,
      paidAt: status === PaymentStatusEnum.SUCCEEDED && session.created ? new Date(session.created * 1000) : undefined,
      rawResponse: session as unknown as Record<string, unknown>
    }
  }

  parseWebhook(input: PaymentGatewayWebhookInput): PaymentGatewayWebhookOutput {
    this.verifySignature(input.rawBody, input.signature)

    const event = input.payload as StripeWebhookEvent
    const eventType = event.type || ''
    const obj = event.data?.object

    if (!eventType || !obj?.id) {
      throw new ApiBadRequestException('Invalid Stripe webhook payload')
    }

    const ignored = !ACTIONABLE_STRIPE_EVENTS.has(eventType)
    const status = this.mapWebhookEventStatus(eventType, obj.status, obj.payment_status)
    const amount = obj.amount_total ?? obj.amount ?? undefined

    return {
      provider: this.provider,
      eventType,
      providerReference: obj.id,
      reference: obj.client_reference_id ?? obj.metadata?.reference,
      status,
      ...(ignored ? { ignored: true } : {}),
      amount,
      currency: obj.currency ? obj.currency.toUpperCase() : undefined,
      paidAt:
        !ignored && status === PaymentStatusEnum.SUCCEEDED && event.created
          ? new Date(event.created * 1000)
          : undefined,
      rawEvent: input.payload
    }
  }

  private verifySignature(rawBody: Buffer | string, signatureHeader?: string): void {
    const webhookSecret = this.secrets.PAYMENT.STRIPE.WEBHOOK_SECRET
    if (!webhookSecret) {
      throw new ApiInternalServerException('Stripe webhook secret is not configured')
    }

    if (!signatureHeader) {
      throw new ApiUnauthorizedException('Missing Stripe signature header')
    }

    const parts = signatureHeader.split(',').map((part) => part.trim())
    let timestamp = ''
    const signatures: string[] = []

    for (const part of parts) {
      const [key, value] = part.split('=')
      if (key === 't' && value) {
        timestamp = value
      } else if (key === 'v1' && value) {
        signatures.push(value)
      }
    }

    if (!timestamp || signatures.length === 0) {
      throw new ApiUnauthorizedException('Invalid Stripe signature header format')
    }

    const timestampSeconds = Number(timestamp)
    if (Number.isNaN(timestampSeconds)) {
      throw new ApiUnauthorizedException('Invalid Stripe signature timestamp')
    }

    const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - timestampSeconds)
    if (ageSeconds > STRIPE_WEBHOOK_TOLERANCE_SECONDS) {
      throw new ApiUnauthorizedException('Stripe webhook timestamp outside tolerance')
    }

    const payloadString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : rawBody
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(`${timestamp}.${payloadString}`, 'utf8')
      .digest('hex')

    const isValid = signatures.some((sig) => CryptoUtils.timingSafeEqual(sig, expectedSignature))
    if (!isValid) {
      throw new ApiUnauthorizedException('Invalid Stripe webhook signature')
    }
  }

  private mapSessionStatus(status?: string | null, paymentStatus?: string | null): PaymentStatusEnum {
    if (paymentStatus === 'paid') {
      return PaymentStatusEnum.SUCCEEDED
    }
    if (status === 'expired') {
      return PaymentStatusEnum.CANCELED
    }
    if (status === 'complete' && paymentStatus === 'unpaid') {
      return PaymentStatusEnum.FAILED
    }
    return PaymentStatusEnum.PENDING
  }

  private mapWebhookEventStatus(
    eventType: string,
    sessionStatus?: string | null,
    paymentStatus?: string | null
  ): PaymentStatusEnum {
    switch (eventType) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
      case 'payment_intent.succeeded':
        return PaymentStatusEnum.SUCCEEDED
      case 'checkout.session.async_payment_failed':
      case 'payment_intent.payment_failed':
        return PaymentStatusEnum.FAILED
      case 'checkout.session.expired':
      case 'payment_intent.canceled':
        return PaymentStatusEnum.CANCELED
      case 'payment_intent.processing':
        return PaymentStatusEnum.PROCESSING
      default:
        return this.mapSessionStatus(sessionStatus, paymentStatus)
    }
  }
}
