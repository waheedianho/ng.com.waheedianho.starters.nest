import { ZodMockSchema } from '@mikemajesty/zod-mock-schema'
import { Test } from '@nestjs/testing'

import { RoleEntitySchema } from '@/core/role/entity/role'
import { UserEntity, UserEntitySchema } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { CreatedModel } from '@/infra/repository'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { IConfirmResetPasswordAdapter } from '@/modules/reset-password/adapter'
import { CryptoUtils } from '@/utils/crypto'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { ResetPasswordEntity } from '../../entity/reset-password'
import { IResetPasswordRepository } from '../../repository/reset-password'
import { ResetPasswordConfirmInput, ResetPasswordConfirmUsecase } from '../reset-password-confirm'

describe(ResetPasswordConfirmUsecase.name, () => {
  let usecase: IConfirmResetPasswordAdapter
  let repository: IResetPasswordRepository
  let userRepository: IUserRepository
  let event: IEventAdapter

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      imports: [],
      providers: [
        {
          provide: IUserRepository,
          useValue: {}
        },
        {
          provide: IResetPasswordRepository,
          useValue: {}
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: IConfirmResetPasswordAdapter,
          useFactory: (resetRepo: IResetPasswordRepository, userRepo: IUserRepository, eventAdapter: IEventAdapter) => {
            return new ResetPasswordConfirmUsecase(resetRepo, userRepo, eventAdapter)
          },
          inject: [IResetPasswordRepository, IUserRepository, IEventAdapter]
        }
      ]
    }).compile()

    usecase = app.get(IConfirmResetPasswordAdapter)
    repository = app.get(IResetPasswordRepository)
    userRepository = app.get(IUserRepository)
    event = app.get(IEventAdapter)
  })

  test('when no input is specified, should throw ApiBadRequestException with validation details', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({} as ResetPasswordConfirmInput)
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: [TestUtils.nameOf<ResetPasswordConfirmInput>('email')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<ResetPasswordConfirmInput>('otp')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<ResetPasswordConfirmInput>('password')] }),
          expect.objectContaining({ path: [TestUtils.nameOf<ResetPasswordConfirmInput>('confirmPassword')] })
        ])
      )
    }
  })

  test('when passwords are different, should expect an error', async () => {
    await expect(
      usecase.execute({
        email: 'user@example.com',
        otp: '123456',
        confirmPassword: '123456',
        password: '1234567'
      })
    ).rejects.toThrow(ApiBadRequestException)
  })

  const input: ResetPasswordConfirmInput = {
    email: 'user@example.com',
    otp: '123456',
    confirmPassword: 'newpassword',
    password: 'newpassword'
  }

  const resetPasswordMock = new ZodMockSchema(UserEntitySchema)
  const roleMock = new ZodMockSchema(RoleEntitySchema)
  const user = resetPasswordMock.generate<UserEntity>({
    overrides: {
      email: 'user@example.com',
      roles: [
        roleMock.generate({
          overrides: {
            permissions: []
          }
        })
      ]
    }
  })

  test('when user not found, should expect an error', async () => {
    userRepository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(null)

    await expect(usecase.execute(input)).rejects.toThrow(ApiNotFoundException)
  })

  test('when otp was expired or not found, should expect an error', async () => {
    userRepository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(user)
    repository.findByIdUserId = TestUtils.mockResolvedValue<ResetPasswordEntity>(null)

    await expect(usecase.execute(input)).rejects.toThrow(ApiBadRequestException)
  })

  test('when otp does not match, should expect an error', async () => {
    const mismatchedResetPassword = new ResetPasswordEntity({ id: TestUtils.getMockUUID(), token: '654321', user })
    userRepository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(user)
    repository.findByIdUserId = TestUtils.mockResolvedValue<ResetPasswordEntity>(mismatchedResetPassword)

    await expect(usecase.execute(input)).rejects.toThrow(ApiBadRequestException)
  })

  const defaultResetPassword = new ResetPasswordEntity({ id: TestUtils.getMockUUID(), token: '123456', user })
  test('when confirm successfully, should update password, send email, and remove otp', async () => {
    userRepository.findOneWithRelation = TestUtils.mockResolvedValue<UserEntity>(user)
    userRepository.create = TestUtils.mockResolvedValue<CreatedModel>()
    repository.findByIdUserId = TestUtils.mockResolvedValue<ResetPasswordEntity>(defaultResetPassword)
    repository.removeByUserId = jest.fn().mockResolvedValue(undefined)

    await expect(usecase.execute(input)).resolves.toBeUndefined()
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        password: expect.objectContaining({
          password: CryptoUtils.createHash(input.password)
        })
      })
    )
    expect(event.emit).toHaveBeenCalledWith(EventNameEnum.SEND_EMAIL, {
      email: user.email,
      subject: 'Password has been changed successfully',
      template: 'reset-password',
      payload: { name: user.name }
    })
    expect(repository.removeByUserId).toHaveBeenCalledWith(user.id)
  })
})
