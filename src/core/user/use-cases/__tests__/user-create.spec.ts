import { ZodMockSchema } from '@mikemajesty/zod-mock-schema'
import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEntitySchema } from '@/core/role/entity/role'
import { IRoleRepository } from '@/core/role/repository/role'
import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { CreatedModel } from '@/infra/repository'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { IUserCreateAdapter } from '@/modules/user/adapter'
import { ApiBadRequestException, ApiConflictException, ApiNotFoundException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { UserEntity, UserEntitySchema } from '../../entity/user'
import { UserPasswordEntitySchema } from '../../entity/user-password'
import { IUserRepository } from '../../repository/user'
import { UserCreateInput, UserCreateSchema, UserCreateUsecase } from '../user-create'

describe(UserCreateUsecase.name, () => {
  let usecase: IUserCreateAdapter
  let repository: IUserRepository
  let roleRepository: IRoleRepository
  let event: IEventAdapter

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      imports: [LoggerModule],
      providers: [
        {
          provide: IUserRepository,
          useValue: {
            saveEmailVerification: jest.fn()
          }
        },
        {
          provide: IRoleRepository,
          useValue: {}
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: IUserCreateAdapter,
          useFactory: (
            userRepository: IUserRepository,
            logger: ILoggerAdapter,
            eventAdapter: IEventAdapter,
            roleRepo: IRoleRepository
          ) => {
            return new UserCreateUsecase(userRepository, logger, eventAdapter, roleRepo)
          },
          inject: [IUserRepository, ILoggerAdapter, IEventAdapter, IRoleRepository]
        }
      ]
    }).compile()

    usecase = app.get(IUserCreateAdapter)
    repository = app.get(IUserRepository)
    roleRepository = app.get(IRoleRepository)
    event = app.get(IEventAdapter)
  })

  test('when no input is specified, should throw ApiBadRequestException with validation details', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({} as UserCreateInput, TestUtils.getMockTracing())
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: [TestUtils.nameOf<UserCreateInput>('email')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<UserCreateInput>('name')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<UserCreateInput>('password')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<UserCreateInput>('roles')] })
        ])
      )
    }
  })

  const userCreateMock = new ZodMockSchema(UserCreateSchema)
  const input = userCreateMock.generate()

  test('when role not found, should expect an error', async () => {
    roleRepository.findIn = TestUtils.mockResolvedValue<RoleEntity[]>([])

    await expect(usecase.execute(input, TestUtils.getMockTracing())).rejects.toThrow(ApiNotFoundException)
  })

  const roleMock = new ZodMockSchema(RoleEntitySchema)
  const roles = roleMock.generateMany<RoleEntity>(2, {
    overrides: {
      permissions: []
    }
  })

  const userPasswordMock = new ZodMockSchema(UserPasswordEntitySchema)
  const password = userPasswordMock.generate({
    overrides: {
      password: `8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918`
    }
  })

  const userMock = new ZodMockSchema(UserEntitySchema)
  const user = userMock.generate<UserEntity>({
    overrides: {
      roles,
      password
    }
  })

  test('when user already exists, should expect an error', async () => {
    roleRepository.findIn = TestUtils.mockResolvedValue<RoleEntity[]>(roles)
    repository.findOne = TestUtils.mockResolvedValue<UserEntity>(user)

    await expect(usecase.execute(input, TestUtils.getMockTracing())).rejects.toThrow(ApiConflictException)
  })

  test('when user created successfully, should save email verification and emit verify-email event', async () => {
    roleRepository.findIn = TestUtils.mockResolvedValue<RoleEntity[]>(roles)
    repository.findOne = TestUtils.mockResolvedValue<UserEntity>(null)
    const createOutput = { created: true, id: TestUtils.getMockUUID() }
    repository.create = TestUtils.mockResolvedValue<CreatedModel>(createOutput)
    repository.saveEmailVerification = jest.fn().mockImplementation(async (v) => v)

    await expect(usecase.execute(input, TestUtils.getMockTracing())).resolves.toEqual(createOutput)
    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ isEmailVerified: false }))
    expect(repository.saveEmailVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        email: input.email,
        code: expect.stringMatching(/^\d{6}$/)
      })
    )
    expect(event.emit).toHaveBeenCalledWith(
      EventNameEnum.SEND_EMAIL,
      expect.objectContaining({
        email: input.email,
        subject: 'Verify your email address',
        template: 'verify-email',
        payload: expect.objectContaining({
          name: input.name,
          otp: expect.stringMatching(/^\d{6}$/)
        })
      })
    )
  })
})
