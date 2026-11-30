import { Test } from '@nestjs/testing'

import { RoleEntity, RoleEnum } from '@/core/role/entity/role'
import { EmailVerificationEntity } from '@/core/user/entity/email-verification'
import { UserEntity } from '@/core/user/entity/user'
import { IUserRepository } from '@/core/user/repository/user'
import { ITokenAdapter, TokenLibModule } from '@/libs/token'
import { IUserVerifyEmailAdapter } from '@/modules/user/adapter'
import { ApiBadRequestException, ApiNotFoundException } from '@/utils/exception'
import { IDGeneratorUtils } from '@/utils/id-generator'

import { UserVerifyEmailUsecase } from '../user-verify-email'

describe(UserVerifyEmailUsecase.name, () => {
  let usecase: IUserVerifyEmailAdapter
  let repository: IUserRepository
  let tokenService: ITokenAdapter

  const mockUser = new UserEntity({
    id: IDGeneratorUtils.uuid(),
    name: 'Test User',
    email: 'user@example.com',
    roles: [new RoleEntity({ id: IDGeneratorUtils.uuid(), name: RoleEnum.USER })],
    isEmailVerified: false
  })

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      imports: [TokenLibModule],
      providers: [
        {
          provide: IUserRepository,
          useValue: {
            findOneWithRelation: jest.fn(),
            create: jest.fn(),
            findEmailVerificationByEmail: jest.fn(),
            removeEmailVerification: jest.fn()
          }
        },
        {
          provide: IUserVerifyEmailAdapter,
          useFactory: (userRepository: IUserRepository, token: ITokenAdapter) =>
            new UserVerifyEmailUsecase(userRepository, token),
          inject: [IUserRepository, ITokenAdapter]
        }
      ]
    }).compile()

    usecase = app.get(IUserVerifyEmailAdapter)
    repository = app.get(IUserRepository)
    tokenService = app.get(ITokenAdapter)
  })

  test('when user is not found, should throw ApiNotFoundException', async () => {
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(null as unknown as UserEntity)

    await expect(usecase.execute({ email: 'unknown@example.com', code: '123456' })).rejects.toThrow(
      ApiNotFoundException
    )
  })

  test('when user is already verified, should throw ApiBadRequestException', async () => {
    const verifiedUser = new UserEntity({ ...mockUser, isEmailVerified: true })
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(verifiedUser)

    await expect(usecase.execute({ email: mockUser.email, code: '123456' })).rejects.toThrow(
      new ApiBadRequestException('emailAlreadyVerified')
    )
    expect(repository.create).not.toHaveBeenCalled()
  })

  test('when OTP does not match, should throw ApiBadRequestException', async () => {
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(mockUser)
    const verification = new EmailVerificationEntity({
      id: IDGeneratorUtils.uuid(),
      email: mockUser.email,
      code: '654321',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    })
    jest.spyOn(repository, 'findEmailVerificationByEmail').mockResolvedValue(verification)

    await expect(usecase.execute({ email: mockUser.email, code: '123456' })).rejects.toThrow(ApiBadRequestException)
  })

  test('when OTP is expired, should throw ApiBadRequestException', async () => {
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(mockUser)
    const verification = new EmailVerificationEntity({
      id: IDGeneratorUtils.uuid(),
      email: mockUser.email,
      code: '123456',
      expiresAt: new Date(Date.now() - 1000)
    })
    jest.spyOn(repository, 'findEmailVerificationByEmail').mockResolvedValue(verification)

    await expect(usecase.execute({ email: mockUser.email, code: '123456' })).rejects.toThrow(ApiBadRequestException)
  })

  test('when OTP is valid, should mark verified, remove OTP, and return accessToken, refreshToken, and roles', async () => {
    jest.spyOn(repository, 'findOneWithRelation').mockResolvedValue(mockUser)
    const verification = new EmailVerificationEntity({
      id: IDGeneratorUtils.uuid(),
      email: mockUser.email,
      code: '123456',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000)
    })
    jest.spyOn(repository, 'findEmailVerificationByEmail').mockResolvedValue(verification)
    jest.spyOn(repository, 'create').mockResolvedValue({ created: true, id: mockUser.id })
    jest.spyOn(repository, 'removeEmailVerification').mockResolvedValue()

    const result = await usecase.execute({ email: mockUser.email, code: '123456' })

    expect(result).toEqual({
      accessToken: expect.any(String),
      refreshToken: expect.any(String),
      roles: [RoleEnum.USER]
    })
    expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ isEmailVerified: true }))
    expect(repository.removeEmailVerification).toHaveBeenCalledWith(verification.id)

    const accessPayload = await tokenService.verify<{ id: string; email: string; name: string }>(result.accessToken)
    const refreshPayload = await tokenService.verify<{ userId: string }>(result.refreshToken)
    expect(accessPayload).toEqual(
      expect.objectContaining({ id: mockUser.id, email: mockUser.email, name: mockUser.name })
    )
    expect(refreshPayload).toEqual(expect.objectContaining({ userId: mockUser.id }))
  })
})
