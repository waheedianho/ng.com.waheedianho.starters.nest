import { IUserRepository } from '@/core/user/repository/user'
import { ValidateSchema } from '@/utils/decorators'
import { ApiNotFoundException } from '@/utils/exception'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'
import { Infer } from '@/utils/validator'

import { PaymentEntity, PaymentEntitySchema } from '../entity/payment'
import { IPaymentRepository } from '../repository/payment'
import { assertPaymentAccess } from './payment-authorization'

export const PaymentGetByIdSchema = PaymentEntitySchema.pick({
  id: true
})

export class PaymentGetByIdUsecase implements IUsecase {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly userRepository?: IUserRepository
  ) {}

  @ValidateSchema(PaymentGetByIdSchema)
  async execute({ id }: PaymentGetByIdInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentGetByIdOutput> {
    const payment = await this.paymentRepository.findById(id)

    if (!payment) {
      throw new ApiNotFoundException('Payment not found')
    }

    const entity = new PaymentEntity(payment)
    await assertPaymentAccess(entity, trace, this.userRepository)

    return entity.toObject()
  }
}

export type PaymentGetByIdInput = Infer<typeof PaymentGetByIdSchema>
export type PaymentGetByIdOutput = PaymentEntity
