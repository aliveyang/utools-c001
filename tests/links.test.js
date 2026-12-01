import { describe, expect, it } from 'vitest'
import {
  classifyLink,
  detailKey,
  normalizeImageUrl,
  parseCoolapkTarget,
  parseDetailKey,
} from '../src/utils/links.js'

describe('links', () => {
  it('normalizes image urls to https, strips stray quotes and keeps data urls', () => {
    expect(normalizeImageUrl('http://image.coolapk.com/a.jpg')).toBe('https://image.coolapk.com/a.jpg')
    expect(normalizeImageUrl('http://image.coolapk.com/image/2022/0419/a.png"')).toBe('https://image.coolapk.com/image/2022/0419/a.png')
    expect(normalizeImageUrl('//avatar.coolapk.com/a.jpg')).toBe('https://avatar.coolapk.com/a.jpg')
    expect(normalizeImageUrl('data:image/png;base64,abc')).toBe('data:image/png;base64,abc')
    expect(normalizeImageUrl('blob:http://127.0.0.1/abc')).toBe('blob:http://127.0.0.1/abc')
    expect(normalizeImageUrl('ftp://example.com/a.jpg')).toBe(null)
  })

  it('parses coolapk targets including products and hot searches', () => {
    expect(parseCoolapkTarget('https://www.coolapk.com/feed/123')).toEqual({ type: 'feed', id: '123' })
    expect(parseCoolapkTarget('https://coolapk.com/u/456')).toEqual({ type: 'user', id: '456' })
    expect(parseCoolapkTarget('/apk/com.tencent.mm')).toEqual({ type: 'app', id: 'com.tencent.mm' })
    expect(parseCoolapkTarget('/product/3272')).toEqual({ type: 'product', id: '3272' })
    expect(parseCoolapkTarget('/t/%E9%BB%91%E9%B2%A8')).toEqual({ type: 'topic', id: '黑鲨' })
    expect(parseCoolapkTarget('coolmarket://feed/789')).toEqual({ type: 'feed', id: '789' })
    expect(parseCoolapkTarget('searchTab://all?keyword=%E9%85%B7%E6%80%81%E7%A7%91')).toEqual({ type: 'search', keyword: '酷态科' })
    expect(parseCoolapkTarget('https://image.coolapk.com/feed/2026/a.jpg')).toBe(null)
  })

  it('classifies internal, external and blocked links', () => {
    expect(classifyLink('https://www.coolapk.com/feed/123').kind).toBe('internal')
    expect(classifyLink('https://example.com/a').kind).toBe('external')
    expect(classifyLink('javascript:alert(1)').kind).toBe('blocked')
    expect(classifyLink('file:///etc/passwd').kind).toBe('blocked')
  })

  it('round-trips detail keys including dynamic page keys', () => {
    const detail = { type: 'topic', id: '黑鲨 游戏手机' }
    const key = detailKey(detail)
    expect(parseDetailKey(key)).toEqual(detail)
    expect(parseDetailKey('page:p%3A1234567890ab')).toEqual({ type: 'page', id: 'p:1234567890ab' })
    expect(parseDetailKey('unknown:1')).toBe(null)
    expect(parseDetailKey('feed:%E0%A4%A')).toBe(null)
  })

  it('handles malformed percent-encoding and strict host checks safely', () => {
    expect(parseCoolapkTarget('/t/%E0%A4%A')).toEqual({ type: 'topic', id: '%E0%A4%A' })
    expect(parseCoolapkTarget('coolmarket://feed/%E0%A4%A')).toEqual({ type: 'feed', id: '%E0%A4%A' })
    expect(parseCoolapkTarget('coolmarket://evilcoolapk.com/feed/1')).toBe(null)
    expect(classifyLink('https://[invalid-host').kind).toBe('blocked')
  })
})
