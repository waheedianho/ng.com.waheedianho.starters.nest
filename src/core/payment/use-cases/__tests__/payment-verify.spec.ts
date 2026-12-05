import { Test } from '@nestjs/testing'

import { RoleEnum } from '@/core/role/entity/role'
import { IUserRepository } from '@/core/user/repository/user'
import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import {
  ApiBadRequestException,
  ApiForbiddenException,
  ApiNotFoundException,
  ApiUnprocessableEntityException
} from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { PaymentEntity } from '../../entity/payment'
import { IPaymentRepository } from '../../repository/payment'
import { PaymentVerifyInput, PaymentVerifyUsecase } from '../payment-verify'

describe(PaymentVerifyUsecase.name, () => {
  let usecase: PaymentVerifyUsecase
  let paymentRepository: jest.Mocked<IPaymentRepository>
  let paymentProcessor: jest.Mocked<IPaymentProcessorAdapter>
  let userRepository: jest.Mocked<IUserRepository>

  beforeEach(async () => {
    paymentRepository = {
      findByReference: jest.fn(),
      updateOne: jest.fn()
    } as unknown as jest.Mocked<IPaymentRepository>

    paymentProcessor = {
      verify: jest.fn()
    } as unknown as jest.Mocked<IPaymentProcessorAdapter>

    userRepository = {
      findOneWithRelation: jest.fn()
    } as unknown as jest.Mocked<IUserRepository>

    const app = await Test.createTestingModule({
      imports: [LoggerModule],
      providers: [
        { provide: IPaymentRepository, useValue: paymentRepository },
        { provide: IPaymentProcessorAdapter, useValue: paymentProcessor },
        { provide: IUserRepository, useValue: userRepository },
        {
          provide: PaymentVerifyUsecase,
          useFactory: (
            repo: IPaymentRepository,
            processor: IPaymentProcessorAdapter,
            logger: ILoggerAdapter,
            users: IUserRepository
          ) => new PaymentVerifyUsecase(repo, processor, logger, users),
          inject: [IPaymentRepository, IPaymentProcessorAdapter, ILoggerAdapter, IUserRepository]
        }
      ]
    }).compile()

    usecase = app.get(PaymentVerifyUsecase)
  })

  test('should throw ApiBadRequestException for empty reference', async () => {
    expect.assertions(1)
    try {
      await usecase.execute({ reference: '' } as PaymentVerifyInput)
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
    }
  })

  test('should throw ApiNotFoundException when payment does not exist', async () => {
    paymentRepository.findByReference.mockResolvedValue(null)
    await expect(usecase.execute({ reference: 'missing_ref' })).rejects.toThrow(ApiNotFoundException)
  })

  test('should return succeeded payment idempotently without calling provider', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_done',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_123',
      amount: 5000,
      currency: 'USD',
      status: PaymentStatusEnum.SUCCEEDED,
      customerEmail: 'buyer@example.com'
    })
    paymentRepository.findByReference.mockResolvedValue(existing)

    const result = await usecase.execute({ reference: 'pay_done' })

    expect(paymentProcessor.verify).not.toHaveBeenCalled()
    expect(result.status).toBe(PaymentStatusEnum.SUCCEEDED)
  })

  test('should verify pending payment with provider and update status', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_pending',
      provider: PaymentProviderEnum.PAYSTACK,
      providerReference: 'pay_pending',
      amount: 50000,
      currency: 'NGN',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })
    const paidAt = new Date('2026-11-30T08:00:00.000Z')
    paymentRepository.findByReference.mockResolvedValue(existing)
    paymentProcessor.verify.mockResolvedValue({
      provider: PaymentProviderEnum.PAYSTACK,
      providerReference: 'pay_pending',
      reference: 'pay_pending',
      status: PaymentStatusEnum.SUCCEEDED,
      amount: 50000,
      currency: 'NGN',
      paidAt,
      rawResponse: { status: true }
    })

    const result = await usecase.execute({ reference: 'pay_pending' })

    expect(paymentProcessor.verify).toHaveBeenCalledWith(
      { providerReference: 'pay_pending', reference: 'pay_pending' },
      PaymentProviderEnum.PAYSTACK
    )
    expect(paymentRepository.updateOne).toHaveBeenCalledWith(
      { id: existing.id },
      expect.objectContaining({ status: PaymentStatusEnum.SUCCEEDED, paidAt })
    )
    expect(result.status).toBe(PaymentStatusEnum.SUCCEEDED)
    expect(result.paidAt).toEqual(paidAt)
  })

  test('should reject verification when reported amount or currency mismatches stored payment', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_mismatch',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_mismatch',
      amount: 5000,
      currency: 'USD',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })
    paymentRepository.findByReference.mockResolvedValue(existing)

    paymentProcessor.verify.mockResolvedValueOnce({
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_mismatch',
      reference: 'pay_mismatch',
      status: PaymentStatusEnum.SUCCEEDED,
      amount: 100,
      currency: 'USD'
    })

    await expect(usecase.execute({ reference: 'pay_mismatch' })).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()

    paymentProcessor.verify.mockResolvedValueOnce({
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_mismatch',
      reference: 'pay_mismatch',
      status: PaymentStatusEnum.SUCCEEDED,
      amount: 5000,
      currency: 'NGN'
    })

    await expect(usecase.execute({ reference: 'pay_mismatch' })).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()
  })

  test('should reject live SUCCEEDED verification when provider omits amount or currency', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_missing_totals',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_missing_totals',
      amount: 5000,
      currency: 'USD',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })
    paymentRepository.findByReference.mockResolvedValue(existing)

    paymentProcessor.verify.mockResolvedValueOnce({
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_missing_totals',
      reference: 'pay_missing_totals',
      status: PaymentStatusEnum.SUCCEEDED
    })

    await expect(usecase.execute({ reference: 'pay_missing_totals' })).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()
  })

  test('should enforce payment ownership for non-backoffice callers', async () => {
    const ownerId = '11111111-1111-4111-8111-111111111111'
    const otherUserId = '22222222-2222-4222-8222-222222222222'
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_owned',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_owned',
      amount: 5000,
      currency: 'USD',
      status: PaymentStatusEnum.SUCCEEDED,
      customerEmail: 'buyer@example.com',
      userId: ownerId
    })
    paymentRepository.findByReference.mockResolvedValue(existing)
    userRepository.findOneWithRelation.mockResolvedValue({
      id: otherUserId,
      roles: [{ name: RoleEnum.USER }]
    } as never)

    await expect(
      usecase.execute(
        { reference: 'pay_owned' },
        { user: { id: otherUserId, email: 'other@example.com', name: 'Other' } }
      )
    ).rejects.toThrow(ApiForbiddenException)

    userRepository.findOneWithRelation.mockResolvedValue({
      id: otherUserId,
      roles: [{ name: RoleEnum.BACKOFFICE }]
    } as never)

    const adminResult = await usecase.execute(
      { reference: 'pay_owned' },
      { user: { id: otherUserId, email: 'admin@example.com', name: 'Admin' } }
    )
    expect(adminResult.reference).toBe('pay_owned')
  })
})
