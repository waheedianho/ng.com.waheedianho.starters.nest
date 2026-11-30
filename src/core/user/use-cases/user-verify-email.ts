import { UserEntity } from '@/core/user/entity/user'
import { AuthTokensOutput, issueAuthTokens } from '@/core/user/helper/auth-tokens'
import { IUserRepository } from '@/core/user/repository/user'
import { ITokenAdapter } from '@/libs/token'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

export const UserVerifyEmailSchema = InputValidator.object({
  email: InputValidator.email(),
  code: InputValidator.string().length(6, 'Verification code must be exactly 6 digits')
})

export class UserVerifyEmailUsecase implements IUsecase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly tokenService: ITokenAdapter
  ) {}

  @ValidateSchema(UserVerifyEmailSchema)
  async execute(input: UserVerifyEmailInput): Promise<UserVerifyEmailOutput> {
    const user = await this.userRepository.findOneWithRelation({ email: input.email }, { roles: true })

    if (!user) {
      throw new ApiNotFoundException('userNotFound')
    }

    if (user.isEmailVerified) {
      throw new ApiBadRequestException('emailAlreadyVerified')
    }

    const verification = await this.userRepository.findEmailVerificationByEmail(input.email)

    if (!verification || verification.code !== input.code) {
      throw new ApiBadRequestException('invalidOtp')
    }

    if (new Date() > new Date(verification.expiresAt)) {
      throw new ApiBadRequestException('expiredOtp')
    }

    const updatedUser = new UserEntity({
      ...user,
      isEmailVerified: true
    })
    await this.userRepository.create(updatedUser.toObject())

    await this.userRepository.removeEmailVerification(verification.id)

    return issueAuthTokens(this.tokenService, user)
  }
}

export type UserVerifyEmailInput = Infer<typeof UserVerifyEmailSchema>
export type UserVerifyEmailOutput = AuthTokensOutput
