import { ILoggerAdapter } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ISecretsAdapter } from '@/infra/secrets'
import { EnvEnum } from '@/infra/secrets/types'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiConflictException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

import { HttpUrlSchema, PaymentEntity, PaymentEntitySchema } from '../entity/payment'
import { IPaymentRepository } from '../repository/payment'

export const PaymentInitializeSchema = InputValidator.object({
  amount: PaymentEntitySchema.shape.amount,
  currency: PaymentEntitySchema.shape.currency.optional(),
  customerEmail: PaymentEntitySchema.shape.customerEmail.optional(),
  provider: InputValidator.enum(PaymentProviderEnum).optional(),
  reference: PaymentEntitySchema.shape.reference.optional(),
  description: PaymentEntitySchema.shape.description,
  callbackUrl: PaymentEntitySchema.shape.callbackUrl,
  cancelUrl: HttpUrlSchema.optional(),
  metadata: PaymentEntitySchema.shape.metadata
})

export class PaymentInitializeUsecase implements IUsecase {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly paymentProcessor: IPaymentProcessorAdapter,
    private readonly secrets: ISecretsAdapter,
    private readonly loggerService: ILoggerAdapter
  ) {}

  @ValidateSchema(PaymentInitializeSchema)
  async execute(input: PaymentInitializeInput, context?: Partial<ApiTrancingInput>): Promise<PaymentInitializeOutput> {
    const reference = input.reference || `pay_${IDGeneratorUtils.uuid()}`
    const existing = await this.paymentRepository.findByReference(reference)

    if (existing) {
      throw new ApiConflictException('Payment reference already exists')
    }

    const currency = (input.currency || this.secrets.PAYMENT.DEFAULT_CURRENCY).toUpperCase()
    const customerEmail = input.customerEmail || context?.user?.email

    if (!customerEmail) {
      throw new ApiConflictException('Customer email is required to initialize payment')
    }

    const provider = input.provider ?? this.paymentProcessor.getDefaultProvider()

    if (provider === PaymentProviderEnum.MOCK && !this.secrets.IS_LOCAL && this.secrets.ENV !== EnvEnum.TEST) {
      throw new ApiBadRequestException('Mock payment provider is only allowed in local and test environments')
    }

    const gatewayResult = await this.paymentProcessor.initialize(
      {
        reference,
        amount: input.amount,
        currency,
        customerEmail,
        description: input.description ?? undefined,
        callbackUrl: input.callbackUrl ?? undefined,
        cancelUrl: input.cancelUrl,
        metadata: input.metadata ?? undefined
      },
      provider
    )

    const entity = new PaymentEntity({
      id: IDGeneratorUtils.uuid(),
      reference,
      provider: gatewayResult.provider,
      providerReference: gatewayResult.providerReference,
      amount: input.amount,
      currency,
      status: gatewayResult.status,
      customerEmail,
      userId: context?.user?.id ?? null,
      description: input.description ?? null,
      checkoutUrl: gatewayResult.checkoutUrl ?? null,
      callbackUrl: input.callbackUrl ?? null,
      metadata: input.metadata ?? null,
      providerResponse: gatewayResult.rawResponse ?? null
    })

    await this.paymentRepository.create(entity.toObject())

    this.loggerService.info({
      message: 'Payment initialized',
      obj: {
        id: entity.id,
        reference: entity.reference,
        provider: entity.provider,
        providerReference: entity.providerReference
      }
    })

    context?.tracing?.logEvent('payment-initialized', `reference: ${entity.reference}, provider: ${entity.provider}`)

    return {
      id: entity.id,
      reference: entity.reference,
      provider: entity.provider,
      providerReference: entity.providerReference ?? gatewayResult.providerReference,
      status: entity.status,
      checkoutUrl: gatewayResult.checkoutUrl,
      clientSecret: gatewayResult.clientSecret,
      amount: entity.amount,
      currency: entity.currency
    }
  }
}

export type PaymentInitializeInput = Infer<typeof PaymentInitializeSchema>
export type PaymentInitializeOutput = {
  id: string
  reference: string
  provider: PaymentProviderEnum
  providerReference: string
  status: PaymentStatusEnum
  checkoutUrl?: string
  clientSecret?: string
  amount: number
  currency: string
}
