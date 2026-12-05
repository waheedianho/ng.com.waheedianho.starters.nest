import { PaymentProviderEnum, PaymentStatusEnum } from '@/infra/payment'

import { IPaymentWebhookAdapter } from '../adapter'
import { PaymentWebhookHandler } from '../webhook-handler'

describe(PaymentWebhookHandler.name, () => {
  let webhookUsecase: jest.Mocked<IPaymentWebhookAdapter>

  beforeEach(() => {
    webhookUsecase = { execute: jest.fn() }
  })

  test('extracts stripe-signature header and delegates to webhookUsecase', async () => {
    const handler = new PaymentWebhookHandler(PaymentProviderEnum.STRIPE, webhookUsecase)
    const output = {
      received: true,
      reference: 'pay_1',
      provider: PaymentProviderEnum.STRIPE,
      status: PaymentStatusEnum.SUCCEEDED
    }
    webhookUsecase.execute.mockResolvedValue(output)

    const rawBody = Buffer.from('{"id":"evt_1"}')
    const result = await handler.handle({
      source: 'stripe',
      rawBody,
      payload: { id: 'evt_1' },
      headers: { 'stripe-signature': 't=123,v1=abc' }
    })

    expect(result).toEqual(output)
    expect(webhookUsecase.execute).toHaveBeenCalledWith({
      provider: PaymentProviderEnum.STRIPE,
      rawBody,
      signature: 't=123,v1=abc',
      payload: { id: 'evt_1' }
    })
  })

  test('extracts x-paystack-signature header for paystack', async () => {
    const handler = new PaymentWebhookHandler(PaymentProviderEnum.PAYSTACK, webhookUsecase)
    webhookUsecase.execute.mockResolvedValue({
      received: true,
      reference: 'pay_2',
      provider: PaymentProviderEnum.PAYSTACK,
      status: PaymentStatusEnum.SUCCEEDED
    })

    await handler.handle({
      source: 'paystack',
      rawBody: '{}',
      payload: {},
      headers: { 'x-paystack-signature': 'ps_sig_123' }
    })

    expect(webhookUsecase.execute).toHaveBeenCalledWith({
      provider: PaymentProviderEnum.PAYSTACK,
      rawBody: '{}',
      signature: 'ps_sig_123',
      payload: {}
    })
  })
})
