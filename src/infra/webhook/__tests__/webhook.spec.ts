import { ExecutionContext } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { ILoggerAdapter, LoggerModule } from '@/infra/logger'
import { ISecretsAdapter } from '@/infra/secrets'
import { IEventAdapter } from '@/libs/event'
import { EventNameEnum } from '@/libs/event/types'
import { ApiBadRequestException, ApiForbiddenException, ApiNotFoundException } from '@/utils/exception'
import { ApiRequest } from '@/utils/request'

import { IWebhookDispatcherAdapter, IWebhookHandler } from '../adapter'
import { WebhookController } from '../controller'
import { extractClientIp, isIpAllowed, normalizeIp, WebhookIpWhitelistGuard } from '../ip-whitelist'
import { WebhookService } from '../service'

describe('Standalone Webhook Infrastructure', () => {
  const createSecrets = (overrides?: Partial<ISecretsAdapter['WEBHOOK']>): ISecretsAdapter =>
    ({
      WEBHOOK: {
        IP_WHITELIST_ENABLED: true,
        TRUST_PROXY: false,
        ALLOWED_IPS: ['127.0.0.1', '::1'],
        SOURCE_ALLOWED_IPS: {
          paystack: ['52.31.139.75', '52.49.173.169'],
          github: ['140.82.112.0/20']
        },
        ...overrides
      }
    }) as unknown as ISecretsAdapter

  describe('IP utilities', () => {
    test('normalizes IPv4-mapped IPv6 and IPv4:port strings', () => {
      expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1')
      expect(normalizeIp('10.0.0.5:43210')).toBe('10.0.0.5')
      expect(normalizeIp('::1')).toBe('::1')
    })

    test('matches exact IPs and IPv4 CIDR ranges', () => {
      const allowlist = ['127.0.0.1', '52.31.139.75', '140.82.112.0/20']
      expect(isIpAllowed('::ffff:127.0.0.1', allowlist)).toBe(true)
      expect(isIpAllowed('52.31.139.75', allowlist)).toBe(true)
      expect(isIpAllowed('140.82.115.22', allowlist)).toBe(true)
      expect(isIpAllowed('140.82.128.1', allowlist)).toBe(false)
      expect(isIpAllowed('198.51.100.10', allowlist)).toBe(false)
    })

    test('extractClientIp respects trustProxy flag to prevent header spoofing', () => {
      const req = {
        ip: '198.51.100.99',
        headers: { 'x-forwarded-for': '127.0.0.1, 10.0.0.1' }
      }

      expect(extractClientIp(req, false)).toBe('198.51.100.99')
      expect(extractClientIp(req, true)).toBe('127.0.0.1')
    })
  })

  describe(WebhookService.name, () => {
    let service: WebhookService
    let event: jest.Mocked<IEventAdapter>

    beforeEach(async () => {
      event = { emit: jest.fn().mockReturnValue(true) }

      const app = await Test.createTestingModule({
        imports: [LoggerModule],
        providers: [
          { provide: ISecretsAdapter, useValue: createSecrets() },
          { provide: IEventAdapter, useValue: event },
          {
            provide: WebhookService,
            useFactory: (secrets: ISecretsAdapter, evt: IEventAdapter, logger: ILoggerAdapter) =>
              new WebhookService(secrets, evt, logger),
            inject: [ISecretsAdapter, IEventAdapter, ILoggerAdapter]
          }
        ]
      }).compile()

      service = app.get(WebhookService)
    })

    test('dispatches to registered handler for any source and emits WEBHOOK_RECEIVED event', async () => {
      const customHandler: IWebhookHandler = {
        source: 'github',
        handle: jest.fn().mockResolvedValue({ processed: true })
      }
      service.registerHandler('github', customHandler, { allowedIps: ['192.30.252.0/22'] })

      expect(service.hasHandler('GITHUB')).toBe(true)
      expect(service.getAllowedIps('github')).toEqual(
        expect.arrayContaining(['127.0.0.1', '140.82.112.0/20', '192.30.252.0/22'])
      )

      const result = await service.dispatch({
        source: 'GitHub',
        rawBody: '{"action":"opened"}',
        payload: { action: 'opened' },
        headers: {},
        clientIp: '140.82.115.10'
      })

      expect(customHandler.handle).toHaveBeenCalled()
      expect(event.emit).toHaveBeenCalledWith(
        EventNameEnum.WEBHOOK_RECEIVED,
        expect.objectContaining({ source: 'github', clientIp: '140.82.115.10' })
      )
      expect(result).toEqual({
        received: true,
        source: 'github',
        handledBy: 'Object',
        data: { processed: true }
      })
    })

    test('throws ApiNotFoundException for unregistered webhook source', async () => {
      await expect(
        service.dispatch({
          source: 'unknown',
          rawBody: '{}',
          payload: {},
          headers: {}
        })
      ).rejects.toThrow(ApiNotFoundException)
    })
  })

  describe(WebhookIpWhitelistGuard.name, () => {
    const mockContext = (params: { source: string; ip?: string; forwardedFor?: string }): ExecutionContext =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({
            params: { source: params.source },
            ip: params.ip,
            headers: params.forwardedFor ? { 'x-forwarded-for': params.forwardedFor } : {}
          })
        })
      }) as unknown as ExecutionContext

    const createGuard = async (secrets: ISecretsAdapter, allowedIps: string[]) => {
      const app = await Test.createTestingModule({
        imports: [LoggerModule],
        providers: [
          { provide: ISecretsAdapter, useValue: secrets },
          {
            provide: IWebhookDispatcherAdapter,
            useValue: { getAllowedIps: jest.fn().mockReturnValue(allowedIps) }
          },
          WebhookIpWhitelistGuard
        ]
      }).compile()

      return app.get(WebhookIpWhitelistGuard)
    }

    test('allows whitelisted IP and CIDR range', async () => {
      const guard = await createGuard(createSecrets(), ['52.31.139.75', '140.82.112.0/20'])

      expect(guard.canActivate(mockContext({ source: 'paystack', ip: '::ffff:52.31.139.75' }))).toBe(true)
      expect(guard.canActivate(mockContext({ source: 'github', ip: '140.82.115.5' }))).toBe(true)
    })

    test('blocks non-whitelisted IP and spoofed X-Forwarded-For when trustProxy is false', async () => {
      const guard = await createGuard(createSecrets({ TRUST_PROXY: false }), ['52.31.139.75'])

      expect(() =>
        guard.canActivate(mockContext({ source: 'paystack', ip: '203.0.113.50', forwardedFor: '52.31.139.75' }))
      ).toThrow(ApiForbiddenException)
    })

    test('fails closed when whitelist is enabled but allowlist is empty', async () => {
      const guard = await createGuard(createSecrets(), [])

      expect(() => guard.canActivate(mockContext({ source: 'stripe', ip: '127.0.0.1' }))).toThrow(ApiForbiddenException)
    })

    test('bypasses check when IP_WHITELIST_ENABLED is false', async () => {
      const guard = await createGuard(createSecrets({ IP_WHITELIST_ENABLED: false }), [])

      expect(guard.canActivate(mockContext({ source: 'stripe', ip: '203.0.113.50' }))).toBe(true)
    })
  })

  describe(WebhookController.name, () => {
    test('extracts source, rawBody, headers, and clientIp and dispatches', async () => {
      const dispatcher = {
        dispatch: jest.fn().mockResolvedValue({ received: true, source: 'stripe', data: { ok: true } })
      } as unknown as jest.Mocked<IWebhookDispatcherAdapter>

      const moduleRef = await Test.createTestingModule({
        imports: [LoggerModule],
        controllers: [WebhookController],
        providers: [
          { provide: IWebhookDispatcherAdapter, useValue: dispatcher },
          { provide: ISecretsAdapter, useValue: createSecrets() }
        ]
      }).compile()

      const controller = moduleRef.get(WebhookController)
      const rawBody = Buffer.from('{"id":"evt_1"}')
      const req = {
        params: { source: 'stripe' },
        headers: { 'stripe-signature': 't=1,v1=sig' },
        body: { id: 'evt_1' },
        rawBody,
        ip: '::ffff:127.0.0.1'
      } as unknown as ApiRequest

      const result = await controller.receive(req)

      expect(result).toEqual({ received: true, source: 'stripe', data: { ok: true } })
      expect(dispatcher.dispatch).toHaveBeenCalledWith({
        source: 'stripe',
        rawBody,
        payload: { id: 'evt_1' },
        headers: { 'stripe-signature': 't=1,v1=sig' },
        clientIp: '127.0.0.1'
      })
    })

    test('fails closed with ApiBadRequestException when rawBody is missing', async () => {
      const dispatcher = {
        dispatch: jest.fn()
      } as unknown as jest.Mocked<IWebhookDispatcherAdapter>

      const moduleRef = await Test.createTestingModule({
        imports: [LoggerModule],
        controllers: [WebhookController],
        providers: [
          { provide: IWebhookDispatcherAdapter, useValue: dispatcher },
          { provide: ISecretsAdapter, useValue: createSecrets() }
        ]
      }).compile()

      const controller = moduleRef.get(WebhookController)
      const req = {
        params: { source: 'stripe' },
        headers: {},
        body: { id: 'evt_1' }
      } as unknown as ApiRequest

      await expect(controller.receive(req)).rejects.toThrow(ApiBadRequestException)
      expect(dispatcher.dispatch).not.toHaveBeenCalled()
    })
  })
})
