import { Test } from '@nestjs/testing'

import { PaymentEntity } from '@/core/payment/entity/payment'
import { PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'
import { ApiRequest } from '@/utils/request'
import { TestUtils } from '@/utils/test/util'

import {
  IPaymentGetByIdAdapter,
  IPaymentInitializeAdapter,
  IPaymentListAdapter,
  IPaymentVerifyAdapter
} from '../adapter'
import { PaymentController } from '../controller'

describe(PaymentController.name, () => {
  let controller: PaymentController
  let initializeUsecase: jest.Mocked<IPaymentInitializeAdapter>
  let verifyUsecase: jest.Mocked<IPaymentVerifyAdapter>
  let getByIdUsecase: jest.Mocked<IPaymentGetByIdAdapter>
  let listUsecase: jest.Mocked<IPaymentListAdapter>

  const trace = TestUtils.getMockTracing()

  beforeEach(async () => {
    initializeUsecase = { execute: jest.fn() }
    verifyUsecase = { execute: jest.fn() }
    getByIdUsecase = { execute: jest.fn() }
    listUsecase = { execute: jest.fn() }

    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentController],
      providers: [
        { provide: IPaymentInitializeAdapter, useValue: initializeUsecase },
        { provide: IPaymentVerifyAdapter, useValue: verifyUsecase },
        { provide: IPaymentGetByIdAdapter, useValue: getByIdUsecase },
        { provide: IPaymentListAdapter, useValue: listUsecase }
      ]
    }).compile()

    controller = moduleRef.get(PaymentController)
  })

  test('initialize: delegates to initializeUsecase with body and trace context', async () => {
    const output = {
      id: TestUtils.getMockUUID(),
      reference: 'pay_123',
      provider: PaymentProviderEnum.MOCK,
      providerReference: 'mock_pay_123',
      status: PaymentStatusEnum.PENDING,
      amount: 5000,
      currency: 'USD'
    }
    initializeUsecase.execute.mockResolvedValue(output)

    const body = { amount: 5000, currency: 'USD', customerEmail: 'user@example.com' }
    const req = { body, user: trace.user, tracing: trace.tracing } as ApiRequest
    const result = await controller.initialize(req)

    expect(result).toEqual(output)
    expect(initializeUsecase.execute).toHaveBeenCalledWith(body, { user: trace.user, tracing: trace.tracing })
  })

  test('verify: delegates to verifyUsecase with reference param and omits providerResponse', async () => {
    const output = {
      id: TestUtils.getMockUUID(),
      reference: 'pay_123',
      status: PaymentStatusEnum.SUCCEEDED,
      providerResponse: { secretGatewayField: 'internal' }
    } as unknown as PaymentEntity
    verifyUsecase.execute.mockResolvedValue(output)

    const req = { params: { reference: 'pay_123' }, user: trace.user, tracing: trace.tracing } as unknown as ApiRequest
    const result = await controller.verify(req)

    expect(result.providerResponse).toBeUndefined()
    expect(result.reference).toBe('pay_123')
    expect(verifyUsecase.execute).toHaveBeenCalledWith(
      { reference: 'pay_123' },
      { user: trace.user, tracing: trace.tracing }
    )
  })

  test('getById & list: forward trace context and strip providerResponse from responses', async () => {
    const paymentId = TestUtils.getMockUUID()
    getByIdUsecase.execute.mockResolvedValue({
      id: paymentId,
      reference: 'pay_1',
      status: PaymentStatusEnum.PENDING,
      providerResponse: { raw: true }
    } as unknown as PaymentEntity)
    listUsecase.execute.mockResolvedValue({
      docs: [
        {
          id: paymentId,
          reference: 'pay_1',
          status: PaymentStatusEnum.PENDING,
          providerResponse: { raw: true }
        } as unknown as PaymentEntity
      ],
      total: 1,
      page: 1,
      limit: 10
    })

    const getByIdResult = await controller.getById({
      params: { id: paymentId },
      user: trace.user,
      tracing: trace.tracing
    } as unknown as ApiRequest)
    expect(getByIdResult.providerResponse).toBeUndefined()
    expect(getByIdUsecase.execute).toHaveBeenCalledWith({ id: paymentId }, { user: trace.user, tracing: trace.tracing })

    const listResult = await controller.list({
      query: { page: '1', limit: '10' },
      user: trace.user,
      tracing: trace.tracing
    } as unknown as ApiRequest)
    expect(listResult.docs[0].providerResponse).toBeUndefined()
    expect(listUsecase.execute).toHaveBeenCalledWith(expect.objectContaining({ page: 1, limit: 10 }), {
      user: trace.user,
      tracing: trace.tracing
    })
  })
})
