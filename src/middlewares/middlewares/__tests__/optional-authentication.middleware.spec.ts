import { Test } from '@nestjs/testing'
import { NextFunction, Request, Response } from 'express'

import { ICacheAdapter } from '@/infra/cache'
import { ITokenAdapter } from '@/libs/token'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { UserRequest } from '@/utils/request'

import { OptionalAuthenticationMiddleware } from '../optional-authentication.middleware'

describe(OptionalAuthenticationMiddleware.name, () => {
  let middleware: OptionalAuthenticationMiddleware
  let tokenService: ITokenAdapter
  let redisService: ICacheAdapter

  beforeEach(async () => {
    const app = await Test.createTestingModule({
      providers: [
        OptionalAuthenticationMiddleware,
        {
          provide: ITokenAdapter,
          useValue: { verify: jest.fn() }
        },
        {
          provide: ICacheAdapter,
          useValue: { get: jest.fn() }
        }
      ]
    }).compile()

    middleware = app.get(OptionalAuthenticationMiddleware)
    tokenService = app.get(ITokenAdapter)
    redisService = app.get(ICacheAdapter)
  })

  test('when no authorization header is provided, should proceed without setting user', async () => {
    const req = { headers: {} } as unknown as Request & { user?: UserRequest }
    const res = {} as Response
    const next = jest.fn() as NextFunction

    await middleware.use(req, res, next)

    expect(next).toHaveBeenCalled()
    expect(req.user).toBeUndefined()
  })

  test('when valid authorization header is provided, should decode and set request.user', async () => {
    const userId = IDGeneratorUtils.uuid()
    const decodedUser = { id: userId, email: 'admin@admin.com', name: 'Admin User' }

    jest.spyOn(redisService, 'get').mockResolvedValue(null)
    jest.spyOn(tokenService, 'verify').mockResolvedValue(decodedUser)

    const req = {
      headers: { authorization: 'Bearer valid_token' }
    } as unknown as Request & { user?: UserRequest }
    const res = {} as Response
    const next = jest.fn() as NextFunction

    await middleware.use(req, res, next)

    expect(next).toHaveBeenCalled()
    expect(req.user).toEqual(decodedUser)
  })

  test('when token is expired/blacklisted in redis, should proceed without setting user', async () => {
    jest.spyOn(redisService, 'get').mockResolvedValue('revoked')

    const req = {
      headers: { authorization: 'Bearer revoked_token' }
    } as unknown as Request & { user?: UserRequest }
    const res = {} as Response
    const next = jest.fn() as NextFunction

    await middleware.use(req, res, next)

    expect(next).toHaveBeenCalled()
    expect(req.user).toBeUndefined()
  })

  test('when token verification throws, should catch error and proceed without setting user', async () => {
    jest.spyOn(redisService, 'get').mockResolvedValue(null)
    jest.spyOn(tokenService, 'verify').mockRejectedValue(new Error('Invalid token'))

    const req = {
      headers: { authorization: 'Bearer invalid_token' }
    } as unknown as Request & { user?: UserRequest }
    const res = {} as Response
    const next = jest.fn() as NextFunction

    await middleware.use(req, res, next)

    expect(next).toHaveBeenCalled()
    expect(req.user).toBeUndefined()
  })
})
