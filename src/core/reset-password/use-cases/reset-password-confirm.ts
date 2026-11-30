import { UserEntity } from '@/core/user/entity/user'
import { UserPasswordEntity } from '@/core/user/entity/user-password'
import { IUserRepository } from '@/core/user/repository/user'
import { SendEmailInput } from '@/infra/email'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

import { IResetPasswordRepository } from '../repository/reset-password'

export const ResetPasswordConfirmSchema = InputValidator.object({
  email: InputValidator.email(),
  otp: InputValidator.string().length(6, 'Reset code must be exactly 6 digits'),
  password: InputValidator.string().min(5).max(200),
  confirmPassword: InputValidator.string().min(5).max(200)
})

export class ResetPasswordConfirmUsecase implements IUsecase {
  constructor(
    private readonly resetPasswordTokenRepository: IResetPasswordRepository,
    private readonly userRepository: IUserRepository,
    private readonly event: IEventAdapter
  ) {}

  @ValidateSchema(ResetPasswordConfirmSchema)
  async execute(input: ResetPasswordConfirmInput): Promise<ResetPasswordConfirmOutput> {
    if (input.password !== input.confirmPassword) {
      throw new ApiBadRequestException('passwords are different')
    }

    const user = await this.userRepository.findOneWithRelation({ email: input.email }, { password: true })

    if (!user) {
      throw new ApiNotFoundException('userNotFound')
    }

    const userEntity = new UserEntity(user)
    const resetPasswordToken = await this.resetPasswordTokenRepository.findByIdUserId(userEntity.id)

    if (!resetPasswordToken) {
      throw new ApiBadRequestException('expiredOtp')
    }

    if (resetPasswordToken.token !== input.otp) {
      throw new ApiBadRequestException('invalidOtp')
    }

    const passwordEntity = new UserPasswordEntity({
      id: userEntity.password?.id ?? IDGeneratorUtils.uuid(),
      password: input.password
    })

    passwordEntity.createPassword()
    userEntity.password = passwordEntity

    await this.userRepository.create(userEntity.toObject())

    this.event.emit<SendEmailInput>(EventNameEnum.SEND_EMAIL, {
      email: userEntity.email,
      subject: 'Password has been changed successfully',
      template: 'reset-password',
      payload: { name: userEntity.name }
    })

    await this.resetPasswordTokenRepository.removeByUserId(userEntity.id)
  }
}

export type ResetPasswordConfirmInput = Infer<typeof ResetPasswordConfirmSchema>
export type ResetPasswordConfirmOutput = void
