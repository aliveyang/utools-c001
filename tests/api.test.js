import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const api = require('../shared/api.cjs')

describe('api internal page url whitelist', () => {
  it('allows safe coolapk internal page paths', () => {
    expect(api.isSafeInternalPageUrl('/page?url=V8_JINRI_NEWS')).toBe(true)
    expect(api.isSafeInternalPageUrl('#/feed/digestList?type=16&message_status=all')).toBe(true)
  })

  it('rejects external urls, protocol-relative paths, traversal and control chars', () => {
    expect(api.isSafeInternalPageUrl('https://evil.com/page?url=x')).toBe(false)
    expect(api.isSafeInternalPageUrl('//evil.com/x')).toBe(false)
    expect(api.isSafeInternalPageUrl('/page?url=https://evil.com')).toBe(false)
    expect(api.isSafeInternalPageUrl('/page?url=../secret')).toBe(false)
    expect(api.isSafeInternalPageUrl('/page?url=V8\r\nX')).toBe(false)
    expect(api.isSafeInternalPageUrl('/v6/feed/detail?id=1')).toBe(false)
  })
})
