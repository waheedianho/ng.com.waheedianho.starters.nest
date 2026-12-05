import {
  PaymentGatewayInitializeInput,
  PaymentGatewayInitializeOutput,
  PaymentGatewayVerifyInput,
  PaymentGatewayVerifyOutput,
  PaymentGatewayWebhookInput,
  PaymentGatewayWebhookOutput,
  PaymentProviderEnum
} from './types'

export abstract class IPaymentProvider {
  abstract readonly provider: PaymentProviderEnum
  abstract initialize(input: PaymentGatewayInitializeInput): Promise<PaymentGatewayInitializeOutput>
  abstract verify(input: PaymentGatewayVerifyInput): Promise<PaymentGatewayVerifyOutput>
  abstract parseWebhook(input: PaymentGatewayWebhookInput): PaymentGatewayWebhookOutput
}

export abstract class IPaymentProcessorAdapter {
  abstract getDefaultProvider(): PaymentProviderEnum
  abstract getProvider(provider?: PaymentProviderEnum): IPaymentProvider
  abstract initialize(
    input: PaymentGatewayInitializeInput,
    provider?: PaymentProviderEnum
  ): Promise<PaymentGatewayInitializeOutput>
  abstract verify(input: PaymentGatewayVerifyInput, provider?: PaymentProviderEnum): Promise<PaymentGatewayVerifyOutput>
  abstract parseWebhook(provider: PaymentProviderEnum, input: PaymentGatewayWebhookInput): PaymentGatewayWebhookOutput
}
