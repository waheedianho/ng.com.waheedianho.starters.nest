import { ICacheAdapter } from '@/infra/cache'
import { IEventAdapter } from '@/libs/event'
import { CryptoUtils } from '@/utils/crypto'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IUsecase } from '@/utils/usecase'
import { Infer, InputValidator } from '@/utils/validator'

import {
  emitLoginOtpEmail,
  getLoginMfaCacheKey,
  LOGIN_OTP_TTL_MS,
  LoginMfaChallenge,
  MAX_LOGIN_OTP_RESENDS,
  parseLoginMfaChallenge
} from '../helper/login-mfa'
import { IUserRepository } from '../repository/user'

export const LoginResendOtpSchema = InputValidator.object({
  mfaToken: InputValidator.string().trim().min(1)
})

/** Re-issue a fresh 6-digit email OTP for an active login 2FA challenge. */
export class LoginResendOtpUsecase implements IUsecase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly cache: ICacheAdapter,
    private readonly event: IEventAdapter
  ) {}

  @ValidateSchema(LoginResendOtpSchema)
  async execute(input: LoginResendOtpInput): Promise<LoginResendOtpOutput> {
    const cacheKey = getLoginMfaCacheKey(input.mfaToken)
    const raw = await this.cache.get(cacheKey)
    const challenge = parseLoginMfaChallenge(raw)

    if (!challenge || Date.now() > challenge.expiresAt) {
      if (raw) {
        await this.cache.del(cacheKey)
      }
      throw new ApiBadRequestException('expiredOtp')
    }

    if (challenge.resendCount >= MAX_LOGIN_OTP_RESENDS) {
      throw new ApiBadRequestException('tooManyOtpResends')
    }

    const user = await this.userRepository.findOne({ id: challenge.userId })

    if (!user) {
      await this.cache.del(cacheKey)
      throw new ApiNotFoundException('userNotFound')
    }

    const otp = CryptoUtils.generateOTP(6)

    const updatedChallenge: LoginMfaChallenge = {
      ...challenge,
      otpHash: CryptoUtils.createHash(otp),
      attempts: 0,
      resendCount: challenge.resendCount + 1,
      expiresAt: Date.now() + LOGIN_OTP_TTL_MS
    }

    await this.cache.set(cacheKey, JSON.stringify(updatedChallenge), { PX: LOGIN_OTP_TTL_MS })

    emitLoginOtpEmail(this.event, {
      email: user.email,
      name: user.name,
      otp
    })

    return { sent: true, message: 'Verification code resent successfully' }
  }
}

export type LoginResendOtpInput = Infer<typeof LoginResendOtpSchema>
export type LoginResendOtpOutput = { sent: boolean; message: string }
