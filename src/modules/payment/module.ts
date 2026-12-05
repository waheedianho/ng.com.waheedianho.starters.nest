import { MiddlewareConsumer, Module, NestModule, OnModuleInit } from '@nestjs/common'
import { getRepositoryToken, TypeOrmModule } from '@nestjs/typeorm'
import { Repository } from 'typeorm'

import { PaymentEntity } from '@/core/payment/entity/payment'
import { IPaymentRepository } from '@/core/payment/repository/payment'
import { PaymentGetByIdUsecase } from '@/core/payment/use-cases/payment-get-by-id'
import { PaymentInitializeUsecase } from '@/core/payment/use-cases/payment-initialize'
import { PaymentListUsecase } from '@/core/payment/use-cases/payment-list'
import { PaymentVerifyUsecase } from '@/core/payment/use-cases/payment-verify'
import { PaymentWebhookUsecase } from '@/core/payment/use-cases/payment-webhook'
import { IUserRepository } from '@/core/user/repository/user'
import { RedisCacheModule } from '@/infra/cache/redis'
import { PaymentSchema } from '@/infra/database/postgres/schemas/payment'
import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentInfraModule, PaymentProviderEnum } from '@/infra/payment'
import { ISecretsAdapter, SecretsModule } from '@/infra/secrets'
import { EnvEnum } from '@/infra/secrets/types'
import { IWebhookDispatcherAdapter, WebhookModule } from '@/infra/webhook'
import { TokenLibModule } from '@/libs/token'
import { AuthenticationMiddleware } from '@/middlewares/middlewares'
import { UserModule } from '@/modules/user/module'

import {
  IPaymentGetByIdAdapter,
  IPaymentInitializeAdapter,
  IPaymentListAdapter,
  IPaymentVerifyAdapter,
  IPaymentWebhookAdapter
} from './adapter'
import { PaymentController } from './controller'
import { PaymentRepository } from './repository'
import { PaymentWebhookHandler } from './webhook-handler'

@Module({
  imports: [
    TokenLibModule,
    SecretsModule,
    LoggerModule,
    RedisCacheModule,
    PaymentInfraModule,
    WebhookModule,
    UserModule,
    TypeOrmModule.forFeature([PaymentSchema])
  ],
  controllers: [PaymentController],
  providers: [
    {
      provide: IPaymentRepository,
      useFactory: (repository: Repository<PaymentSchema & PaymentEntity>) => new PaymentRepository(repository),
      inject: [getRepositoryToken(PaymentSchema)]
    },
    {
      provide: IPaymentInitializeAdapter,
      useFactory: (
        paymentRepository: IPaymentRepository,
        paymentProcessor: IPaymentProcessorAdapter,
        secrets: ISecretsAdapter,
        logger: ILoggerAdapter
      ) => new PaymentInitializeUsecase(paymentRepository, paymentProcessor, secrets, logger),
      inject: [IPaymentRepository, IPaymentProcessorAdapter, ISecretsAdapter, ILoggerAdapter]
    },
    {
      provide: IPaymentVerifyAdapter,
      useFactory: (
        paymentRepository: IPaymentRepository,
        paymentProcessor: IPaymentProcessorAdapter,
        logger: ILoggerAdapter,
        userRepository: IUserRepository
      ) => new PaymentVerifyUsecase(paymentRepository, paymentProcessor, logger, userRepository),
      inject: [IPaymentRepository, IPaymentProcessorAdapter, ILoggerAdapter, IUserRepository]
    },
    {
      provide: IPaymentWebhookAdapter,
      useFactory: (
        paymentRepository: IPaymentRepository,
        paymentProcessor: IPaymentProcessorAdapter,
        logger: ILoggerAdapter
      ) => new PaymentWebhookUsecase(paymentRepository, paymentProcessor, logger),
      inject: [IPaymentRepository, IPaymentProcessorAdapter, ILoggerAdapter]
    },
    {
      provide: IPaymentGetByIdAdapter,
      useFactory: (paymentRepository: IPaymentRepository, userRepository: IUserRepository) =>
        new PaymentGetByIdUsecase(paymentRepository, userRepository),
      inject: [IPaymentRepository, IUserRepository]
    },
    {
      provide: IPaymentListAdapter,
      useFactory: (paymentRepository: IPaymentRepository, userRepository: IUserRepository) =>
        new PaymentListUsecase(paymentRepository, userRepository),
      inject: [IPaymentRepository, IUserRepository]
    }
  ],
  exports: [
    IPaymentRepository,
    IPaymentInitializeAdapter,
    IPaymentVerifyAdapter,
    IPaymentWebhookAdapter,
    IPaymentGetByIdAdapter,
    IPaymentListAdapter
  ]
})
export class PaymentModule implements NestModule, OnModuleInit {
  constructor(
    private readonly webhookDispatcher: IWebhookDispatcherAdapter,
    private readonly paymentWebhookUsecase: IPaymentWebhookAdapter,
    private readonly secrets: ISecretsAdapter
  ) {}

  onModuleInit(): void {
    const isMockAllowed = this.secrets.IS_LOCAL || this.secrets.ENV === EnvEnum.TEST

    for (const provider of Object.values(PaymentProviderEnum)) {
      if (provider === PaymentProviderEnum.MOCK && !isMockAllowed) {
        continue
      }
      this.webhookDispatcher.registerHandler(provider, new PaymentWebhookHandler(provider, this.paymentWebhookUsecase))
    }
  }

  configure(consumer: MiddlewareConsumer) {
    consumer.apply(AuthenticationMiddleware).forRoutes(PaymentController)
  }
}
