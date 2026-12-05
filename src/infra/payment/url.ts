import { EnvEnum } from '@/infra/secrets/types'
import { ApiInternalServerException } from '@/utils/exception'

export type PaymentEnvContext = {
  ENV?: string
  IS_LOCAL?: boolean
  IS_PRODUCTION?: boolean
}

/** Requires https:// for payment gateway URLs outside local and test environments. */
export function isSecureProviderBaseUrl(rawUrl: string, env: PaymentEnvContext): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }

  if (env.IS_LOCAL || env.ENV === EnvEnum.TEST) {
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  }

  return parsed.protocol === 'https:'
}

export function resolveProviderBaseUrl(rawUrl: string, env: PaymentEnvContext): string {
  if (!isSecureProviderBaseUrl(rawUrl, env)) {
    throw new ApiInternalServerException(
      'Payment provider base URL must use https:// outside local and test environments'
    )
  }

  return rawUrl.replace(/\/+$/, '')
}
