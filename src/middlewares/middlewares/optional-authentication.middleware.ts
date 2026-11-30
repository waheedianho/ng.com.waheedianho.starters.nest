import { Injectable, NestMiddleware } from '@nestjs/common'
import { NextFunction, Request, Response } from 'express'

import { ICacheAdapter } from '@/infra/cache'
import { ITokenAdapter } from '@/libs/token'
import { IDGeneratorUtils } from '@/utils/id-generator'
import { UserRequest } from '@/utils/request'

@Injectable()
export class OptionalAuthenticationMiddleware implements NestMiddleware {
  constructor(
    private readonly tokenService: ITokenAdapter,
    private readonly redisService: ICacheAdapter
  ) {}

  async use(
    request: Request & { user?: UserRequest; id?: unknown },
    _response: Response,
    next: NextFunction
  ): Promise<void> {
    if (!request.headers?.traceid) {
      Object.assign(request.headers, { traceid: request['id'] ?? IDGeneratorUtils.uuid() })
    }

    const tokenHeader = request.headers.authorization
    if (!tokenHeader) {
      return next()
    }

    const token = tokenHeader?.split(' ')[1] || ''
    if (!token) {
      return next()
    }

    try {
      const expiredToken = await this.redisService.get(token)
      if (expiredToken) {
        return next()
      }

      const userDecoded = await this.tokenService.verify<UserRequest>(token)
      request.user = userDecoded
    } catch {
      // If token is invalid or expired, continue without setting user for optional endpoints
    }

    next()
  }
}
