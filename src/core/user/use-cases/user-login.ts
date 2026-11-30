import { ICacheAdapter } from '@/infra/cache'
import { IEventAdapter } from '@/libs/event'
import { CryptoUtils } from '@/utils/crypto'
import { ValidateSchema } from '@/utils/decorators'
import { ApiBadRequestException, ApiForbiddenException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'
import { Infer } from '@/utils/validator'

import { UserEntitySchema } from '../entity/user'
import { UserPasswordEntity, UserPasswordEntitySchema } from '../entity/user-password'
import { emitLoginOtpEmail, getLoginMfaCacheKey, LOGIN_OTP_TTL_MS, LoginMfaChallenge } from '../helper/login-mfa'
import { IUserRepository } from '../repository/user'

export const LoginSchema = UserEntitySchema.pick({
  email: true
}).and(UserPasswordEntitySchema.pick({ password: true }))

/** Authenticate credentials and issue a 2FA email OTP challenge before granting tokens. */
export class LoginUsecase implements IUsecase {
  constructor(
    private readonly userRepository: IUserRepository,
    private readonly cache: ICacheAdapter,
    private readonly event: IEventAdapter
  ) {}

  @ValidateSchema(LoginSchema)
  async execute(input: LoginInput, { tracing }: ApiTrancingInput): Promise<LoginOutput> {
    const user = await this.userRepository.findOneWithRelation(
      {
        email: input.email
      },
      { password: true, roles: true }
    )

    if (!user) {
      throw new ApiNotFoundException('userNotFound')
    }

    if (!user.isEmailVerified) {
      throw new ApiForbiddenException('userNotVerified')
    }

    if (!user.password?.password) {
      throw new ApiBadRequestException('incorrectPassword')
    }

    const passwordEntity = new UserPasswordEntity({ id: IDGeneratorUtils.uuid(), password: input.password })

    passwordEntity.createPassword()

    passwordEntity.verifyPassword(user.password.password)

    const mfaToken = CryptoUtils.generateRandomToken()
    const otp = CryptoUtils.generateOTP(6)

    const challenge: LoginMfaChallenge = {
      userId: user.id,
      email: user.email,
      otpHash: CryptoUtils.createHash(otp),
      attempts: 0,
      resendCount: 0,
      expiresAt: Date.now() + LOGIN_OTP_TTL_MS
    }

    await this.cache.set(getLoginMfaCacheKey(mfaToken), JSON.stringify(challenge), { PX: LOGIN_OTP_TTL_MS })

    emitLoginOtpEmail(this.event, {
      email: user.email,
      name: user.name,
      otp
    })

    tracing.logEvent('user-login-otp-sent', `${user.email}`)

    return {
      requires2FA: true,
      mfaToken,
      message: 'Verification code sent to your email'
    }
  }
}

export type LoginInput = Infer<typeof LoginSchema>
export type LoginOutput = { requires2FA: boolean; mfaToken: string; message: string }
