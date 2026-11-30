import { LoginInput, LoginOutput } from '@/core/user/use-cases/user-login'
import { LoginResendOtpInput, LoginResendOtpOutput } from '@/core/user/use-cases/user-login-resend-otp'
import { LoginVerifyOtpInput, LoginVerifyOtpOutput } from '@/core/user/use-cases/user-login-verify-otp'
import { RefreshTokenInput, RefreshTokenOutput } from '@/core/user/use-cases/user-refresh-token'
import { ApiTrancingInput } from '@/utils/request'
import { IUsecase } from '@/utils/usecase'

export abstract class ILoginAdapter implements IUsecase {
  abstract execute(input: LoginInput, trace: ApiTrancingInput): Promise<LoginOutput>
}

export abstract class ILoginVerifyOtpAdapter implements IUsecase {
  abstract execute(input: LoginVerifyOtpInput, trace: ApiTrancingInput): Promise<LoginVerifyOtpOutput>
}

export abstract class ILoginResendOtpAdapter implements IUsecase {
  abstract execute(input: LoginResendOtpInput): Promise<LoginResendOtpOutput>
}

export abstract class IRefreshTokenAdapter implements IUsecase {
  abstract execute(input: RefreshTokenInput): Promise<RefreshTokenOutput>
}
