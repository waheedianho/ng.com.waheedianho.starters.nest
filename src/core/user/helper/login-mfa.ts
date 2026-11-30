import { SendEmailInput } from '@/infra/email'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'

export const LOGIN_OTP_TTL_MS = 10 * 60 * 1000
export const LOGIN_OTP_EXPIRES_IN_MINUTES = 10
export const MAX_LOGIN_OTP_ATTEMPTS = 5
export const MAX_LOGIN_OTP_RESENDS = 3

export type LoginMfaChallenge = {
  userId: string
  email: string
  otpHash: string
  attempts: number
  resendCount: number
  expiresAt: number
}

/** Build the cache key for a pending login 2FA challenge. */
export const getLoginMfaCacheKey = (mfaToken: string): string => `login:2fa:${mfaToken}`

/** Parse and validate a serialized login 2FA challenge from cache. */
export const parseLoginMfaChallenge = (raw: string | null): LoginMfaChallenge | null => {
  if (!raw) {
    return null
  }

  try {
    const parsed = JSON.parse(raw) as Partial<LoginMfaChallenge>
    if (
      typeof parsed?.userId !== 'string' ||
      typeof parsed?.email !== 'string' ||
      typeof parsed?.otpHash !== 'string' ||
      typeof parsed?.attempts !== 'number' ||
      typeof parsed?.resendCount !== 'number' ||
      typeof parsed?.expiresAt !== 'number'
    ) {
      return null
    }

    return parsed as LoginMfaChallenge
  } catch {
    return null
  }
}

/** Emit the email event containing a login 2FA OTP code. */
export const emitLoginOtpEmail = (event: IEventAdapter, params: { email: string; name: string; otp: string }): void => {
  event.emit<SendEmailInput>(EventNameEnum.SEND_EMAIL, {
    email: params.email,
    subject: 'Your login verification code',
    template: 'login-otp',
    payload: {
      name: params.name,
      otp: params.otp,
      expiresInMinutes: LOGIN_OTP_EXPIRES_IN_MINUTES
    }
  })
}
