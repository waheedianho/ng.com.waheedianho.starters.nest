import { EmailVerificationEntity } from '@/core/user/entity/email-verification'
import { IUserRepository } from '@/core/user/repository/user'
import { SendEmailInput } from '@/infra/email'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { CryptoUtils } from '@/utils/crypto'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

export const UserResendEmailVerificationSchema = InputValidator.object({
  email: InputValidator.email()
})

export class UserResendEmailVerificationUsecase implements IUsecase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly event: IEventAdapter
  ) {}

  @ValidateSchema(UserResendEmailVerificationSchema)
  async execute(input: UserResendEmailVerificationInput): Promise<UserResendEmailVerificationOutput> {
    const user = await this.userRepository.findOne({ email: input.email })

    if (!user) {
      throw new ApiNotFoundException('userNotFound')
    }

    if (user.isEmailVerified) {
      throw new ApiBadRequestException('emailAlreadyVerified')
    }

    const otp = CryptoUtils.generateOTP(6)
    const verification = new EmailVerificationEntity({
      id: IDGeneratorUtils.uuid(),
      email: input.email,
      code: otp,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000)
    })
    await this.userRepository.saveEmailVerification(verification)

    this.event.emit<SendEmailInput>(EventNameEnum.SEND_EMAIL, {
      email: input.email,
      subject: 'Verify your email address',
      template: 'verify-email',
      payload: { name: user.name, otp }
    })

    return { sent: true, message: 'Verification code resent successfully' }
  }
}

export type UserResendEmailVerificationInput = Infer<typeof UserResendEmailVerificationSchema>
export type UserResendEmailVerificationOutput = { sent: boolean; message: string }
