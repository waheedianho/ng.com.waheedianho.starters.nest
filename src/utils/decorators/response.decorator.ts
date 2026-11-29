import { CustomDecorator, SetMetadata } from '@nestjs/common'

export const RESPONSE_MESSAGE = 'response-message'
export const SKIP_RESPONSE_INTERCEPTOR = 'skip-response-interceptor'

export const ResponseMessage = (message: string): CustomDecorator<string> => {
  return SetMetadata(RESPONSE_MESSAGE, message)
}

export const SkipResponseInterceptor = (): CustomDecorator<string> => {
  return SetMetadata(SKIP_RESPONSE_INTERCEPTOR, true)
}
