import { Controller, HttpCode, Post, Put, Req, Version } from '@nestjs/common'
import { ApiBody, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger'

import {
  ResetPasswordConfirmInput,
  ResetPasswordConfirmOutput,
  ResetPasswordConfirmSchema
} from '@/core/reset-password/use-cases/reset-password-confirm'
import {
  ResetPasswordSendEmailInput,
  ResetPasswordSendEmailOutput,
  ResetPasswordSendEmailSchema
} from '@/core/reset-password/use-cases/reset-password-send-email'
import { ApiErrors, apiResponseSchema, openApiSchema } from '@/utils/openapi'
import { ApiRequest } from '@/utils/request'

import { IConfirmResetPasswordAdapter, ISendEmailResetPasswordAdapter } from './adapter'

@ApiTags('Password reset')
@Controller('/reset-password')
export class ResetPasswordController {
  constructor(
    private readonly sendEmailUsecase: ISendEmailResetPasswordAdapter,
    private readonly confirmResetPasswordUsecase: IConfirmResetPasswordAdapter
  ) {}

  @ApiOperation({ summary: 'Request a password reset OTP' })
  @ApiBody({ schema: openApiSchema(ResetPasswordSendEmailSchema) })
  @ApiOkResponse({ description: 'Password reset OTP sent', schema: apiResponseSchema() })
  @ApiErrors(400, 404)
  @Post('send-email')
  @Version('1')
  @HttpCode(200)
  async sendEmail(@Req() { body }: ApiRequest): Promise<ResetPasswordSendEmailOutput> {
    return await this.sendEmailUsecase.execute(body as ResetPasswordSendEmailInput)
  }

  @ApiOperation({ summary: 'Reset a password using OTP' })
  @ApiBody({ schema: openApiSchema(ResetPasswordConfirmSchema) })
  @ApiOkResponse({ description: 'Password reset', schema: apiResponseSchema() })
  @ApiErrors(400, 404)
  @Put()
  @Version('1')
  @HttpCode(200)
  async confirmResetPassword(@Req() { body }: ApiRequest): Promise<ResetPasswordConfirmOutput> {
    return await this.confirmResetPasswordUsecase.execute(body as ResetPasswordConfirmInput)
  }
}
