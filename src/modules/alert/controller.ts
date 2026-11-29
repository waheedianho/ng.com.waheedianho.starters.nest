import { Body, Controller, Post } from '@nestjs/common'
import { ApiBody, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import { z } from 'zod'

import { ILoggerAdapter } from '@/infra/logger'
import { apiResponseSchema } from '@/utils/openapi'

@ApiTags('Alerts')
@Controller('alert')
export class AlertController {
  constructor(private readonly logger: ILoggerAdapter) {}

  @ApiOperation({ summary: 'Receive an alert webhook' })
  @ApiBody({ schema: { type: 'object', additionalProperties: true } })
  @ApiCreatedResponse({
    schema: apiResponseSchema(z.object({ status: z.string() }))
  })
  @Post()
  handleAlert(@Body() body: unknown) {
    this.logger.warn({ message: '🔔 Alerta received:\n' + JSON.stringify(body, null, 2) })
    return { status: 'ok' }
  }
}
