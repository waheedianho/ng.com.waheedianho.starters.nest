import { Module } from '@nestjs/common'

import { HttpModule, IHttpAdapter } from '../http'
import { ISecretsAdapter, SecretsModule } from '../secrets'
import { IPaymentProcessorAdapter } from './adapter'
import { MockPaymentProvider } from './providers/mock.provider'
import { PaystackPaymentProvider } from './providers/paystack.provider'
import { StripePaymentProvider } from './providers/stripe.provider'
import { PaymentProcessorService } from './service'

@Module({
  imports: [SecretsModule, HttpModule],
  providers: [
    {
      provide: StripePaymentProvider,
      useFactory: (http: IHttpAdapter, secrets: ISecretsAdapter) => new StripePaymentProvider(http, secrets),
      inject: [IHttpAdapter, ISecretsAdapter]
    },
    {
      provide: PaystackPaymentProvider,
      useFactory: (http: IHttpAdapter, secrets: ISecretsAdapter) => new PaystackPaymentProvider(http, secrets),
      inject: [IHttpAdapter, ISecretsAdapter]
    },
    {
      provide: MockPaymentProvider,
      useFactory: (secrets: ISecretsAdapter) => new MockPaymentProvider(secrets),
      inject: [ISecretsAdapter]
    },
    {
      provide: IPaymentProcessorAdapter,
      useFactory: (
        secrets: ISecretsAdapter,
        stripe: StripePaymentProvider,
        paystack: PaystackPaymentProvider,
        mock: MockPaymentProvider
      ) => new PaymentProcessorService(secrets, [stripe, paystack, mock]),
      inject: [ISecretsAdapter, StripePaymentProvider, PaystackPaymentProvider, MockPaymentProvider]
    }
  ],
  exports: [IPaymentProcessorAdapter, StripePaymentProvider, PaystackPaymentProvider, MockPaymentProvider]
})
export class PaymentInfraModule {}
