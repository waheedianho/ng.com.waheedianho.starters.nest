import { ILoggerAdapter } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ValidateSchema } from '@/utils/decorators'
import { ApiNotFoundException, ApiUnprocessableEntityException } from '@/utils/exception'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

import { PaymentEntity } from '../entity/payment'
import { IPaymentRepository } from '../repository/payment'

export const PaymentWebhookSchema = InputValidator.object({
  provider: InputValidator.enum(PaymentProviderEnum),
  rawBody: InputValidator.union([InputValidator.instanceof(Buffer), InputValidator.string()]),
  signature: InputValidator.string().optional(),
  payload: InputValidator.record(InputValidator.string(), InputValidator.unknown())
})

export class PaymentWebhookUsecase implements IUsecase {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly paymentProcessor: IPaymentProcessorAdapter,
    private readonly loggerService: ILoggerAdapter
  ) {}

  @ValidateSchema(PaymentWebhookSchema)
  async execute(input: PaymentWebhookInput): Promise<PaymentWebhookOutput> {
    const event = this.paymentProcessor.parseWebhook(input.provider, {
      rawBody: input.rawBody,
      signature: input.signature,
      payload: input.payload
    })

    if (event.ignored) {
      // this.loggerService.info({
      //   message: 'Ignoring non-actionable payment webhook event',
      //   obj: {
      //     provider: event.provider,
      //     eventType: event.eventType,
      //     providerReference: event.providerReference
      //   }
      // })

      return {
        received: true,
        ignored: true,
        provider: event.provider,
        eventType: event.eventType,
        ...(event.reference ? { reference: event.reference } : {})
      }
    }

    let payment = await this.paymentRepository.findByProviderReference(event.provider, event.providerReference)

    if (!payment && event.reference) {
      payment = await this.paymentRepository.findByReference(event.reference)
    }

    if (!payment) {
      throw new ApiNotFoundException('Payment not found for webhook event')
    }

    if (payment.provider !== event.provider) {
      this.loggerService.warn({
        message: 'Payment webhook rejected due to provider mismatch',
        obj: {
          expectedProvider: payment.provider,
          receivedProvider: event.provider,
          reference: payment.reference
        }
      })
      throw new ApiUnprocessableEntityException(
        `Payment provider mismatch for ${payment.reference}: expected ${payment.provider}, received ${event.provider}`
      )
    }

    const entity = new PaymentEntity(payment)
    const requireTotals = event.provider !== PaymentProviderEnum.MOCK && event.status === PaymentStatusEnum.SUCCEEDED

    try {
      entity.assertMatchesProviderTotals(event.amount, event.currency, requireTotals)
    } catch (error) {
      this.loggerService.warn({
        message: 'Payment webhook rejected due to amount or currency mismatch',
        obj: {
          provider: event.provider,
          reference: entity.reference,
          expectedAmount: entity.amount,
          reportedAmount: event.amount,
          expectedCurrency: entity.currency,
          reportedCurrency: event.currency
        }
      })
      throw error
    }

    // Do not regress an already succeeded payment if out-of-order webhook arrives
    const nextStatus = payment.status === PaymentStatusEnum.SUCCEEDED ? payment.status : event.status

    const updated = entity.merge({
      status: nextStatus,
      paidAt: event.paidAt ?? payment.paidAt ?? null,
      providerResponse: event.rawEvent
    })

    await this.paymentRepository.updateOne(
      { id: updated.id },
      {
        status: updated.status,
        paidAt: updated.paidAt,
        providerResponse: updated.providerResponse
      }
    )

    this.loggerService.info({
      message: 'Payment webhook processed',
      obj: {
        provider: event.provider,
        eventType: event.eventType,
        reference: updated.reference,
        status: updated.status
      }
    })

    return {
      received: true,
      reference: updated.reference,
      provider: updated.provider,
      status: updated.status
    }
  }
}

export type PaymentWebhookInput = Infer<typeof PaymentWebhookSchema>
export type PaymentWebhookOutput = {
  received: boolean
  ignored?: boolean
  eventType?: string
  reference?: string
  provider: PaymentProviderEnum
  status?: PaymentStatusEnum
}
