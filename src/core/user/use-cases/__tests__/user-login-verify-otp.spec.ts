import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { ICacheAdapter } from '@/infra/cache'
import { ITokenAdapter, TokenLibModule } from '@/libs/token'
import { ILoginVerifyOtpAdapter } from '@/modules/login/adapter'
import { CryptoUtils } from '@/utils/crypto'
import { ApiBadRequestException, ApiForbiddenException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { TestUtils } from '@/utils/test/util'

import { UserEntity } from '../../entity/user'
import { getLoginMfaCacheKey, LoginMfaChallenge, MAX_LOGIN_OTP_ATTEMPTS } from '../../helper/login-mfa'
import { IUserRepository } from '../../repository/user'
import { LoginVerifyOtpInput, LoginVerifyOtpOutput, LoginVerifyOtpUsecase } from '../user-login-verify-otp'

describe(LoginVerifyOtpUsecase.name, () => {
  let usecase: ILoginVerifyOtpAdapter
  let repository: IUserRepository
  let cache: ICacheAdapter

  const mockUser = new UserEntity({
    id: IDGeneratorUtils.uuid(),
    name: 'Test User',
    email: 'test@example.com',
    roles: [new RoleEntity({ id: IDGeneratorUtils.uuid(), name: RoleEnum.USER })],
    isEmailVerified: true
  })

  const mfaToken = 'sample-mfa-token-123'
  const validOtp = '123456'

  const createChallenge = (overrides: Partial<LoginMfaChallenge> = {}): LoginMfaChallenge => ({
    userId: mockUser.id,
    email: mockUser.email,
    otpHash: CryptoUtils.createHash(validOtp),
    attempts: 0,
    resendCount: 0,
    expiresAt: Date.now() + 10 * 60 * 1000,
    ...overrides
  })

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      imports: [TokenLibModule],
      providers: [
        {
          provide: IUserRepository,
          useValue: {
            findOneWithRelation: jest.fn()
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
          provide: ILoginVerifyOtpAdapter,
          useFactory: (userRepository: IUserRepository, token: ITokenAdapter, cacheAdapter: ICacheAdapter) => {
            return new LoginVerifyOtpUsecase(userRepository, token, cacheAdapter)
          },
          inject: [IUserRepository, ITokenAdapter, ICacheAdapter]
        }
      ]
    }).compile()

    usecase = app.get(ILoginVerifyOtpAdapter)
    repository = app.get(IUserRepository)
    cache = app.get(ICacheAdapter)
  })

  test('when no input is specified, should throw ApiBadRequestException with validation details', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({} as LoginVerifyOtpInput, TestUtils.getMockTracing())
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: [TestUtils.nameOf<LoginVerifyOtpInput>('mfaToken')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<LoginVerifyOtpInput>('otp')] })
        ])
      )
    }
  })

  test('when mfa challenge is missing, should throw ApiBadRequestException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(null)

    await expect(usecase.execute({ mfaToken, otp: validOtp }, TestUtils.getMockTracing())).rejects.toThrow(
      new ApiBadRequestException('expiredOtp')
    )
  })

  test('when mfa challenge is expired, should delete cache entry and throw ApiBadRequestException', async () => {
    const expired = createChallenge({ expiresAt: Date.now() - 1000 })
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(expired))
    const delSpy = jest.spyOn(cache, 'del')

    await expect(usecase.execute({ mfaToken, otp: validOtp }, TestUtils.getMockTracing())).rejects.toThrow(
      new ApiBadRequestException('expiredOtp')
    )

    expect(delSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken))
  })

  test('when otp is invalid, should increment attempts and throw ApiBadRequestException', async () => {
    const challenge = createChallenge({ attempts: 1 })
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(challenge))
    const setSpy = jest.spyOn(cache, 'set')

    await expect(usecase.execute({ mfaToken, otp: '654321' }, TestUtils.getMockTracing())).rejects.toThrow(
      new ApiBadRequestException('invalidOtp')
    )

    expect(setSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken), expect.stringContaining('"attempts":2'), {
      PX: expect.any(Number)
    })
  })

  test('when invalid otp reaches max attempts, should delete challenge and throw ApiBadRequestException', async () => {
    const challenge = createChallenge({ attempts: MAX_LOGIN_OTP_ATTEMPTS - 1 })
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(challenge))
    const delSpy = jest.spyOn(cache, 'del')

    await expect(usecase.execute({ mfaToken, otp: '654321' }, TestUtils.getMockTracing())).rejects.toThrow(
      new ApiBadRequestException('tooManyOtpAttempts')
    )

    expect(delSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken))
  })

  test('when user is not found after otp check, should throw ApiNotFoundException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge()))
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(null as unknown as UserEntity)

    await expect(usecase.execute({ mfaToken, otp: validOtp }, TestUtils.getMockTracing())).rejects.toThrow(
      ApiNotFoundException
    )
  })

  test('when user email is not verified, should throw ApiForbiddenException', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge()))
    const unverifiedUser = new UserEntity({ ...mockUser, isEmailVerified: false })
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(unverifiedUser)

    await expect(usecase.execute({ mfaToken, otp: validOtp }, TestUtils.getMockTracing())).rejects.toThrow(
      ApiForbiddenException
    )
  })

  test('when otp is valid, should delete challenge and return tokens and roles', async () => {
    jest.spyOn(cache, 'get').mockResolvedValue(JSON.stringify(createChallenge()))
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(mockUser)
    const delSpy = jest.spyOn(cache, 'del')

    const result = await usecase.execute({ mfaToken, otp: validOtp }, TestUtils.getMockTracing())

    expect(delSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(mfaToken))
    expect(result).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      roles: [RoleEnum.USER]
    } as LoginVerifyOtpOutput)
  })
})
