import { PaymentProviderEnum } from '@/infra/payment/types'
import { IWebhookHandler, WebhookReceivedInput } from '@/infra/webhook'

import { IPaymentWebhookAdapter } from './adapter'

export class PaymentWebhookHandler implements IWebhookHandler {
  constructor(
    readonly source: PaymentProviderEnum,
    private readonly webhookUsecase: IPaymentWebhookAdapter
  ) {}

  async handle(input: WebhookReceivedInput): Promise<unknown> {
    const signature = this.extractSignature(input.headers)

    return await this.webhookUsecase.execute({
      provider: this.source,
      rawBody: input.rawBody,
      signature,
      payload: input.payload
    })
  }

  private extractSignature(headers: Record<string, string | string[] | undefined>): string | undefined {
    let headerValue: string | string[] | undefined

    switch (this.source) {
      case PaymentProviderEnum.STRIPE:
        headerValue = headers['stripe-signature']
        break
      case PaymentProviderEnum.PAYSTACK:
        headerValue = headers['x-paystack-signature']
        break
      default:
        headerValue = headers['x-webhook-signature']
        break
    }

    return Array.isArray(headerValue) ? headerValue[0] : headerValue
  }
}
