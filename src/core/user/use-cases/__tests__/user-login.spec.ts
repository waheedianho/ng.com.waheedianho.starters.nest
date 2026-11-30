import { ZodMockSchema } from '@mikemajesty/zod-mock-schema'
import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEntitySchema } from '@/core/role/entity/role'
import { ICacheAdapter } from '@/infra/cache'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { ILoginAdapter } from '@/modules/login/adapter'
import { CryptoUtils } from '@/utils/crypto'
import { ApiBadRequestException, ApiForbiddenException, ApiNotFoundException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { UserEntity, UserEntitySchema } from '../../entity/user'
import { UserPasswordEntitySchema } from '../../entity/user-password'
import { getLoginMfaCacheKey, LOGIN_OTP_TTL_MS, LoginMfaChallenge } from '../../helper/login-mfa'
import { IUserRepository } from '../../repository/user'
import { LoginInput, LoginOutput, LoginSchema, LoginUsecase } from '../user-login'

describe(LoginUsecase.name, () => {
  let usecase: ILoginAdapter
  let repository: IUserRepository
  let cache: ICacheAdapter
  let event: IEventAdapter

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      providers: [
        {
          provide: IUserRepository,
          useValue: {}
        },
        {
          provide: ICacheAdapter,
          useValue: {
            set: jest.fn().mockResolvedValue(undefined)
          }
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: ILoginAdapter,
          useFactory: (userRepository: IUserRepository, cacheAdapter: ICacheAdapter, eventAdapter: IEventAdapter) => {
            return new LoginUsecase(userRepository, cacheAdapter, eventAdapter)
          },
          inject: [IUserRepository, ICacheAdapter, IEventAdapter]
        }
      ]
    }).compile()

    usecase = app.get(ILoginAdapter)
    repository = app.get(IUserRepository)
    cache = app.get(ICacheAdapter)
    event = app.get(IEventAdapter)
  })

  test('when no input is specified, should throw ApiBadRequestException with validation details', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({} as LoginInput, TestUtils.getMockTracing())
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: [TestUtils.nameOf<LoginInput>('email')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<LoginInput>('password')] })
        ])
      )
    }
  })

  const loginInputMock = new ZodMockSchema(LoginSchema)
  const input: LoginInput = loginInputMock.generate<LoginInput>({
    overrides: {
      email: 'admin@admin.com',
      password: '****'
    }
  })

  test('when user not found, should expect an error', async () => {
    repository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(null)

    await expect(usecase.execute(input, TestUtils.getMockTracing())).rejects.toThrow(ApiNotFoundException)
  })

  const userPasswordMock = new ZodMockSchema(UserPasswordEntitySchema)
  const password = userPasswordMock.generate({
    overrides: {
      password: '****'
    }
  })

  const roleMock = new ZodMockSchema(RoleEntitySchema)
  const roles = roleMock.generateMany<RoleEntity>(2, {
    overrides: {
      permissions: []
    }
  })

  const userMock = new ZodMockSchema(UserEntitySchema)
  const user = userMock.generate<UserEntity>({
    overrides: {
      roles,
      password,
      isEmailVerified: true
    }
  })

  test('when user email is not verified, should throw ApiForbiddenException', async () => {
    const unverifiedUser = userMock.generate<UserEntity>({
      overrides: {
        roles,
        password,
        isEmailVerified: false
      }
    })
    repository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(unverifiedUser)

    await expect(usecase.execute(input, TestUtils.getMockTracing())).rejects.toThrow(ApiForbiddenException)
  })

  test('when password is incorrect, should expect an error', async () => {
    repository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(user)

    await expect(usecase.execute(input, TestUtils.getMockTracing())).rejects.toThrow(ApiBadRequestException)
  })

  test('when user has no password set, should throw ApiBadRequestException', async () => {
    const userWithoutPassword = userMock.generate<UserEntity>({
      overrides: {
        roles,
        password: undefined,
        isEmailVerified: true
      }
    })
    repository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(userWithoutPassword)

    await expect(usecase.execute(input, TestUtils.getMockTracing())).rejects.toThrow(ApiBadRequestException)
  })

  test('when credentials are valid, should store 2FA OTP challenge, send email, and return mfaToken', async () => {
    user.password.password = '69bf0bc46f51b33377c4f3d92caf876714f6bbbe99e7544487327920873f9820'
    repository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(user)

    const cacheSetSpy = jest.spyOn(cache, 'set')
    const eventEmitSpy = jest.spyOn(event, 'emit')

    const result = await usecase.execute(input, TestUtils.getMockTracing())

    expect(result).toEqual({
      requires2FA: true,
      mfaToken: expect.any(String),
      message: 'Verification code sent to your email'
    } as LoginOutput)
    expect(result.mfaToken).toHaveLength(64)

    expect(eventEmitSpy).toHaveBeenCalledWith(
      EventNameEnum.SEND_EMAIL,
      expect.objectContaining({
        email: user.email,
        subject: 'Your login verification code',
        template: 'login-otp',
        payload: expect.objectContaining({
          name: user.name,
          otp: expect.stringMatching(/^\d{6}$/),
          expiresInMinutes: 10
        })
      })
    )

    const emittedPayload = eventEmitSpy.mock.calls[0][1] as { payload: { otp: string } }
    const expectedHash = CryptoUtils.createHash(emittedPayload.payload.otp)

    expect(cacheSetSpy).toHaveBeenCalledWith(getLoginMfaCacheKey(result.mfaToken), expect.any(String), {
      PX: LOGIN_OTP_TTL_MS
    })

    const storedChallenge = JSON.parse(cacheSetSpy.mock.calls[0][1] as string) as LoginMfaChallenge
    expect(storedChallenge).toEqual({
      userId: user.id,
      email: user.email,
      otpHash: expectedHash,
      attempts: 0,
      resendCount: 0,
      expiresAt: expect.any(Number)
    })
  })
})
