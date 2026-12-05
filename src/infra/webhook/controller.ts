import { Controller, HttpCode, Post, Req, UseGuards, Version } from '@nestjs/common'
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'

import { ISecretsAdapter } from '@/infra/secrets'
import { ApiBadRequestException } from '@/utils/exception'
import { ApiErrors, apiResponseSchema } from '@/utils/openapi'
import { ApiRequest } from '@/utils/request'

import { IWebhookDispatcherAdapter } from './adapter'
import { extractClientIp, WebhookIpWhitelistGuard } from './ip-whitelist'
import { WebhookDispatchResult } from './types'

const webhookDispatchResponseSchema = apiResponseSchema(
  z.object({
    received: z.boolean(),
    source: z.string(),
    handledBy: z.string().optional(),
    data: z.unknown().optional()
  })
)

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhookController {
  constructor(
    private readonly webhookDispatcher: IWebhookDispatcherAdapter,
    private readonly secrets: ISecretsAdapter
  ) {}

  @ApiOperation({ summary: 'Receive and dispatch an incoming webhook from an allowed IP' })
  @ApiParam({ name: 'source', description: 'Webhook source identifier (e.g. stripe, paystack, mock)' })
  @ApiResponse({ status: 200, schema: webhookDispatchResponseSchema })
  @ApiErrors(400, 401, 403, 404)
  @UseGuards(WebhookIpWhitelistGuard)
  @Post(':source')
  @Version('1')
  @HttpCode(200)
  async receive(@Req() req: ApiRequest): Promise<WebhookDispatchResult> {
    if (req.rawBody === undefined) {
      throw new ApiBadRequestException('Missing raw webhook body')
    }

    const source = String(req.params.source)
    const headers = req.headers as unknown as Record<string, string | string[] | undefined>
    const payload = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>
    const rawBody = req.rawBody
    const clientIp = extractClientIp(
      req as unknown as {
        ip?: string
        headers?: Record<string, string | string[] | undefined>
        socket?: { remoteAddress?: string }
      },
      this.secrets.WEBHOOK.TRUST_PROXY
    )

    return await this.webhookDispatcher.dispatch({
      source,
      rawBody,
      payload,
      headers,
      clientIp
    })
  }
}
