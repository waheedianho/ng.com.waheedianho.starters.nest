import { Injectable } from '@nestjs/common'
import { FindOptionsOrder, FindOptionsWhere, Repository } from 'typeorm'

import { PaymentEntity } from '@/core/payment/entity/payment'
import { IPaymentRepository } from '@/core/payment/repository/payment'
import { PaymentListInput, PaymentListOutput } from '@/core/payment/use-cases/payment-list'
import { PaymentSchema } from '@/infra/database/postgres/schemas/payment'
import { PaymentProviderEnum } from '@/infra/payment/types'
import { TypeORMRepository } from '@/infra/repository/postgres/repository'
import { ConvertTypeOrmFilter, SearchTypeEnum, ValidateDatabaseSortAllowed } from '@/utils/decorators'
import { IEntity } from '@/utils/entity'
import { PaginationUtils } from '@/utils/pagination'

@Injectable()
export class PaymentRepository extends TypeORMRepository<Model> implements IPaymentRepository {
  constructor(readonly repository: Repository<Model>) {
    super(repository)
  }

  async findByReference(reference: string): Promise<PaymentEntity | null> {
    const doc = await this.repository.findOne({ where: { reference } })
    return doc ? new PaymentEntity(doc).toObject() : null
  }

  async findByProviderReference(
    provider: PaymentProviderEnum,
    providerReference: string
  ): Promise<PaymentEntity | null> {
    const doc = await this.repository.findOne({ where: { provider, providerReference } })
    return doc ? new PaymentEntity(doc).toObject() : null
  }

  @ConvertTypeOrmFilter<PaymentEntity>([
    { name: 'reference', type: SearchTypeEnum.like },
    { name: 'provider', type: SearchTypeEnum.equal },
    { name: 'status', type: SearchTypeEnum.equal },
    { name: 'customerEmail', type: SearchTypeEnum.like },
    { name: 'userId', type: SearchTypeEnum.equal }
  ])
  @ValidateDatabaseSortAllowed<PaymentEntity>({ name: 'createdAt' }, { name: 'amount' }, { name: 'status' })
  async paginate(input: PaymentListInput): Promise<PaymentListOutput> {
    const skip = PaginationUtils.calculateSkip(input)

    const [docs, total] = await this.repository.findAndCount({
      take: input.limit,
      skip,
      order: input.sort as FindOptionsOrder<IEntity>,
      where: input.search as FindOptionsWhere<IEntity>
    })

    return {
      docs: docs.map((doc) => new PaymentEntity(doc).toObject()),
      total,
      page: input.page,
      limit: input.limit
    }
  }
}

type Model = PaymentSchema & PaymentEntity
