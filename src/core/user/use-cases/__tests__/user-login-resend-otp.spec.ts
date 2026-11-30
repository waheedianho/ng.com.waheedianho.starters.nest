import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { ICacheAdapter } from '@/infra/cache'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { ILoginResendOtpAdapter } from '@/modules/login/adapter'
import { CryptoUtils } from '@/utils/crypto'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { TestUtils } from '@/utils/test/util'

import { UserEntity } from '../../entity/user'
import { getLoginMfaCacheKey, LOGIN_OTP_TTL_MS, LoginMfaChallenge, MAX_LOGIN_OTP_RESENDS } from '../../helper/login-mfa'
import { IUserRepository } from '../../repository/user'
import { LoginResendOtpUsecase } from '../user-login-resend-otp'

describe(LoginResendOtpUsecase.name, () => {
  let usecase: ILoginResendOtpAdapter
  let repository: IUserRepository
  let cache: ICacheAdapter
  let event: IEventAdapter

  const mockUser = new UserEntity({
    id: IDGeneratorUtils.uuid(),
    name: 'Test User',
    email: 'test@example.com',
    roles: [new RoleEntity({ id: IDGeneratorUtils.uuid(), name: RoleEnum.USER })],
    isEmailVerified: true
  })

  const mfaToken = 'sample-mfa-token-123'

  const createChallenge = (overrides: Partial<LoginMfaChallenge> = {}): LoginMfaChallenge => ({
    userId: mockUser.id,
    email: mockUser.email,
    otpHash: CryptoUtils.createHash('111111'),
    attempts: 2,
    resendCount: 0,
    expiresAt: Date.now() + 5 * 60 * 1000,
    ...overrides
  })

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      providers: [
        {
          provide: IUserRepository,
          useValue: {
            findOne: jest.fn()
          }
        },
        {
          provide: ICacheAdapter,
          useValue: {
            get: jest.fn(),
            set: jest.fn().mockResolvedValue(undefined),
            del: jest.fn().mockResolvedValue(undefined)
          }
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: ILoginResendOtpAdapter,
          useFactory: (userRepository: IUserRepository, cacheAdapter: ICacheAdapter, eventAdapter: IEventAdapter) => {
            return new LoginResendOtpUsecase(userRepository, cacheAdapter, eventAdapter)
          },
          inject: [IUserRepository, ICacheAdapter, IEventAdapter]
        }
      ]
    }).compile()

    usecase = app.get(ILoginResendOtpAdapter)
    repository = app.get(IUserRepository)
    cache = app.get(ICacheAdapter)
    event = app.get(IEventAdapter)
  })

  test('when mfa challenge is missing, should throw ApiBadRequestException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(null)

    await expect(usecase.execute({ mfaToken })).rejects.toThrow(new ApiBadRequestException('expiredOtp'))
  })

  test('when mfa challenge is expired, should delete cache entry and throw ApiBadRequestException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge({ expiresAt: Date.now() - 1000 })))
    const delSpy = jest.spyOn(cache, 'del')

    await expect(usecase.execute({ mfaToken })).rejects.toThrow(new ApiBadRequestException('expiredOtp'))
    expect(delSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken))
  })

  test('when resend limit is exceeded, should throw ApiBadRequestException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge({ resendCount: MAX_LOGIN_OTP_RESENDS })))

    await expect(usecase.execute({ mfaToken })).rejects.toThrow(new ApiBadRequestException('tooManyOtpResends'))
  })

  test('when user is not found, should delete cache entry and throw ApiNotFoundException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge()))
    jest.spyOn(repository, 'findOne').mockResolvedValue(null as unknown as UserEntity)
    const delSpy = jest.spyOn(cache, 'del')

    await expect(usecase.execute({ mfaToken })).rejects.toThrow(ApiNotFoundException)
    expect(delSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken))
  })

  test('when challenge is valid, should update OTP, reset attempts, increment resendCount, and emit email', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge()))
    jest.spyOn(repository, 'findOne').mockResolvedValue(mockUser)
    const setSpy = jest.spyOn(cache, 'set')
    const emitSpy = jest.spyOn(event, 'emit')

    const result = await usecase.execute({ mfaToken })

    expect(result).toEqual({ sent: true, message: 'Verification code resent successfully' })

    expect(emitSpy).toHaveBeenCalledWith(
      EventNameEnum.SEND_EMAIL,
      expect.objectContaining({
        email: mockUser.email,
        template: 'login-otp',
        payload: expect.objectContaining({
          name: mockUser.name,
          otp: expect.stringMatching(/^\d{6}$/),
          expiresInMinutes: 10
        })
      })
    )

    const emittedPayload = emitSpy.mock.calls[0][1] as { payload: { otp: string } }
    expect(setSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken), expect.any(String), { PX: LOGIN_OTP_TTL_MS })

    const updated = JSON.parse(setSpy.mock.calls[0][1] as string) as LoginMfaChallenge
    expect(updated).toEqual({
      userId: mockUser.id,
      email: mockUser.email,
      otpHash: CryptoUtils.createHash(emittedPayload.payload.otp),
      attempts: 0,
      resendCount: 1,
      expiresAt: expect.any(Number)
    })
  })
})
