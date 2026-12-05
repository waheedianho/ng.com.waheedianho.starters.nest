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

type PaystackInitResponse = {
  status: boolean
  message: string
  data?: {
    authorization_url: string
    access_code: string
    reference: string
  }
}

type PaystackTransactionData = {
  reference: string
  status: string
  amount?: number
  currency?: string
  paid_at?: string | null
  metadata?: Record<string, unknown>
}

type PaystackVerifyResponse = {
  status: boolean
  message: string
  data?: PaystackTransactionData
}

type PaystackWebhookEvent = {
  event?: string
  data?: PaystackTransactionData
}

const ACTIONABLE_PAYSTACK_EVENTS = new Set(['charge.success', 'charge.failed'])

@Injectable()
export class PaystackPaymentProvider implements IPaymentProvider {
  readonly provider = PaymentProviderEnum.PAYSTACK

  constructor(
    private readonly http: IHttpAdapter,
    private readonly secrets: ISecretsAdapter
  ) {}

  private getSecretKey(): string {
    const key = this.secrets.PAYMENT.PAYSTACK.SECRET_KEY
    if (!key) {
      throw new ApiInternalServerException('Paystack secret key is not configured')
    }
    return key
  }

  private getBaseUrl(): string {
    return resolveProviderBaseUrl(this.secrets.PAYMENT.PAYSTACK.BASE_URL, this.secrets)
  }

  async initialize(input: PaymentGatewayInitializeInput): Promise<PaymentGatewayInitializeOutput> {
    const secretKey = this.getSecretKey()
    const baseUrl = this.getBaseUrl()

    const payload = {
      email: input.customerEmail,
      amount: input.amount,
      currency: input.currency.toUpperCase(),
      reference: input.reference,
      callback_url: input.callbackUrl,
      metadata: {
        ...input.metadata,
        description: input.description
      }
    }

    const response = await this.http.post<PaystackInitResponse, typeof payload>(
      `${baseUrl}/transaction/initialize`,
      payload,
      {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json'
        }
      }
    )

    if (!response.status || !response.data?.reference) {
      throw new ApiBadRequestException(response.message || 'Paystack initialization failed')
    }

    return {
      provider: this.provider,
      providerReference: response.data.reference,
      checkoutUrl: response.data.authorization_url,
      status: PaymentStatusEnum.PENDING,
      rawResponse: response as unknown as Record<string, unknown>
    }
  }

  async verify(input: PaymentGatewayVerifyInput): Promise<PaymentGatewayVerifyOutput> {
    const secretKey = this.getSecretKey()
    const baseUrl = this.getBaseUrl()

    const response = await this.http.get<PaystackVerifyResponse>(
      `${baseUrl}/transaction/verify/${encodeURIComponent(input.providerReference)}`,
      {
        headers: {
          Authorization: `Bearer ${secretKey}`
        }
      }
    )

    if (!response.status || !response.data) {
      throw new ApiBadRequestException(response.message || 'Paystack verification failed')
    }

    const status = this.mapStatus(response.data.status)

    return {
      provider: this.provider,
      providerReference: response.data.reference,
      reference: response.data.reference ?? input.reference,
      status,
      amount: response.data.amount,
      currency: response.data.currency ? response.data.currency.toUpperCase() : undefined,
      paidAt: response.data.paid_at ? new Date(response.data.paid_at) : undefined,
      rawResponse: response as unknown as Record<string, unknown>
    }
  }

  parseWebhook(input: PaymentGatewayWebhookInput): PaymentGatewayWebhookOutput {
    this.verifySignature(input.rawBody, input.signature)

    const event = input.payload as PaystackWebhookEvent
    const eventType = event.event || ''
    const data = event.data

    if (!eventType || !data?.reference) {
      throw new ApiBadRequestException('Invalid Paystack webhook payload')
    }

    const ignored = !ACTIONABLE_PAYSTACK_EVENTS.has(eventType)
    const status = this.mapWebhookStatus(eventType, data.status)

    return {
      provider: this.provider,
      eventType,
      providerReference: data.reference,
      reference: data.reference,
      status,
      ...(ignored ? { ignored: true } : {}),
      amount: data.amount,
      currency: data.currency ? data.currency.toUpperCase() : undefined,
      paidAt: !ignored && data.paid_at ? new Date(data.paid_at) : undefined,
      rawEvent: input.payload
    }
  }

  private verifySignature(rawBody: Buffer | string, signature?: string): void {
    const secretKey = this.getSecretKey()

    if (!signature) {
      throw new ApiUnauthorizedException('Missing Paystack signature header')
    }

    const payloadBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(rawBody, 'utf8')
    const expectedSignature = crypto.createHmac('sha512', secretKey).update(payloadBuffer).digest('hex')

    if (!CryptoUtils.timingSafeEqual(signature, expectedSignature)) {
      throw new ApiUnauthorizedException('Invalid Paystack webhook signature')
    }
  }

  private mapStatus(paystackStatus?: string): PaymentStatusEnum {
    switch (paystackStatus) {
      case 'success':
        return PaymentStatusEnum.SUCCEEDED
      case 'failed':
      case 'reversed':
        return PaymentStatusEnum.FAILED
      case 'abandoned':
        return PaymentStatusEnum.CANCELED
      case 'ongoing':
      case 'processing':
        return PaymentStatusEnum.PROCESSING
      default:
        return PaymentStatusEnum.PENDING
    }
  }

  private mapWebhookStatus(eventType: string, dataStatus?: string): PaymentStatusEnum {
    switch (eventType) {
      case 'charge.success':
        return PaymentStatusEnum.SUCCEEDED
      case 'charge.failed':
        return PaymentStatusEnum.FAILED
      default:
        return this.mapStatus(dataStatus)
    }
  }
}
