import { UserEntity, UserEntitySchema } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { SendEmailInput } from '@/infra/email'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { CryptoUtils } from '@/utils/crypto'
import { ValidateSchema } from '@/utils/decorators'
import { ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { IUsecase } from '@/utils/usecase'
import { Infer } from '@/utils/validator'

import { ResetPasswordEntity } from '../entity/reset-password'
import { IResetPasswordRepository } from '../repository/reset-password'

export const ResetPasswordSendEmailSchema = UserEntitySchema.pick({
  email: true
})

export class ResetPasswordSendEmailUsecase implements IUsecase {
  constructor(
    private readonly resetPasswordRepository: IResetPasswordRepository,
    private readonly userRepository: IUserRepository,
    private readonly event: IEventAdapter
  ) {}

  @ValidateSchema(ResetPasswordSendEmailSchema)
  async execute({ email }: ResetPasswordSendEmailInput): Promise<ResetPasswordSendEmailOutput> {
    const user = await this.userRepository.findOne({ email })

    if (!user) {
      throw new ApiNotFoundException('userNotFound')
    }

    await this.resetPasswordRepository.removeByUserId(user.id)

    const otp = CryptoUtils.generateOTP(6)
    const entity = new ResetPasswordEntity({ id: IDGeneratorUtils.uuid(), token: otp, user })

    await this.resetPasswordRepository.create(entity.toObject())
    this.sendEmail(user, otp)
  }

  private sendEmail(user: UserEntity, otp: string) {
    this.event.emit<SendEmailInput>(EventNameEnum.SEND_EMAIL, {
      email: user.email,
      subject: 'Reset password',
      template: 'reque-reset-password',
      payload: { name: user.name, otp }
    })
  }
}

export type ResetPasswordSendEmailInput = Infer<typeof ResetPasswordSendEmailSchema>
export type ResetPasswordSendEmailOutput = void
