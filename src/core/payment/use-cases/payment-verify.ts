import { IUserRepository } from '@/core/user/repository/user'
import { ILoggerAdapter } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

import { PaymentEntity } from '../entity/payment'
import { IPaymentRepository } from '../repository/payment'
import { assertPaymentAccess } from './payment-authorization'

export const PaymentVerifySchema = InputValidator.object({
  reference: InputValidator.string().trim().min(3)
})

export class PaymentVerifyUsecase implements IUsecase {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly paymentProcessor: IPaymentProcessorAdapter,
    private readonly loggerService: ILoggerAdapter,
    private readonly userRepository?: IUserRepository
  ) {}

  @ValidateSchema(PaymentVerifySchema)
  async execute(input: PaymentVerifyInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentVerifyOutput> {
    const payment = await this.paymentRepository.findByReference(input.reference)

    if (!payment) {
      throw new ApiNotFoundException('Payment not found')
    }

    const entity = new PaymentEntity(payment)
    await assertPaymentAccess(entity, trace, this.userRepository)

    if (payment.status === PaymentStatusEnum.SUCCEEDED) {
      return entity.toObject()
    }

    if (!payment.providerReference) {
      throw new ApiBadRequestException('Payment has no provider reference to verify')
    }

    const verification = await this.paymentProcessor.verify(
      {
        providerReference: payment.providerReference,
        reference: payment.reference
      },
      payment.provider
    )

    const requireTotals =
      payment.provider !== PaymentProviderEnum.MOCK && verification.status === PaymentStatusEnum.SUCCEEDED

    try {
      entity.assertMatchesProviderTotals(verification.amount, verification.currency, requireTotals)
    } catch (error) {
      this.loggerService.warn({
        message: 'Payment verification rejected due to amount or currency mismatch',
        obj: {
          reference: entity.reference,
          expectedAmount: entity.amount,
          reportedAmount: verification.amount,
          expectedCurrency: entity.currency,
          reportedCurrency: verification.currency
        }
      })
      throw error
    }

    const updatedPayment = entity.merge({
      status: verification.status,
      paidAt: verification.paidAt ?? payment.paidAt ?? null,
      providerResponse: verification.rawResponse ?? payment.providerResponse ?? null
    })

    await this.paymentRepository.updateOne(
      { id: updatedPayment.id },
      {
        status: updatedPayment.status,
        paidAt: updatedPayment.paidAt,
        providerResponse: updatedPayment.providerResponse
      }
    )

    this.loggerService.info({
      message: 'Payment verification completed',
      obj: {
        reference: updatedPayment.reference,
        provider: updatedPayment.provider,
        status: updatedPayment.status
      }
    })

    return updatedPayment.toObject()
  }
}

export type PaymentVerifyInput = Infer<typeof PaymentVerifySchema>
export type PaymentVerifyOutput = PaymentEntity
