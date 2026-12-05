import { Test } from '@nestjs/testing'

import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { IPaymentProcessorAdapter, PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ISecretsAdapter } from '@/infra/secrets'
import { EnvEnum } from '@/infra/secrets/types'
import { ApiBadRequestException, ApiConflictException } from '@/utils/exception'
import { TestUtils } from '@/utils/test/util'

import { PaymentEntity } from '../../entity/payment'
import { IPaymentRepository } from '../../repository/payment'
import { PaymentInitializeInput, PaymentInitializeUsecase } from '../payment-initialize'

describe(PaymentInitializeUsecase.name, () => {
  let usecase: PaymentInitializeUsecase
  let paymentRepository: jest.Mocked<IPaymentRepository>
  let paymentProcessor: jest.Mocked<IPaymentProcessorAdapter>

  beforeEach(async () => {
    paymentRepository = {
      findByReference: jest.fn(),
      create: jest.fn()
    } as unknown as jest.Mocked<IPaymentRepository>

    paymentProcessor = {
      getDefaultProvider: jest.fn().mockReturnValue(PaymentProviderEnum.MOCK),
      getProvider: jest.fn(),
      initialize: jest.fn(),
      verify: jest.fn(),
      parseWebhook: jest.fn()
    } as unknown as jest.Mocked<IPaymentProcessorAdapter>

    const app = await Test.createTestingModule({
      imports: [LoggerModule],
      providers: [
        { provide: IPaymentRepository, useValue: paymentRepository },
        { provide: IPaymentProcessorAdapter, useValue: paymentProcessor },
        {
          provide: ISecretsAdapter,
          useValue: {
            ENV: EnvEnum.TEST,
            IS_LOCAL: false,
            PAYMENT: {
              PROVIDER: PaymentProviderEnum.MOCK,
              DEFAULT_CURRENCY: 'USD'
            }
          }
        },
        {
          provide: PaymentInitializeUsecase,
          useFactory: (
            repo: IPaymentRepository,
            processor: IPaymentProcessorAdapter,
            secrets: ISecretsAdapter,
            logger: ILoggerAdapter
          ) => new PaymentInitializeUsecase(repo, processor, secrets, logger),
          inject: [IPaymentRepository, IPaymentProcessorAdapter, ISecretsAdapter, ILoggerAdapter]
        }
      ]
    }).compile()

    usecase = app.get(PaymentInitializeUsecase)
  })

  test('should throw ApiBadRequestException for invalid input', async () => {
    expect.assertions(1)
    try {
      await usecase.execute({ amount: -100 } as PaymentInitializeInput, TestUtils.getMockTracing())
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
    }
  })

  test('should throw ApiConflictException when reference already exists', async () => {
    paymentRepository.findByReference.mockResolvedValue({
      id: TestUtils.getMockUUID(),
      reference: 'pay_duplicate'
    } as PaymentEntity)

    await expect(
      usecase.execute(
        {
          amount: 5000,
          currency: 'USD',
          customerEmail: 'customer@example.com',
          reference: 'pay_duplicate'
        },
        TestUtils.getMockTracing()
      )
    ).rejects.toThrow(ApiConflictException)
  })

  test('should initialize payment with default provider and persist record', async () => {
    paymentRepository.findByReference.mockResolvedValue(null)
    paymentRepository.create.mockResolvedValue({ created: true, id: TestUtils.getMockUUID() })
    paymentProcessor.initialize.mockResolvedValue({
      provider: PaymentProviderEnum.MOCK,
      providerReference: 'mock_ref_123',
      checkoutUrl: 'http://localhost:5000/checkout',
      status: PaymentStatusEnum.PENDING,
      rawResponse: { mock: true }
    })

    const mockTrace = TestUtils.getMockTracing()
    const trace = {
      ...mockTrace,
      user: { ...mockTrace.user, email: 'customer@example.com' }
    }
    const result = await usecase.execute(
      {
        amount: 2500,
        reference: 'order_1001',
        description: 'Pro Plan'
      },
      trace
    )

    expect(paymentProcessor.getDefaultProvider).toHaveBeenCalled()
    expect(paymentProcessor.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        reference: 'order_1001',
        amount: 2500,
        currency: 'USD',
        customerEmail: trace.user.email,
        description: 'Pro Plan'
      }),
      PaymentProviderEnum.MOCK
    )
    expect(paymentRepository.create).toHaveBeenCalledTimes(1)
    expect(result).toEqual(
      expect.objectContaining({
        reference: 'order_1001',
        provider: PaymentProviderEnum.MOCK,
        providerReference: 'mock_ref_123',
        status: PaymentStatusEnum.PENDING,
        checkoutUrl: 'http://localhost:5000/checkout',
        amount: 2500,
        currency: 'USD'
      })
    )
  })

  test('should support per-request provider override', async () => {
    paymentRepository.findByReference.mockResolvedValue(null)
    paymentRepository.create.mockResolvedValue({ created: true, id: TestUtils.getMockUUID() })
    paymentProcessor.initialize.mockResolvedValue({
      provider: PaymentProviderEnum.PAYSTACK,
      providerReference: 'ps_ref_456',
      checkoutUrl: 'https://checkout.paystack.com/ps_ref_456',
      status: PaymentStatusEnum.PENDING
    })

    const result = await usecase.execute(
      {
        amount: 100000,
        currency: 'ngn',
        customerEmail: 'buyer@example.com',
        provider: PaymentProviderEnum.PAYSTACK,
        reference: 'order_ngn_1'
      },
      TestUtils.getMockTracing()
    )

    expect(paymentProcessor.initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 100000,
        currency: 'NGN',
        customerEmail: 'buyer@example.com'
      }),
      PaymentProviderEnum.PAYSTACK
    )
    expect(result.provider).toBe(PaymentProviderEnum.PAYSTACK)
    expect(result.currency).toBe('NGN')
  })

  test('should reject mock provider outside local and test environments', async () => {
    const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as unknown as ILoggerAdapter
    const prodSecrets = {
      ENV: EnvEnum.PRD,
      IS_LOCAL: false,
      PAYMENT: {
        PROVIDER: PaymentProviderEnum.STRIPE,
        DEFAULT_CURRENCY: 'USD'
      }
    } as unknown as ISecretsAdapter
    const prodUsecase = new PaymentInitializeUsecase(paymentRepository, paymentProcessor, prodSecrets, logger)

    paymentRepository.findByReference.mockResolvedValue(null)

    await expect(
      prodUsecase.execute(
        {
          amount: 1000,
          currency: 'USD',
          customerEmail: 'buyer@example.com',
          provider: PaymentProviderEnum.MOCK,
          reference: 'order_prod_mock'
        },
        TestUtils.getMockTracing()
      )
    ).rejects.toThrow(ApiBadRequestException)
  })

  test('should reject non-http redirect URLs for callbackUrl and cancelUrl', async () => {
    expect.assertions(1)
    try {
      await usecase.execute(
        {
          amount: 1000,
          currency: 'USD',
          customerEmail: 'buyer@example.com',
          callbackUrl: 'javascript:alert(1)'
        } as PaymentInitializeInput,
        TestUtils.getMockTracing()
      )
    } catch (error) {
      expect(error).toBeInstanceOf(ApiBadRequestException)
    }
  })
})
