import { IUserRepository } from '@/core/user/repository/user'
import { ValidateSchema } from '@/utils/decorators'
import { PaginationInput, PaginationOutput, PaginationSchema } from '@/utils/pagination'
import { ApiTrancingInput } from '@/utils/request'
import { SearchSchema } from '@/utils/search'
import { SortSchema } from '@/utils/sort'
import { IUsecase } from '@/utils/usecase'
import { InputValidator } from '@/utils/validator'

import { PaymentEntity } from '../entity/payment'
import { IPaymentRepository } from '../repository/payment'
import { scopePaymentListInput } from './payment-authorization'

export const PaymentListSchema = InputValidator.intersection(PaginationSchema, SortSchema.and(SearchSchema))

export class PaymentListUsecase implements IUsecase {
  constructor(
    private readonly paymentRepository: IPaymentRepository,
    private readonly userRepository?: IUserRepository
  ) {}

  @ValidateSchema(PaymentListSchema)
  async execute(input: PaymentListInput, trace?: Partial<ApiTrancingInput>): Promise<PaymentListOutput> {
    const scopedInput = await scopePaymentListInput(input, trace, this.userRepository)
    return await this.paymentRepository.paginate(scopedInput)
  }
}

export type PaymentListInput = PaginationInput<PaymentEntity>
export type PaymentListOutput = PaginationOutput<PaymentEntity>
