import { ZodMockSchema } from '@mikemajesty/zod-mock-schema'
import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { UserEntity, UserEntitySchema } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { CreatedModel } from '@/infra/repository'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { ISendEmailResetPasswordAdapter } from '@/modules/reset-password/adapter'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { IResetPasswordRepository } from '../../repository/reset-password'
import { ResetPasswordSendEmailInput, ResetPasswordSendEmailUsecase } from '../reset-password-send-email'

describe(ResetPasswordSendEmailUsecase.name, () => {
  let usecase: ISendEmailResetPasswordAdapter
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
          useValue: {
            removeByUserId: jest.fn(),
            create: jest.fn()
          }
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: ISendEmailResetPasswordAdapter,
          useFactory: (resetRepo: IResetPasswordRepository, userRepo: IUserRepository, eventAdapter: IEventAdapter) => {
            return new ResetPasswordSendEmailUsecase(resetRepo, userRepo, eventAdapter)
          },
          inject: [IResetPasswordRepository, IUserRepository, IEventAdapter]
        }
      ]
    }).compile()

    usecase = app.get(ISendEmailResetPasswordAdapter)
    repository = app.get(IResetPasswordRepository)
    userRepository = app.get(IUserRepository)
    event = app.get(IEventAdapter)
  })

  test('when no input is specified, should throw ApiBadRequestException with validation details', async () => {
    expect.assertions(2)
    try {
      await usecase.execute({} as ResetPasswordSendEmailInput)
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
      expect((error as ApiBadRequestException).parameters?.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ path: [TestUtils.nameOf<ResetPasswordSendEmailInput>('email')] })
        ])
      )
    }
  })

  const input: ResetPasswordSendEmailInput = { email: 'admin@admin.com' }

  test('when user not found, should expect an error', async () => {
    userRepository.findOne = TestUtils.mockResolvedValue<UserEntity>(null)

    await expect(usecase.execute(input)).rejects.toThrow(ApiNotFoundException)
  })

  const userMock = new ZodMockSchema(UserEntitySchema)
  const user = userMock.generate<UserEntity>({
    overrides: {
      roles: [new RoleEntity({ id: TestUtils.getMockUUID(), name: RoleEnum.USER })]
    }
  })

  test('when user exists, should generate 6-digit OTP and send email', async () => {
    userRepository.findOne = TestUtils.mockResolvedValue<UserEntity>(user)
    repository.removeByUserId = jest.fn().mockResolvedValue(undefined)
    repository.create = TestUtils.mockResolvedValue<CreatedModel>()

    await expect(usecase.execute(input)).resolves.toBeUndefined()
    expect(repository.removeByUserId).toHaveBeenCalledWith(user.id)
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        token: expect.stringMatching(/^\d{6}$/)
      })
    )
    expect(event.emit).toHaveBeenCalledWith(EventNameEnum.SEND_EMAIL, {
      email: user.email,
      subject: 'Reset password',
      template: 'reque-reset-password',
      payload: {
        name: user.name,
        otp: expect.stringMatching(/^\d{6}$/)
      }
    })
  })
})
