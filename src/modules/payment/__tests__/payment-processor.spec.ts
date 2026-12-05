import crypto from 'crypto'

import { IHttpAdapter } from '@/infra/http'
import {
  isSecureProviderBaseUrl,
  MockPaymentProvider,
  PaymentProcessorService,
  PaymentProviderEnum,
  PaymentStatusEnum,
  PaystackPaymentProvider,
  resolveProviderBaseUrl,
  StripePaymentProvider
} from '@/infra/payment'
import { ISecretsAdapter } from '@/infra/secrets'
import { EnvEnum } from '@/infra/secrets/types'
import { ApiBadRequestException, ApiInternalServerException, ApiUnauthorizedException } from '@/utils/exception'

describe('PaymentProcessor & Providers', () => {
  const mockSecrets = {
    HOST: 'http://localhost:5000',
    ENV: EnvEnum.TEST,
    IS_LOCAL: false,
    PAYMENT: {
      PROVIDER: PaymentProviderEnum.MOCK,
      DEFAULT_CURRENCY: 'USD',
      STRIPE: {
        SECRET_KEY: 'sk_test_123',
        WEBHOOK_SECRET: 'whsec_test_123',
        BASE_URL: 'https://api.stripe.com'
      },
      PAYSTACK: {
        SECRET_KEY: 'sk_test_paystack_123',
        BASE_URL: 'https://api.paystack.co'
      }
    }
  } as unknown as ISecretsAdapter

  let http: jest.Mocked<IHttpAdapter>
  let stripeProvider: StripePaymentProvider
  let paystackProvider: PaystackPaymentProvider
  let mockProvider: MockPaymentProvider
  let processor: PaymentProcessorService

  beforeEach(() => {
    http = {
      get: jest.fn(),
      post: jest.fn()
    } as unknown as jest.Mocked<IHttpAdapter>

    stripeProvider = new StripePaymentProvider(http, mockSecrets)
    paystackProvider = new PaystackPaymentProvider(http, mockSecrets)
    mockProvider = new MockPaymentProvider(mockSecrets)
    processor = new PaymentProcessorService(mockSecrets, [stripeProvider, paystackProvider, mockProvider])
  })

  test('PaymentProcessorService resolves default provider and supports per-call override', () => {
    expect(processor.getDefaultProvider()).toBe(PaymentProviderEnum.MOCK)
    expect(processor.getProvider()).toBe(mockProvider)
    expect(processor.getProvider(PaymentProviderEnum.STRIPE)).toBe(stripeProvider)
    expect(processor.getProvider(PaymentProviderEnum.PAYSTACK)).toBe(paystackProvider)
    expect(() => processor.getProvider('unknown' as PaymentProviderEnum)).toThrow(ApiBadRequestException)
  })

  test('StripePaymentProvider initializes checkout session and verifies paid status', async () => {
    http.post.mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/c/pay/cs_test_123',
      status: 'open',
      payment_status: 'unpaid'
    })

    const init = await processor.initialize(
      {
        reference: 'ref_stripe_1',
        amount: 2500,
        currency: 'USD',
        customerEmail: 'user@example.com',
        description: 'Order #1',
        metadata: { orderId: 'ord_99' }
      },
      PaymentProviderEnum.STRIPE
    )

    expect(http.post).toHaveBeenCalledWith(
      'https://api.stripe.com/v1/checkout/sessions',
      expect.stringContaining('client_reference_id=ref_stripe_1'),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer sk_test_123',
          'Idempotency-Key': 'ref_stripe_1'
        })
      })
    )
    const sentBody = new URLSearchParams(http.post.mock.calls[0][1] as string)
    expect(sentBody.get('metadata[reference]')).toBe('ref_stripe_1')
    expect(sentBody.get('payment_intent_data[metadata][reference]')).toBe('ref_stripe_1')
    expect(sentBody.get('payment_intent_data[metadata][orderId]')).toBe('ord_99')
    expect(init).toEqual(
      expect.objectContaining({
        provider: PaymentProviderEnum.STRIPE,
        providerReference: 'cs_test_123',
        checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_123',
        status: PaymentStatusEnum.PENDING
      })
    )

    http.get.mockResolvedValue({
      id: 'cs_test_123',
      status: 'complete',
      payment_status: 'paid',
      amount_total: 2500,
      currency: 'usd',
      client_reference_id: 'ref_stripe_1',
      created: 1700000000
    })

    const verified = await processor.verify({ providerReference: 'cs_test_123' }, PaymentProviderEnum.STRIPE)
    expect(verified.status).toBe(PaymentStatusEnum.SUCCEEDED)
    expect(verified.currency).toBe('USD')
    expect(verified.reference).toBe('ref_stripe_1')
  })

  test('StripePaymentProvider verifies valid webhook signature and rejects invalid signature', () => {
    const payload = {
      id: 'evt_1',
      type: 'checkout.session.completed',
      created: 1700000000,
      data: {
        object: {
          id: 'cs_test_123',
          status: 'complete',
          payment_status: 'paid',
          client_reference_id: 'ref_stripe_1',
          amount_total: 2500,
          currency: 'usd'
        }
      }
    }
    const rawBody = JSON.stringify(payload)
    const timestamp = Math.floor(Date.now() / 1000)
    const sig = crypto.createHmac('sha256', 'whsec_test_123').update(`${timestamp}.${rawBody}`, 'utf8').digest('hex')

    const parsed = processor.parseWebhook(PaymentProviderEnum.STRIPE, {
      rawBody,
      signature: `t=${timestamp},v1=${sig}`,
      payload
    })

    expect(parsed.status).toBe(PaymentStatusEnum.SUCCEEDED)
    expect(parsed.providerReference).toBe('cs_test_123')
    expect(parsed.reference).toBe('ref_stripe_1')

    const piPayload = {
      id: 'evt_2',
      type: 'payment_intent.succeeded',
      created: 1700000000,
      data: {
        object: {
          id: 'pi_test_999',
          amount: 2500,
          currency: 'usd',
          metadata: { reference: 'ref_stripe_1' }
        }
      }
    }
    const piRawBody = JSON.stringify(piPayload)
    const piSig = crypto
      .createHmac('sha256', 'whsec_test_123')
      .update(`${timestamp}.${piRawBody}`, 'utf8')
      .digest('hex')
    const piParsed = processor.parseWebhook(PaymentProviderEnum.STRIPE, {
      rawBody: piRawBody,
      signature: `t=${timestamp},v1=${piSig}`,
      payload: piPayload
    })
    expect(piParsed.status).toBe(PaymentStatusEnum.SUCCEEDED)
    expect(piParsed.providerReference).toBe('pi_test_999')
    expect(piParsed.reference).toBe('ref_stripe_1')
    expect(piParsed.ignored).toBeUndefined()

    const chargePayload = {
      id: 'evt_3',
      type: 'charge.succeeded',
      created: 1700000000,
      data: {
        object: {
          id: 'ch_test_111',
          amount: 2500,
          currency: 'usd'
        }
      }
    }
    const chargeRawBody = JSON.stringify(chargePayload)
    const chargeSig = crypto
      .createHmac('sha256', 'whsec_test_123')
      .update(`${timestamp}.${chargeRawBody}`, 'utf8')
      .digest('hex')
    const chargeParsed = processor.parseWebhook(PaymentProviderEnum.STRIPE, {
      rawBody: chargeRawBody,
      signature: `t=${timestamp},v1=${chargeSig}`,
      payload: chargePayload
    })
    expect(chargeParsed.ignored).toBe(true)
    expect(chargeParsed.eventType).toBe('charge.succeeded')

    expect(() =>
      processor.parseWebhook(PaymentProviderEnum.STRIPE, {
        rawBody,
        signature: `t=${timestamp},v1=deadbeef`,
        payload
      })
    ).toThrow(ApiUnauthorizedException)
  })

  test('PaystackPaymentProvider initializes, verifies, and validates webhook HMAC-SHA512', async () => {
    http.post.mockResolvedValue({
      status: true,
      message: 'Authorization URL created',
      data: {
        authorization_url: 'https://checkout.paystack.com/abc',
        access_code: 'abc',
        reference: 'ref_ps_1'
      }
    })

    const init = await processor.initialize(
      {
        reference: 'ref_ps_1',
        amount: 50000,
        currency: 'NGN',
        customerEmail: 'user@example.com'
      },
      PaymentProviderEnum.PAYSTACK
    )

    expect(init.providerReference).toBe('ref_ps_1')
    expect(init.checkoutUrl).toBe('https://checkout.paystack.com/abc')

    http.get.mockResolvedValue({
      status: true,
      message: 'Verification successful',
      data: {
        reference: 'ref_ps_1',
        status: 'success',
        amount: 50000,
        currency: 'NGN',
        paid_at: '2026-11-30T08:00:00.000Z'
      }
    })

    const verified = await processor.verify({ providerReference: 'ref_ps_1' }, PaymentProviderEnum.PAYSTACK)
    expect(verified.status).toBe(PaymentStatusEnum.SUCCEEDED)

    const webhookPayload = {
      event: 'charge.success',
      data: {
        reference: 'ref_ps_1',
        status: 'success',
        amount: 50000,
        currency: 'NGN'
      }
    }
    const rawBody = JSON.stringify(webhookPayload)
    const signature = crypto.createHmac('sha512', 'sk_test_paystack_123').update(rawBody).digest('hex')

    const parsed = processor.parseWebhook(PaymentProviderEnum.PAYSTACK, {
      rawBody,
      signature,
      payload: webhookPayload
    })
    expect(parsed.status).toBe(PaymentStatusEnum.SUCCEEDED)
    expect(parsed.reference).toBe('ref_ps_1')

    expect(() =>
      processor.parseWebhook(PaymentProviderEnum.PAYSTACK, {
        rawBody,
        signature: 'invalid_sig',
        payload: webhookPayload
      })
    ).toThrow(ApiUnauthorizedException)

    const nonActionablePayload = {
      event: 'refund.processed',
      data: {
        reference: 'ref_ps_1',
        status: 'processed',
        amount: 50000,
        currency: 'NGN'
      }
    }
    const nonActionableRawBody = JSON.stringify(nonActionablePayload)
    const nonActionableSig = crypto
      .createHmac('sha512', 'sk_test_paystack_123')
      .update(nonActionableRawBody)
      .digest('hex')
    const ignoredEvent = processor.parseWebhook(PaymentProviderEnum.PAYSTACK, {
      rawBody: nonActionableRawBody,
      signature: nonActionableSig,
      payload: nonActionablePayload
    })
    expect(ignoredEvent.ignored).toBe(true)
    expect(ignoredEvent.eventType).toBe('refund.processed')
  })

  test('PaymentProcessorService rejects mock provider outside local and test environments', async () => {
    const prodSecrets = {
      ...mockSecrets,
      ENV: EnvEnum.PRD,
      IS_LOCAL: false
    } as unknown as ISecretsAdapter
    const prodProcessor = new PaymentProcessorService(prodSecrets, [stripeProvider, paystackProvider, mockProvider])

    await expect(
      prodProcessor.initialize(
        {
          reference: 'ref_prod_mock',
          amount: 1000,
          currency: 'USD',
          customerEmail: 'user@example.com'
        },
        PaymentProviderEnum.MOCK
      )
    ).rejects.toThrow(ApiBadRequestException)
    expect(() =>
      prodProcessor.parseWebhook(PaymentProviderEnum.MOCK, {
        rawBody: '{}',
        payload: { reference: 'ref_prod_mock' }
      })
    ).toThrow(ApiBadRequestException)
  })

  test('MockPaymentProvider works offline for initialize, verify, and webhook', async () => {
    const init = await processor.initialize({
      reference: 'ref_mock_1',
      amount: 1000,
      currency: 'USD',
      customerEmail: 'mock@example.com'
    })

    expect(init.provider).toBe(PaymentProviderEnum.MOCK)
    expect(init.providerReference).toBe('mock_ref_mock_1')

    const ok = await processor.verify({ providerReference: 'mock_ref_mock_1', reference: 'ref_mock_1' })
    expect(ok.status).toBe(PaymentStatusEnum.SUCCEEDED)

    const failed = await processor.verify({ providerReference: 'mock_fail_1' })
    expect(failed.status).toBe(PaymentStatusEnum.FAILED)
  })

  test('enforces https:// for provider base URLs outside local and test environments', () => {
    expect(isSecureProviderBaseUrl('http://localhost:12111', { ENV: EnvEnum.LOCAL, IS_LOCAL: true })).toBe(true)
    expect(isSecureProviderBaseUrl('http://localhost:12111', { ENV: EnvEnum.TEST, IS_LOCAL: false })).toBe(true)
    expect(isSecureProviderBaseUrl('http://api.stripe.com', { ENV: EnvEnum.PRD, IS_LOCAL: false })).toBe(false)
    expect(isSecureProviderBaseUrl('https://api.stripe.com/', { ENV: EnvEnum.PRD, IS_LOCAL: false })).toBe(true)

    expect(() =>
      resolveProviderBaseUrl('http://api.stripe.com', { ENV: EnvEnum.PRD, IS_LOCAL: false, IS_PRODUCTION: true })
    ).toThrow(ApiInternalServerException)
    expect(
      resolveProviderBaseUrl('https://api.stripe.com/', { ENV: EnvEnum.PRD, IS_LOCAL: false, IS_PRODUCTION: true })
    ).toBe('https://api.stripe.com')
  })
})
