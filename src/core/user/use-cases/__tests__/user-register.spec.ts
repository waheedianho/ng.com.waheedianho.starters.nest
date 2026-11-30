import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { IRoleRepository } from '@/core/role/repository/role'
import { UserEntity } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { CreatedModel } from '@/infra/repository'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { IUserRegisterAdapter } from '@/modules/user/adapter'
import { ApiBadRequestException, ApiConflictException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { TestUtils } from '@/utils/test/util'

import { UserRegisterInput, UserRegisterUsecase } from '../user-register'

describe(UserRegisterUsecase.name, () => {
  let usecase: IUserRegisterAdapter
  let repository: IUserRepository
  let roleRepository: IRoleRepository
  let event: IEventAdapter

  const userRole = new RoleEntity({ id: IDGeneratorUtils.uuid(), name: RoleEnum.USER })

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      imports: [LoggerModule],
      providers: [
        {
          provide: IUserRepository,
          useValue: {
            findOne: jest.fn(),
            create: jest.fn(),
            saveEmailVerification: jest.fn()
          }
        },
        {
          provide: IRoleRepository,
          useValue: {
            findIn: jest.fn()
          }
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: IUserRegisterAdapter,
          useFactory: (
            userRepository: IUserRepository,
            logger: ILoggerAdapter,
            eventAdapter: IEventAdapter,
            roleRepo: IRoleRepository
          ) => new UserRegisterUsecase(userRepository, logger, eventAdapter, roleRepo),
          inject: [IUserRepository, ILoggerAdapter, IEventAdapter, IRoleRepository]
        }
      ]
    }).compile()

    usecase = app.get(IUserRegisterAdapter)
    repository = app.get(IUserRepository)
    roleRepository = app.get(IRoleRepository)
    event = app.get(IEventAdapter)
  })

  test('when no input is specified, should throw ApiBadRequestException', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({} as UserRegisterInput)
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: [TestUtils.nameOf<UserRegisterInput>('name')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<UserRegisterInput>('email')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<UserRegisterInput>('password')] })
        ])
      )
    }
  })

  test('when attempting to register with BACKOFFICE role, should reject validation', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({
        name: 'Hacker',
        email: 'hacker@example.com',
        password: 'Password@123',
        roles: [RoleEnum.BACKOFFICE]
      } as unknown as UserRegisterInput)
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ message: 'Only USER role is permitted for public registration' })
        ])
      )
    }
  })

  test('when user already exists, should throw ApiConflictException', async () => {
    jest.spyOn(repository, 'findOne').mockResolvedValue(
      new UserEntity({
        id: IDGeneratorUtils.uuid(),
        name: 'Existing',
        email: 'test@example.com',
        roles: [userRole]
      })
    )

    await expect(
      usecase.execute({
        name: 'Test User',
        email: 'test@example.com',
        password: 'Password@123',
        roles: [RoleEnum.USER]
      })
    ).rejects.toThrow(ApiConflictException)
  })

  test('when role does not exist in db, should throw ApiNotFoundException', async () => {
    jest.spyOn(repository, 'findOne').mockResolvedValue(null as unknown as UserEntity)
    jest.spyOn(roleRepository, 'findIn').mockResolvedValue([])

    await expect(
      usecase.execute({
        name: 'Test User',
        email: 'test@example.com',
        password: 'Password@123',
        roles: [RoleEnum.USER]
      })
    ).rejects.toThrow(ApiNotFoundException)
  })

  test('when registering successfully, should create unverified user, save OTP, and emit verify-email event', async () => {
    jest.spyOn(repository, 'findOne').mockResolvedValue(null as unknown as UserEntity)
    jest.spyOn(roleRepository, 'findIn').mockResolvedValue([userRole])
    const createdResult: CreatedModel = { created: true, id: TestUtils.getMockUUID() }
    jest.spyOn(repository, 'create').mockResolvedValue(createdResult)
    jest.spyOn(repository, 'saveEmailVerification').mockImplementation(async (v) => v)
    const emitSpy = jest.spyOn(event, 'emit')

    const result = await usecase.execute({
      name: 'Public User',
      email: 'user@example.com',
      password: 'Password@123',
      timezone: 'Europe/London'
    })

    expect(result).toEqual(createdResult)
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'user@example.com',
        timezone: 'Europe/London',
        isEmailVerified: false
      })
    )
    expect(repository.saveEmailVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'user@example.com',
        code: expect.stringMatching(/^\d{6}$/)
      })
    )
    expect(emitSpy).toHaveBeenCalledWith(
      EventNameEnum.SEND_EMAIL,
      expect.objectContaining({
        email: 'user@example.com',
        template: 'verify-email',
        payload: expect.objectContaining({
          name: 'Public User',
          otp: expect.stringMatching(/^\d{6}$/)
        })
      })
    )
  })
})
