import net from 'node:net'

import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common'

import { ILoggerAdapter } from '@/infra/logger'
import { ISecretsAdapter } from '@/infra/secrets'
import { ApiForbiddenException } from '@/utils/exception'

import { IWebhookDispatcherAdapter } from './adapter'

export function normalizeIp(rawIp: string): string {
  const trimmed = rawIp.trim()
  if (!trimmed) return ''

  // Strip IPv4-mapped IPv6 prefix (e.g. ::ffff:127.0.0.1 -> 127.0.0.1)
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    return trimmed.slice(7)
  }

  // Strip IPv4 port if present (e.g. 127.0.0.1:54321 -> 127.0.0.1)
  if (trimmed.includes('.') && trimmed.includes(':')) {
    const [ipv4Candidate] = trimmed.split(':')
    if (net.isIPv4(ipv4Candidate)) {
      return ipv4Candidate
    }
  }

  return trimmed
}

function ipv4ToInt(ip: string): number | null {
  if (!net.isIPv4(ip)) return null

  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((part) => Number.isNaN(part) || part < 0 || part > 255)) {
    return null
  }

  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
}

function isIpv4InCidr(ip: string, cidr: string): boolean {
  const [rangeIp, prefixStr] = cidr.split('/')
  const prefix = Number(prefixStr)

  if (!rangeIp || Number.isNaN(prefix) || prefix < 0 || prefix > 32) {
    return false
  }

  const ipInt = ipv4ToInt(ip)
  const rangeInt = ipv4ToInt(normalizeIp(rangeIp))
  if (ipInt === null || rangeInt === null) {
    return false
  }

  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0
  return (ipInt & mask) === (rangeInt & mask)
}

export function isIpAllowed(clientIp: string, allowlist: string[]): boolean {
  const normalizedClientIp = normalizeIp(clientIp)
  if (!normalizedClientIp || allowlist.length === 0) {
    return false
  }

  return allowlist.some((entry) => {
    const trimmed = entry.trim()
    if (!trimmed) return false
    if (trimmed === '*') return true

    if (trimmed.includes('/')) {
      return isIpv4InCidr(normalizedClientIp, trimmed)
    }

    return normalizeIp(trimmed).toLowerCase() === normalizedClientIp.toLowerCase()
  })
}

export function extractClientIp(
  request: {
    ip?: string
    headers?: Record<string, string | string[] | undefined>
    socket?: { remoteAddress?: string }
  },
  trustProxy: boolean
): string {
  if (trustProxy && request.headers) {
    const forwardedFor = request.headers['x-forwarded-for']
    const firstForwarded = Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor?.split(',')[0]?.trim()

    if (firstForwarded) {
      return normalizeIp(firstForwarded)
    }

    const realIp = request.headers['x-real-ip']
    const normalizedRealIp = Array.isArray(realIp) ? realIp[0] : realIp
    if (normalizedRealIp) {
      return normalizeIp(normalizedRealIp)
    }
  }

  return normalizeIp(request.ip || request.socket?.remoteAddress || '')
}

@Injectable()
export class WebhookIpWhitelistGuard implements CanActivate {
  constructor(
    private readonly secrets: ISecretsAdapter,
    private readonly webhookDispatcher: IWebhookDispatcherAdapter,
    private readonly logger: ILoggerAdapter
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.secrets.WEBHOOK.IP_WHITELIST_ENABLED) {
      return true
    }

    const request = context.switchToHttp().getRequest<{
      params?: { source?: string }
      ip?: string
      headers?: Record<string, string | string[] | undefined>
      socket?: { remoteAddress?: string }
    }>()

    const source = (request.params?.source || '').trim().toLowerCase()
    const clientIp = extractClientIp(request, this.secrets.WEBHOOK.TRUST_PROXY)
    const allowlist = this.webhookDispatcher.getAllowedIps(source)

    if (allowlist.length === 0) {
      this.logger.warn({
        message: 'Webhook request blocked: IP whitelist enabled with empty allowlist',
        obj: { source, clientIp }
      })
      throw new ApiForbiddenException('Webhook IP whitelist is enabled but no allowed IPs are configured')
    }

    if (!isIpAllowed(clientIp, allowlist)) {
      this.logger.warn({
        message: 'Webhook request blocked: IP address not whitelisted',
        obj: { source, clientIp }
      })
      throw new ApiForbiddenException('IP address is not whitelisted for webhook access')
    }

    return true
  }
}
