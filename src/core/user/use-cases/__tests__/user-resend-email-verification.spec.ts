import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { UserEntity } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { EmitEventOutput, IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { IUserResendEmailVerificationAdapter } from '@/modules/user/adapter'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { TestUtils } from '@/utils/test/util'

import { UserResendEmailVerificationUsecase } from '../user-resend-email-verification'

describe(UserResendEmailVerificationUsecase.name, () => {
  let usecase: IUserResendEmailVerificationAdapter
  let repository: IUserRepository
  let event: IEventAdapter

  const mockUser = new UserEntity({
    id: IDGeneratorUtils.uuid(),
    name: 'Test User',
    email: 'test@example.com',
    roles: [new RoleEntity({ id: IDGeneratorUtils.uuid(), name: RoleEnum.USER })],
    isEmailVerified: false
  })

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      providers: [
        {
          provide: IUserRepository,
          useValue: {
            findOne: jest.fn(),
            saveEmailVerification: jest.fn()
          }
        },
        {
          provide: IEventAdapter,
          useValue: {
            emit: TestUtils.mockResolvedValue<EmitEventOutput>()
          }
        },
        {
          provide: IUserResendEmailVerificationAdapter,
          useFactory: (userRepository: IUserRepository, eventAdapter: IEventAdapter) =>
            new UserResendEmailVerificationUsecase(userRepository, eventAdapter),
          inject: [IUserRepository, IEventAdapter]
        }
      ]
    }).compile()

    usecase = app.get(IUserResendEmailVerificationAdapter)
    repository = app.get(IUserRepository)
    event = app.get(IEventAdapter)
  })

  test('when user is not found, should throw ApiNotFoundException', async () => {
    jest.spyOn(repository, 'findOne').mockResolvedValue(null as unknown as UserEntity)

    await expect(usecase.execute({ email: 'unknown@example.com' })).rejects.toThrow(ApiNotFoundException)
  })

  test('when user is already verified, should throw ApiBadRequestException', async () => {
    const verifiedUser = new UserEntity({ ...mockUser, isEmailVerified: true })
    jest.spyOn(repository, 'findOne').mockResolvedValue(verifiedUser)

    await expect(usecase.execute({ email: mockUser.email })).rejects.toThrow(ApiBadRequestException)
  })

  test('when user is unverified, should save new OTP and emit verify-email event', async () => {
    jest.spyOn(repository, 'findOne').mockResolvedValue(mockUser)
    jest.spyOn(repository, 'saveEmailVerification').mockImplementation(async (v) => v)
    const emitSpy = jest.spyOn(event, 'emit')

    const result = await usecase.execute({ email: mockUser.email })

    expect(result).toEqual({ sent: true, message: 'Verification code resent successfully' })
    expect(repository.saveEmailVerification).toHaveBeenCalledWith(
      expect.objectContaining({
        email: mockUser.email,
        code: expect.stringMatching(/^\d{6}$/)
      })
    )
    expect(emitSpy).toHaveBeenCalledWith(
      EventNameEnum.SEND_EMAIL,
      expect.objectContaining({
        email: mockUser.email,
        template: 'verify-email',
        payload: expect.objectContaining({
          name: mockUser.name,
          otp: expect.stringMatching(/^\d{6}$/)
        })
      })
    )
  })
})
