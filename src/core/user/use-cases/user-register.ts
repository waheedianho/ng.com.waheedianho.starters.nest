import z from 'zod'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { IRoleRepository } from '@/core/role/repository/role'
import { EmailVerificationEntity } from '@/core/user/entity/email-verification'
import { SendEmailInput } from '@/infra/email'
import { ILoggerAdapter } from '@/infra/logger'
import { CreatedModel } from '@/infra/repository'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { CryptoUtils } from '@/utils/crypto'
import { ValidateSchema } from '@/utils/decorators'
import { ApiConflictException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { IUsecase } from '@/utils/usecase'
import { InputValidator } from '@/utils/validator'

import { UserEntity } from '../entity/user'
import { UserPasswordEntity } from '../entity/user-password'
import { IUserRepository } from '../repository/user'

export const UserRegisterSchema = InputValidator.object({
  name: InputValidator.string().min(2),
  email: InputValidator.email(),
  password: InputValidator.string().min(6),
  timezone: InputValidator.string()
    .nullish()
    .transform((val) => (val && val.trim() ? val.trim() : 'UTC'))
    .optional(),
  roles: InputValidator.array(InputValidator.enum(RoleEnum)).min(1).optional(),
  role: InputValidator.enum(RoleEnum).optional()
}).refine(
  (data) => {
    const roles = data.roles || (data.role ? [data.role] : [RoleEnum.USER])
    return roles.every((r) => r === RoleEnum.USER)
  },
  {
    message: 'Only USER role is permitted for public registration',
    path: ['roles']
  }
)

export class UserRegisterUsecase implements IUsecase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly loggerService: ILoggerAdapter,
    private readonly event: IEventAdapter,
    private readonly roleRepository: IRoleRepository
  ) {}

  @ValidateSchema(UserRegisterSchema)
  async execute(input: UserRegisterInput): Promise<UserRegisterOutput> {
    const requestedRoles = input.roles || (input.role ? [input.role] : [RoleEnum.USER])

    const userExists = await this.userRepository.findOne({
      email: input.email
    })

    if (userExists) {
      throw new ApiConflictException('userExists')
    }

    const roles = await this.roleRepository.findIn({ name: requestedRoles })

    if (roles.length < requestedRoles.length) {
      throw new ApiNotFoundException('roleNotFound')
    }

    const entity = new UserEntity({
      id: IDGeneratorUtils.uuid(),
      name: input.name,
      email: input.email,
      timezone: input.timezone || 'UTC',
      roles: roles.map((r) => new RoleEntity(r)),
      isEmailVerified: false
    })

    const passwordEntity = new UserPasswordEntity({ id: IDGeneratorUtils.uuid(), password: input.password })
    passwordEntity.createPassword()
    entity.password = passwordEntity

    const user = await this.userRepository.create(entity.toObject())

    const otp = CryptoUtils.generateOTP(6)
    const verification = new EmailVerificationEntity({
      id: IDGeneratorUtils.uuid(),
      email: input.email,
      code: otp,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000)
    })
    await this.userRepository.saveEmailVerification(verification)

    this.loggerService.info({ message: 'public user registered successfully', obj: { user } })

    this.event.emit<SendEmailInput>(EventNameEnum.SEND_EMAIL, {
      email: input.email,
      subject: 'Verify your email address',
      template: 'verify-email',
      payload: { name: input.name, otp }
    })

    return user
  }
}

export type UserRegisterInput = z.input<typeof UserRegisterSchema>
export type UserRegisterOutput = CreatedModel
