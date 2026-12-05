import { Injectable } from '@nestjs/common'

import { ISecretsAdapter } from '@/infra/secrets'
import { EnvEnum } from '@/infra/secrets/types'
import { ApiBadRequestException } from '@/utils/exception'

import { IPaymentProcessorAdapter, IPaymentProvider } from './adapter'
import {
  PaymentGatewayInitializeInput,
  PaymentGatewayInitializeOutput,
  PaymentGatewayVerifyInput,
  PaymentGatewayVerifyOutput,
  PaymentGatewayWebhookInput,
  PaymentGatewayWebhookOutput,
  PaymentProviderEnum
} from './types'

@Injectable()
export class PaymentProcessorService implements IPaymentProcessorAdapter {
  private readonly providers: Map<PaymentProviderEnum, IPaymentProvider>

  constructor(
    private readonly secrets: ISecretsAdapter,
    providerList: IPaymentProvider[]
  ) {
    this.providers = new Map(providerList.map((provider) => [provider.provider, provider]))
  }

  getDefaultProvider(): PaymentProviderEnum {
    return this.secrets.PAYMENT.PROVIDER
  }

  getProvider(provider?: PaymentProviderEnum): IPaymentProvider {
    const targetProvider = provider ?? this.getDefaultProvider()
    this.assertProviderAllowed(targetProvider)
    const instance = this.providers.get(targetProvider)

    if (!instance) {
      throw new ApiBadRequestException(`Unsupported payment provider: ${String(targetProvider)}`)
    }

    return instance
  }

  private assertProviderAllowed(provider: PaymentProviderEnum): void {
    if (provider === PaymentProviderEnum.MOCK && !this.secrets.IS_LOCAL && this.secrets.ENV !== EnvEnum.TEST) {
      throw new ApiBadRequestException('Mock payment provider is only allowed in local and test environments')
    }
  }

  async initialize(
    input: PaymentGatewayInitializeInput,
    provider?: PaymentProviderEnum
  ): Promise<PaymentGatewayInitializeOutput> {
    return this.getProvider(provider).initialize(input)
  }

  async verify(input: PaymentGatewayVerifyInput, provider?: PaymentProviderEnum): Promise<PaymentGatewayVerifyOutput> {
    return this.getProvider(provider).verify(input)
  }

  parseWebhook(provider: PaymentProviderEnum, input: PaymentGatewayWebhookInput): PaymentGatewayWebhookOutput {
    return this.getProvider(provider).parseWebhook(input)
  }
}
