import { Test } from '@nestjs/testing'

import { IUserRepository } from '@/core/user/repository/user'
import { IHttpAdapter } from '@/infra/http'
import { ISecretsAdapter } from '@/infra/secrets'
import { ITokenAdapter } from '@/libs/token'
import { ApiRequest } from '@/utils/request'
import { TestUtils } from '@/utils/test/util'

import { IUserRegisterAdapter } from '../../user/adapter'
import { ILoginAdapter, ILoginResendOtpAdapter, ILoginVerifyOtpAdapter, IRefreshTokenAdapter } from '../adapter'
import { LoginController } from '../controller'

describe(LoginController.name, () => {
  let controller: LoginController
  let loginUsecase: jest.Mocked<ILoginAdapter>
  let verifyOtpUsecase: jest.Mocked<ILoginVerifyOtpAdapter>
  let resendOtpUsecase: jest.Mocked<ILoginResendOtpAdapter>
  let refreshTokenUsecase: jest.Mocked<IRefreshTokenAdapter>
  let registerUsecase: jest.Mocked<IUserRegisterAdapter>

  const trace = TestUtils.getMockTracing()

  beforeEach(async () => {
    loginUsecase = { execute: jest.fn() }
    verifyOtpUsecase = { execute: jest.fn() }
    resendOtpUsecase = { execute: jest.fn() }
    refreshTokenUsecase = { execute: jest.fn() }
    registerUsecase = { execute: jest.fn() }

    const moduleRef = await Test.createTestingModule({
      controllers: [LoginController],
      providers: [
        { provide: ILoginAdapter, useValue: loginUsecase },
        { provide: ILoginVerifyOtpAdapter, useValue: verifyOtpUsecase },
        { provide: ILoginResendOtpAdapter, useValue: resendOtpUsecase },
        { provide: IRefreshTokenAdapter, useValue: refreshTokenUsecase },
        { provide: IUserRegisterAdapter, useValue: registerUsecase },
        { provide: ISecretsAdapter, useValue: {} },
        { provide: IHttpAdapter, useValue: {} },
        { provide: IUserRepository, useValue: {} },
        { provide: ITokenAdapter, useValue: {} }
      ]
    }).compile()

    controller = moduleRef.get(LoginController)
  })

  test('register: should delegate to registerUsecase', async () => {
    const mockOutput = { created: true, id: TestUtils.getMockUUID() }
    registerUsecase.execute.mockResolvedValue(mockOutput)

    const body = { name: 'Jane', email: 'jane@example.com', password: 'Password@123' }
    const req = { body } as ApiRequest
    const result = await controller.register(req)

    expect(result).toEqual(mockOutput)
    expect(registerUsecase.execute).toHaveBeenCalledWith(body)
  })

  test('login: should delegate to loginUsecase and return 2FA challenge', async () => {
    const mockOutput = {
      requires2FA: true,
      mfaToken: 'mfa-token-123',
      message: 'Verification code sent to your email'
    }
    loginUsecase.execute.mockResolvedValue(mockOutput)

    const body = { email: 'user@example.com', password: 'secret' }
    const req = { body, user: trace.user, tracing: trace.tracing } as ApiRequest
    const result = await controller.login(req)

    expect(result).toEqual(mockOutput)
    expect(loginUsecase.execute).toHaveBeenCalledWith(body, { user: trace.user, tracing: trace.tracing })
  })

  test('verifyLoginOtp: should delegate to loginVerifyOtpUsecase and return tokens', async () => {
    const mockOutput = {
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      roles: ['USER']
    }
    verifyOtpUsecase.execute.mockResolvedValue(mockOutput)

    const body = { mfaToken: 'mfa-token-123', otp: '123456' }
    const req = { body, user: trace.user, tracing: trace.tracing } as ApiRequest
    const result = await controller.verifyLoginOtp(req)

    expect(result).toEqual(mockOutput)
    expect(verifyOtpUsecase.execute).toHaveBeenCalledWith(body, { user: trace.user, tracing: trace.tracing })
  })

  test('resendLoginOtp: should delegate to loginResendOtpUsecase', async () => {
    const mockOutput = { sent: true, message: 'Verification code resent successfully' }
    resendOtpUsecase.execute.mockResolvedValue(mockOutput)

    const body = { mfaToken: 'mfa-token-123' }
    const req = { body } as ApiRequest
    const result = await controller.resendLoginOtp(req)

    expect(result).toEqual(mockOutput)
    expect(resendOtpUsecase.execute).toHaveBeenCalledWith(body)
  })

  test('refresh: should delegate to refreshTokenUsecase', async () => {
    const mockOutput = { accessToken: 'new-access', refreshToken: 'new-refresh' }
    refreshTokenUsecase.execute.mockResolvedValue(mockOutput)

    const body = { refreshToken: 'refresh-token' }
    const req = { body } as ApiRequest
    const result = await controller.refresh(req)

    expect(result).toEqual(mockOutput)
    expect(refreshTokenUsecase.execute).toHaveBeenCalledWith(body)
  })
})
