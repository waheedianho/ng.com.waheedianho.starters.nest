import { ICacheAdapter } from '@/infra/cache'
import { ITokenAdapter } from '@/libs/token'
import { CryptoUtils } from '@/utils/crypto'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiForbiddenException, ApiNotFoundException } from '@/utils/exception'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

import { AuthTokensOutput, issueAuthTokens } from '../helper/auth-tokens'
import { getLoginMfaCacheKey, MAX_LOGIN_OTP_ATTEMPTS, parseLoginMfaChallenge } from '../helper/login-mfa'
import { IUserRepository } from '../repository/user'

export const LoginVerifyOtpSchema = InputValidator.object({
  mfaToken: InputValidator.string().trim().min(1),
  otp: InputValidator.string().trim().length(6, 'Verification code must be exactly 6 digits')
})

/** Verify a login 2FA email OTP challenge and issue access and refresh tokens. */
export class LoginVerifyOtpUsecase implements IUsecase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly tokenService: ITokenAdapter,
    private readonly cache: ICacheAdapter
  ) {}

  @ValidateSchema(LoginVerifyOtpSchema)
  async execute(input: LoginVerifyOtpInput, { tracing }: ApiTrancingInput): Promise<LoginVerifyOtpOutput> {
    const cacheKey = getLoginMfaCacheKey(input.mfaToken)
    const raw = await this.cache.get(cacheKey)
    const challenge = parseLoginMfaChallenge(raw)

    if (!challenge || Date.now() > challenge.expiresAt) {
      if (raw) {
        await this.cache.del(cacheKey)
      }
      throw new ApiBadRequestException('expiredOtp')
    }

    if (challenge.attempts >= MAX_LOGIN_OTP_ATTEMPTS) {
      await this.cache.del(cacheKey)
      throw new ApiBadRequestException('tooManyOtpAttempts')
    }

    const incomingHash = CryptoUtils.createHash(input.otp)
    if (!CryptoUtils.timingSafeEqual(incomingHash, challenge.otpHash)) {
      const nextAttempts = challenge.attempts + 1

      if (nextAttempts >= MAX_LOGIN_OTP_ATTEMPTS) {
        await this.cache.del(cacheKey)
        throw new ApiBadRequestException('tooManyOtpAttempts')
      }

      const remainingMs = Math.max(1000, challenge.expiresAt - Date.now())
      await this.cache.set(cacheKey, JSON.stringify({ ...challenge, attempts: nextAttempts }), { PX: remainingMs })

      throw new ApiBadRequestException('invalidOtp')
    }

    await this.cache.del(cacheKey)

    const user = await this.userRepository.findOneWithRelation({ id: challenge.userId }, { roles: true })

    if (!user) {
      throw new ApiNotFoundException('userNotFound')
    }

    if (!user.isEmailVerified) {
      throw new ApiForbiddenException('userNotVerified')
    }

    tracing.logEvent('user-login', `${user.email}`)

    return issueAuthTokens(this.tokenService, user)
  }
}

export type LoginVerifyOtpInput = Infer<typeof LoginVerifyOtpSchema>
export type LoginVerifyOtpOutput = AuthTokensOutput
