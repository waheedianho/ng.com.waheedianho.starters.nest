import { Controller, Get, HttpCode, INestApplication, Res, StreamableFile } from '@nestjs/common'
import { APP_INTERCEPTOR, Reflector } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import type { Response } from 'express'
import request from 'supertest'
import { z } from 'zod'

import { ILoggerAdapter } from '@/infra/logger'
import { ResponseInterceptor } from '@/middlewares/interceptors'
import { ResponseMessage, SkipResponseInterceptor } from '@/utils/decorators'
import { apiResponseSchema } from '@/utils/openapi'

import { AlertController } from '../controller'

@Controller('test-response')
class TestResponseController {
  @Get('custom-message')
  @ResponseMessage('Fetched successfully')
  customMessage() {
    return { items: [1, 2] }
  }

  @Get('void')
  @HttpCode(200)
  voidResponse(): void {
    return
  }

  @Get('skip')
  @SkipResponseInterceptor()
  skipResponse() {
    return { raw: true }
  }

  @Get('redirect')
  redirect(@Res() res: Response): void {
    res.redirect('/target')
  }

  @Get('stream')
  stream(): StreamableFile {
    return new StreamableFile(Buffer.from('hello'))
  }
}

describe('ResponseInterceptor', () => {
  let app: INestApplication

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AlertController, TestResponseController],
      providers: [
        {
          provide: ILoggerAdapter,
          useValue: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), log: jest.fn() }
        },
        {
          provide: APP_INTERCEPTOR,
          useFactory(reflector: Reflector) {
            return new ResponseInterceptor(reflector)
          },
          inject: [Reflector]
        }
      ]
    }).compile()

    app = moduleRef.createNestApplication()
    await app.init()
  })

  afterAll(async () => {
    await app.close()
  })

  it('wraps responses in { status, message, data, meta }', async () => {
    const res = await request(app.getHttpServer())
      .post('/alert')
      .set('traceid', 'trace-123')
      .send({ event: 'cpu-high' })
      .expect(201)

    expect(res.body).toEqual({
      status: 201,
      message: 'Created',
      data: { status: 'ok' },
      meta: {
        traceid: 'trace-123',
        timestamp: expect.any(String),
        path: '/alert'
      }
    })
  })

  it('uses @ResponseMessage when provided', async () => {
    const res = await request(app.getHttpServer()).get('/test-response/custom-message').expect(200)

    expect(res.body.status).toBe(200)
    expect(res.body.message).toBe('Fetched successfully')
    expect(res.body.data).toEqual({ items: [1, 2] })
    expect(res.body.meta.path).toBe('/test-response/custom-message')
  })

  it('normalizes void/undefined responses to data: null', async () => {
    const res = await request(app.getHttpServer()).get('/test-response/void').expect(200)

    expect(res.body).toEqual({
      status: 200,
      message: 'OK',
      data: null,
      meta: {
        timestamp: expect.any(String),
        path: '/test-response/void'
      }
    })
  })

  it('skips wrapping when @SkipResponseInterceptor() is applied', async () => {
    const res = await request(app.getHttpServer()).get('/test-response/skip').expect(200)

    expect(res.body).toEqual({ raw: true })
  })

  it('does not interfere with @Res() redirects', async () => {
    const res = await request(app.getHttpServer()).get('/test-response/redirect').expect(302)

    expect(res.headers.location).toBe('/target')
  })

  it('does not wrap StreamableFile responses', async () => {
    const res = await request(app.getHttpServer()).get('/test-response/stream').expect(200)

    expect(Buffer.from(res.body).toString()).toBe('hello')
  })

  it('generates OpenAPI schema matching the wrapped response shape', () => {
    const schema = apiResponseSchema(z.object({ id: z.string() }))

    expect(schema).toMatchObject({
      type: 'object',
      required: ['status', 'message', 'data', 'meta'],
      properties: {
        status: { type: 'integer' },
        message: { type: 'string' },
        data: {
          type: 'object',
          properties: { id: { type: 'string' } },
          required: ['id']
        },
        meta: {
          type: 'object',
          required: ['timestamp', 'path'],
          properties: {
            traceid: { type: 'string' },
            timestamp: { type: 'string' },
            path: { type: 'string' }
          }
        }
      }
    })
  })
})
