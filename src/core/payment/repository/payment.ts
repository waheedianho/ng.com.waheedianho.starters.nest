import { PaymentProviderEnum } from '@/infra/payment/types'
import { IRepository } from '@/infra/repository'

import { PaymentEntity } from '../entity/payment'
import { PaymentListInput, PaymentListOutput } from '../use-cases/payment-list'

export abstract class IPaymentRepository extends IRepository<PaymentEntity> {
  abstract paginate(input: PaymentListInput): Promise<PaymentListOutput>
  abstract findByReference(reference: string): Promise<PaymentEntity | null>
  abstract findByProviderReference(
    provider: PaymentProviderEnum,
    providerReference: string
  ): Promise<PaymentEntity | null>
}
