import crypto from 'crypto'

export class CryptoUtils {
  static createHash(input: string): string {
    return crypto.createHash('sha256').update(input).digest('hex')
  }

  static generateRandomBase64(): string {
    return crypto.randomBytes(16).toString('base64')
  }

  static generateRandomToken(bytes = 32): string {
    return crypto.randomBytes(bytes).toString('hex')
  }

  static timingSafeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a)
    const bufB = Buffer.from(b)

    if (bufA.length !== bufB.length) {
      return false
    }

    return crypto.timingSafeEqual(bufA, bufB)
  }

  static generateOTP(length = 6): string {
    const min = 10 ** (length - 1)
    const max = 10 ** length
    return crypto.randomInt(min, max).toString()
  }
}
