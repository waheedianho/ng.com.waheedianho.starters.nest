import { STATUS_CODES } from 'node:http'

import { CallHandler, ExecutionContext, HttpStatus, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request, Response } from 'express'
import { Observable } from 'rxjs'
import { map } from 'rxjs/operators'

import { DateUtils } from '@/utils/date'
import { RESPONSE_MESSAGE, SKIP_RESPONSE_INTERCEPTOR } from '@/utils/decorators'

const HTTP_STATUS_MESSAGES = new Map<number, string>(
  Object.entries(STATUS_CODES).map(([code, text]) => [Number(code), text ?? ''])
)

export type ApiResponseMeta = {
  traceid?: string
  timestamp: string
  path: string
}

export type ApiResponseType<T = unknown> = {
  status: number
  message: string
  data: T
  meta: ApiResponseMeta
}

@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, ApiResponseType<T | null> | T> {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler<T>): Observable<ApiResponseType<T | null> | T> {
    if (context.getType() !== 'http') {
      return next.handle()
    }

    const skip = this.reflector.getAllAndOverride<boolean>(SKIP_RESPONSE_INTERCEPTOR, [
      context.getHandler(),
      context.getClass()
    ])

    if (skip) {
      return next.handle()
    }

    const httpContext = context.switchToHttp()
    const request = httpContext.getRequest<Request & { id?: string }>()
    const response = httpContext.getResponse<Response>()

    const customMessage = this.reflector.getAllAndOverride<string>(RESPONSE_MESSAGE, [
      context.getHandler(),
      context.getClass()
    ])

    return next.handle().pipe(
      map((data) => {
        if (response.headersSent || data instanceof StreamableFile) {
          return data
        }

        const status = response.statusCode || HttpStatus.OK
        const message = customMessage ?? HTTP_STATUS_MESSAGES.get(status) ?? ''
        const traceid = request.id ?? (request.headers?.traceid as string | undefined)

        return {
          status,
          message,
          data: data === undefined ? null : data,
          meta: {
            traceid,
            timestamp: DateUtils.getDateStringWithFormat(),
            path: request.url
          }
        }
      })
    )
  }
}
