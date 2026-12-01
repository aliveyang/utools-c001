import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const signer = require('../shared/signer.cjs')

const DEVICE_PARAMS = {
  szlmId: '0123456789ABCDEF',
  mac: 'AA:BB:CC:DD:EE:FF',
  manufacturer: 'Xiaomi',
  brand: 'Redmi',
  model: 'M2012K11AC',
  buildNumber: 'ABCDEF1234567890',
}

describe('signer', () => {
  it('formats timestamps like Android Float.toString', () => {
    expect(signer.deviceTimestamp(1704067200123)).toBe('1.7040672E9')
    expect(signer.deviceTimestamp(1764567890123)).toBe('1.7645679E9')
    expect(signer.deviceTimestamp(1796096166703)).toBe('1.7960961E9')
  })

  it('builds a deterministic device code', () => {
    expect(signer.buildDeviceCode(DEVICE_PARAMS)).toBe(
      'sxWduByOwkDO3YTN0MjMxYURENkQBByODFUMxskMxAjMNByOp1GZlJFI7kWbvFWaYByOGZkOFVkOERkODNkOCJkOBFEI7AyOgsjRFR0QCFUO4cjN1QzMyEDM',
    )
  })

  it('builds token parts with a 29-char bcrypt salt', () => {
    const parts = signer.buildTokenParts('TEST_DEVICE_CODE', 1704067200123)
    expect(parts.ts).toBe('1.7040672E9')
    expect(parts.b64ts).toBe('MS43MDQwNjcyRTk')
    expect(parts.md5ts).toHaveLength(32)
    expect(parts.md5dev).toBe('0095e45eda5266f73567fd018d5bc459')
    expect(parts.md5b64).toBe('21d73e5380384356c59656dda3aa2f72')
    expect(parts.salt).toHaveLength(29)
    expect(parts.salt.startsWith('$2a$10$')).toBe(true)
  })

  it('builds a v2 token without base64 padding', async () => {
    const token = await signer.buildAppToken('TEST_DEVICE_CODE', 1704067200123)
    expect(token.startsWith('v2')).toBe(true)
    expect(token).toHaveLength(82)
    expect(token.includes('=')).toBe(false)
  })

  it('builds v3 tokens matching official reference vectors', async () => {
    const vectors = [
      {
        device: 'synthetic-test-device',
        timestamp: 1770000000,
        token: 'v3JDJ5JDA0JE5qazRNREJsT0RBdk16VXhZemxsTnVOeS96WDhRWDE5NXNheklDN05mbE1ZRy9EaDN4cEhP',
      },
      {
        device: 'synthetic-test-device',
        timestamp: 1770000099,
        token: 'v3JDJ5JDA0JE5qazRNREJsWlRNdllUUTFaV1ppWU9zaW9qYzhta0NSeFgvUVlnWjhCbVouTmppMjdBMGku',
      },
      {
        device: 'synthetic-test-device',
        timestamp: 1791921600,
        token: 'v3JDJ5JDA0JE5tRmpaVGhrWXpFdlkyUmtaREkxWmVzMnNhSDd3eklCLkEuRG1naEVNc1J6cjNMQjRkVUhH',
      },
    ]
    for (const v of vectors) {
      const token = await signer.buildAppTokenV3(v.device, { timestamp: v.timestamp, appCode: 2604201 })
      expect(token).toBe(v.token)
    }
  })

  it('builds user agent with model, build number and version', () => {
    const ua = signer.buildUserAgent({ ...DEVICE_PARAMS, androidVersion: '14' }, '13.4.1', '2312121')
    expect(ua).toContain('Android 14; M2012K11AC ABCDEF1234567890')
    expect(ua).toContain('+CoolMarket/13.4.1-2312121-universal')
  })

  it('creates a device with install time', () => {
    const device = signer.createDevice(() => 0.5, 1704067200123)
    expect(device.deviceCode).toBeTruthy()
    expect(device.deviceCode.includes('=')).toBe(false)
    expect(device.installTime).toBe('1704067200123')
    expect(device.userAgent).toContain('+CoolMarket/')
  })

  it('coalesces concurrent getToken calls for the same device', async () => {
    const instance = signer.createSigner({ tokenTtlMs: 30000 })
    const device = { deviceCode: 'TEST_DEVICE_CODE' }
    const [a, b, c] = await Promise.all([
      instance.getToken(device),
      instance.getToken(device),
      instance.getToken(device),
    ])
    expect(a).toBe(b)
    expect(b).toBe(c)
  })

  it('applies custom szlmId, auto-szlm, official OAID text and deviceCode', () => {
    const base = signer.createDevice(() => 0.5, 1704067200123)
    const withSzlm = signer.applyDeviceIdentity(base, { mode: 'szlm', value: 'CUSTOM_SZLM_123' })
    expect(withSzlm.szlmId).toBe('CUSTOM_SZLM_123')
    expect(withSzlm.deviceCode).not.toBe(base.deviceCode)
    expect(withSzlm.identityMode).toBe('custom-szlm')

    const withOfficial = signer.applyDeviceIdentity(base, {
      mode: 'szlm',
      value: 'OAID: xxx\nShuzlmID: DUsynthetic0000000000000000000000000AB\n',
    })
    expect(withOfficial.szlmId).toBe('DUsynthetic0000000000000000000000000AB')
    expect(withOfficial.identityMode).toBe('custom-szlm')

    const withAuto = signer.applyDeviceIdentity(base, {
      mode: 'auto-szlm',
      value: 'DUsynthetic0000000000000000000000000AB',
      seed: '0123456789abcdef0123456789abcdef',
      acquiredAt: 1704067200123,
    })
    expect(withAuto.szlmId).toBe('DUsynthetic0000000000000000000000000AB')
    expect(withAuto.identityMode).toBe('auto-szlm')
    expect(withAuto.szlmSeed).toBe('0123456789abcdef0123456789abcdef')
    expect(withAuto.szlmAcquiredAt).toBe(1704067200123)

    const withCode = signer.applyDeviceIdentity(base, { mode: 'deviceCode', value: 'DIRECT_DEVICE_CODE' })
    expect(withCode.deviceCode).toBe('DIRECT_DEVICE_CODE')
    expect(withCode.identityMode).toBe('custom-device')

    expect(() => signer.applyDeviceIdentity(base, { mode: 'szlm', value: 'bad value' })).toThrow()
    expect(() => signer.applyDeviceIdentity(base, { mode: 'auto-szlm', value: '0000000000000000' })).toThrow()
    expect(() => signer.applyDeviceIdentity(base, { mode: 'deviceCode', value: 'bad\nvalue' })).toThrow()
    expect(() => signer.applyDeviceIdentity(base, { mode: 'unknown', value: 'abc' })).toThrow()
  })
})
