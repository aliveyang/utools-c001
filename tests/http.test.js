import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import zlib from 'node:zlib'

const require = createRequire(import.meta.url)
const http = require('../shared/http.cjs')

describe('http', () => {
  it('rejects hosts outside the whitelist', async () => {
    try {
      http.assertAllowedHost('example.com')
      throw new Error('should not reach')
    } catch (error) {
      expect(error.code).toBe('E_HOST')
    }
    await expect(http.request({ host: 'example.com', path: '/' })).rejects.toMatchObject({ code: 'E_HOST' })
    await expect(http.request({ host: 'account.coolapk.com', path: '/' })).rejects.toMatchObject({ code: 'E_HOST' })
  })

  it('builds query strings and keeps existing query markers', () => {
    expect(http.buildPath('/v6/x', { a: 1, b: null, c: 'x y', d: '中' }))
      .toBe('/v6/x?a=1&c=x+y&d=%E4%B8%AD')
    expect(http.buildPath('/v6/x?extra=', { a: 1 })).toBe('/v6/x?extra=&a=1')
  })

  it('decompresses gzip responses and blocks oversized payloads', () => {
    const raw = zlib.gzipSync(Buffer.from('hello', 'utf8'))
    expect(http.decompress(raw, 'gzip').toString('utf8')).toBe('hello')

    const bomb = zlib.gzipSync(Buffer.alloc(http.MAX_RESPONSE_BYTES + 1024, 65))
    expect(() => http.decompress(bomb, 'gzip')).toThrow()
  })

  it('aborts throttled requests via abortAll', async () => {
    const first = http.request({ host: 'example.com', path: '/a' })
    await expect(first).rejects.toMatchObject({ code: 'E_HOST' })

    const p = http.request({ host: 'api.coolapk.com', path: '/v6/test-abort' })
    http.abortAll()
    await expect(p).rejects.toMatchObject({ code: 'E_ABORT' })
  })
})
