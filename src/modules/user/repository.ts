import { Injectable } from '@nestjs/common'
import { FindOptionsOrder, FindOptionsRelations, FindOptionsWhere, Not, Repository } from 'typeorm'

import { EmailVerificationEntity } from '@/core/user/entity/email-verification'
import { UserEntity } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { UserListInput, UserListOutput } from '@/core/user/use-cases/user-list'
import { EmailVerificationSchema } from '@/infra/database/postgres/schemas/email-verification'
import { UserSchema } from '@/infra/database/postgres/schemas/user'
import { TypeORMRepository } from '@/infra/repository/postgres/repository'
import { ConvertTypeOrmFilter, SearchTypeEnum, ValidateDatabaseSortAllowed } from '@/utils/decorators'
import { IEntity } from '@/utils/entity'
import { PaginationUtils } from '@/utils/pagination'

@Injectable()
export class UserRepository extends TypeORMRepository<Model> implements IUserRepository {
  constructor(readonly repository: Repository<Model>) {
    super(repository)
  }

  async existsOnUpdate(
    equalFilter: Pick<UserEntity, 'email'>,
    notEqualFilter: Pick<UserEntity, 'id'>
  ): Promise<boolean> {
    const exists = await this.repository.exists({ where: { id: Not(notEqualFilter.id), email: equalFilter.email } })

    return exists
  }

  async findOneWithRelation(
    filter: Partial<UserEntity>,
    relations: { [key in keyof Partial<UserEntity>]: boolean }
  ): Promise<UserEntity> {
    return (await this.repository.findOne({
      where: filter as FindOptionsWhere<unknown>,
      relations: relations as FindOptionsRelations<unknown>
    })) as UserEntity
  }

  async softRemove(entity: Partial<UserEntity>): Promise<Model> {
    return await this.repository.softRemove(entity as Model)
  }

  @ConvertTypeOrmFilter<UserEntity>([
    { name: 'email', type: SearchTypeEnum.equal },
    { name: 'name', type: SearchTypeEnum.like }
  ])
  @ValidateDatabaseSortAllowed<UserEntity>({ name: 'email' }, { name: 'name' }, { name: 'createdAt' })
  async paginate(input: UserListInput): Promise<UserListOutput> {
    const skip = PaginationUtils.calculateSkip(input)

    const [docs, total] = await this.repository.findAndCount({
      take: input.limit,
      skip,
      order: input.sort as FindOptionsOrder<IEntity>,
      where: input.search as FindOptionsWhere<IEntity>
    })

    return { docs: docs.map((doc) => new UserEntity(doc).toObject()), total, page: input.page, limit: input.limit }
  }

  async saveEmailVerification(verification: EmailVerificationEntity): Promise<EmailVerificationEntity> {
    const repo = this.repository.manager.getRepository(EmailVerificationSchema)
    await repo.delete({ email: verification.email })
    const entity = repo.create(verification.toObject() as unknown as EmailVerificationSchema)
    const saved = await repo.save(entity)
    return new EmailVerificationEntity(saved)
  }

  async findEmailVerificationByEmail(email: string): Promise<EmailVerificationEntity | null> {
    const repo = this.repository.manager.getRepository(EmailVerificationSchema)
    const doc = await repo.findOne({ where: { email }, order: { createdAt: 'DESC' } })
    return doc ? new EmailVerificationEntity(doc) : null
  }

  async removeEmailVerification(id: string): Promise<void> {
    const repo = this.repository.manager.getRepository(EmailVerificationSchema)
    await repo.delete({ id })
  }
}

type Model = UserSchema & UserEntity
