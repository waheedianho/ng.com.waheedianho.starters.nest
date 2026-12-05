import { Test } from '@nestjs/testing'

import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ApiNotFoundException, ApiUnprocessableEntityException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { PaymentEntity } from '../../entity/payment'
import { IPaymentRepository } from '../../repository/payment'
import { PaymentWebhookUsecase } from '../payment-webhook'

describe(PaymentWebhookUsecase.name, () => {
  let usecase: PaymentWebhookUsecase
  let paymentRepository: jest.Mocked<IPaymentRepository>
  let paymentProcessor: jest.Mocked<IPaymentProcessorAdapter>

  beforeEach(async () => {
    paymentRepository = {
      findByProviderReference: jest.fn(),
      findByReference: jest.fn(),
      updateOne: jest.fn()
    } as unknown as jest.Mocked<IPaymentRepository>

    paymentProcessor = {
      parseWebhook: jest.fn()
    } as unknown as jest.Mocked<IPaymentProcessorAdapter>

    const app = await Test.createTestingModule({
      imports: [LoggerModule],
      providers: [
        { provide: IPaymentRepository, useValue: paymentRepository },
        { provide: IPaymentProcessorAdapter, useValue: paymentProcessor },
        {
          provide: PaymentWebhookUsecase,
          useFactory: (repo: IPaymentRepository, processor: IPaymentProcessorAdapter, logger: ILoggerAdapter) =>
            new PaymentWebhookUsecase(repo, processor, logger),
          inject: [IPaymentRepository, IPaymentProcessorAdapter, ILoggerAdapter]
        }
      ]
    }).compile()

    usecase = app.get(PaymentWebhookUsecase)
  })

  test('should throw ApiNotFoundException when payment cannot be matched', async () => {
    paymentProcessor.parseWebhook.mockReturnValue({
      provider: PaymentProviderEnum.STRIPE,
      eventType: 'checkout.session.completed',
      providerReference: 'cs_unknown',
      reference: 'pay_unknown',
      status: PaymentStatusEnum.SUCCEEDED,
      rawEvent: {}
    })
    paymentRepository.findByProviderReference.mockResolvedValue(null)
    paymentRepository.findByReference.mockResolvedValue(null)

    await expect(
      usecase.execute({
        provider: PaymentProviderEnum.STRIPE,
        rawBody: '{}',
        signature: 'sig',
        payload: {}
      })
    ).rejects.toThrow(ApiNotFoundException)
  })

  test('should update payment status on verified webhook event', async () => {
    const paidAt = new Date('2026-11-30T08:10:00.000Z')
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_1',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_1',
      amount: 5000,
      currency: 'USD',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })

    paymentProcessor.parseWebhook.mockReturnValue({
      provider: PaymentProviderEnum.STRIPE,
      eventType: 'checkout.session.completed',
      providerReference: 'cs_1',
      reference: 'pay_1',
      status: PaymentStatusEnum.SUCCEEDED,
      amount: 5000,
      currency: 'USD',
      paidAt,
      rawEvent: { id: 'evt_1' }
    })
    paymentRepository.findByProviderReference.mockResolvedValue(existing)

    const result = await usecase.execute({
      provider: PaymentProviderEnum.STRIPE,
      rawBody: '{"id":"evt_1"}',
      signature: 'sig',
      payload: { id: 'evt_1' }
    })

    expect(paymentRepository.updateOne).toHaveBeenCalledWith(
      { id: existing.id },
      expect.objectContaining({ status: PaymentStatusEnum.SUCCEEDED, paidAt })
    )
    expect(result).toEqual({
      received: true,
      reference: 'pay_1',
      provider: PaymentProviderEnum.STRIPE,
      status: PaymentStatusEnum.SUCCEEDED
    })
  })

  test('should not regress an already succeeded payment', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_2',
      provider: PaymentProviderEnum.PAYSTACK,
      providerReference: 'pay_2',
      amount: 5000,
      currency: 'NGN',
      status: PaymentStatusEnum.SUCCEEDED,
      customerEmail: 'buyer@example.com'
    })

    paymentProcessor.parseWebhook.mockReturnValue({
      provider: PaymentProviderEnum.PAYSTACK,
      eventType: 'charge.pending',
      providerReference: 'pay_2',
      reference: 'pay_2',
      status: PaymentStatusEnum.PENDING,
      rawEvent: {}
    })
    paymentRepository.findByProviderReference.mockResolvedValue(existing)

    const result = await usecase.execute({
      provider: PaymentProviderEnum.PAYSTACK,
      rawBody: '{}',
      signature: 'sig',
      payload: {}
    })

    expect(result.status).toBe(PaymentStatusEnum.SUCCEEDED)
  })

  test('should reject webhook when reported amount or currency mismatches stored payment', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_tampered',
      provider: PaymentProviderEnum.PAYSTACK,
      providerReference: 'pay_tampered',
      amount: 50000,
      currency: 'NGN',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })
    paymentRepository.findByProviderReference.mockResolvedValue(existing)

    paymentProcessor.parseWebhook.mockReturnValueOnce({
      provider: PaymentProviderEnum.PAYSTACK,
      eventType: 'charge.success',
      providerReference: 'pay_tampered',
      reference: 'pay_tampered',
      status: PaymentStatusEnum.SUCCEEDED,
      amount: 100,
      currency: 'NGN',
      rawEvent: {}
    })

    await expect(
      usecase.execute({
        provider: PaymentProviderEnum.PAYSTACK,
        rawBody: '{}',
        signature: 'sig',
        payload: {}
      })
    ).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()

    paymentProcessor.parseWebhook.mockReturnValueOnce({
      provider: PaymentProviderEnum.PAYSTACK,
      eventType: 'charge.success',
      providerReference: 'pay_tampered',
      reference: 'pay_tampered',
      status: PaymentStatusEnum.SUCCEEDED,
      amount: 50000,
      currency: 'USD',
      rawEvent: {}
    })

    await expect(
      usecase.execute({
        provider: PaymentProviderEnum.PAYSTACK,
        rawBody: '{}',
        signature: 'sig',
        payload: {}
      })
    ).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()
  })

  test('should acknowledge non-actionable webhook events without looking up payment', async () => {
    paymentProcessor.parseWebhook.mockReturnValue({
      provider: PaymentProviderEnum.STRIPE,
      eventType: 'charge.succeeded',
      providerReference: 'ch_test_111',
      status: PaymentStatusEnum.PENDING,
      ignored: true,
      rawEvent: { id: 'evt_3' }
    })

    const result = await usecase.execute({
      provider: PaymentProviderEnum.STRIPE,
      rawBody: '{"id":"evt_3"}',
      signature: 'sig',
      payload: { id: 'evt_3' }
    })

    expect(paymentRepository.findByProviderReference).not.toHaveBeenCalled()
    expect(paymentRepository.findByReference).not.toHaveBeenCalled()
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()
    expect(result).toEqual({
      received: true,
      ignored: true,
      provider: PaymentProviderEnum.STRIPE,
      eventType: 'charge.succeeded'
    })
  })

  test('should reject cross-provider webhook matched by reference', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_stripe_1',
      provider: PaymentProviderEnum.STRIPE,
      providerReference: 'cs_real_1',
      amount: 5000,
      currency: 'USD',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })

    paymentProcessor.parseWebhook.mockReturnValue({
      provider: PaymentProviderEnum.MOCK,
      eventType: 'mock.payment.updated',
      providerReference: 'mock_pay_stripe_1',
      reference: 'pay_stripe_1',
      status: PaymentStatusEnum.SUCCEEDED,
      rawEvent: {}
    })
    paymentRepository.findByProviderReference.mockResolvedValue(null)
    paymentRepository.findByReference.mockResolvedValue(existing)

    await expect(
      usecase.execute({
        provider: PaymentProviderEnum.MOCK,
        rawBody: '{}',
        payload: { reference: 'pay_stripe_1' }
      })
    ).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()
  })

  test('should reject live SUCCEEDED webhook missing amount or currency', async () => {
    const existing = new PaymentEntity({
      id: TestUtils.getMockUUID(),
      reference: 'pay_live_missing',
      provider: PaymentProviderEnum.PAYSTACK,
      providerReference: 'pay_live_missing',
      amount: 50000,
      currency: 'NGN',
      status: PaymentStatusEnum.PENDING,
      customerEmail: 'buyer@example.com'
    })

    paymentProcessor.parseWebhook.mockReturnValue({
      provider: PaymentProviderEnum.PAYSTACK,
      eventType: 'charge.success',
      providerReference: 'pay_live_missing',
      reference: 'pay_live_missing',
      status: PaymentStatusEnum.SUCCEEDED,
      rawEvent: {}
    })
    paymentRepository.findByProviderReference.mockResolvedValue(existing)

    await expect(
      usecase.execute({
        provider: PaymentProviderEnum.PAYSTACK,
        rawBody: '{}',
        signature: 'sig',
        payload: {}
      })
    ).rejects.toThrow(ApiUnprocessableEntityException)
    expect(paymentRepository.updateOne).not.toHaveBeenCalled()
  })
})
