import { Injectable } from '@nestjs/common'

import { ISecretsAdapter } from '@/infra/secrets'
import { ApiBadRequestException } from '@/utils/exception'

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

type MockWebhookPayload = {
  eventType?: string
  providerReference?: string
  reference?: string
  status?: PaymentStatusEnum
  amount?: number
  currency?: string
}

@Injectable()
export class MockPaymentProvider implements IPaymentProvider {
  readonly provider = PaymentProviderEnum.MOCK

  constructor(private readonly secrets: ISecretsAdapter) {}

  async initialize(input: PaymentGatewayInitializeInput): Promise<PaymentGatewayInitializeOutput> {
    const providerReference = `mock_${input.reference}`

    return {
      provider: this.provider,
      providerReference,
      checkoutUrl: `${this.secrets.HOST}/api/v1/payments/${encodeURIComponent(input.reference)}/verify`,
      status: PaymentStatusEnum.PENDING,
      rawResponse: {
        mock: true,
        reference: input.reference,
        providerReference,
        amount: input.amount,
        currency: input.currency
      }
    }
  }

  async verify(input: PaymentGatewayVerifyInput): Promise<PaymentGatewayVerifyOutput> {
    const ref = input.providerReference.toLowerCase()
    let status = PaymentStatusEnum.SUCCEEDED

    if (ref.includes('fail')) {
      status = PaymentStatusEnum.FAILED
    } else if (ref.includes('cancel')) {
      status = PaymentStatusEnum.CANCELED
    } else if (ref.includes('pending')) {
      status = PaymentStatusEnum.PENDING
    }

    return {
      provider: this.provider,
      providerReference: input.providerReference,
      reference: input.reference,
      status,
      paidAt: status === PaymentStatusEnum.SUCCEEDED ? new Date() : undefined,
      rawResponse: {
        mock: true,
        providerReference: input.providerReference,
        status
      }
    }
  }

  parseWebhook(input: PaymentGatewayWebhookInput): PaymentGatewayWebhookOutput {
    const payload = input.payload as MockWebhookPayload
    const providerReference = payload.providerReference || (payload.reference ? `mock_${payload.reference}` : '')

    if (!providerReference) {
      throw new ApiBadRequestException('Invalid mock webhook payload: missing reference')
    }

    const status = Object.values(PaymentStatusEnum).includes(payload.status as PaymentStatusEnum)
      ? (payload.status as PaymentStatusEnum)
      : PaymentStatusEnum.SUCCEEDED

    return {
      provider: this.provider,
      eventType: payload.eventType || 'mock.payment.updated',
      providerReference,
      reference: payload.reference,
      status,
      amount: payload.amount,
      currency: payload.currency ? payload.currency.toUpperCase() : undefined,
      paidAt: status === PaymentStatusEnum.SUCCEEDED ? new Date() : undefined,
      rawEvent: input.payload
    }
  }
}
