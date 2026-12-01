import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const images = require('../shared/images.cjs')

describe('images', () => {
  it('whitelists coolapk image hosts and myapp icons', () => {
    expect(images.isAllowedImageHost('image.coolapk.com')).toBe(true)
    expect(images.isAllowedImageHost('avatar.coolapk.com')).toBe(true)
    expect(images.isAllowedImageHost('pp.myapp.com')).toBe(true)
    expect(images.isAllowedImageHost('example.com')).toBe(false)
    expect(images.isAllowedImageHost('image.coolapk.com.evil.com')).toBe(false)
  })

  it('rejects non-https and non-whitelisted image urls', () => {
    expect(() => images.validateImageUrl('http://image.coolapk.com/a.jpg')).toThrow()
    expect(() => images.validateImageUrl('https://example.com/a.jpg')).toThrow()
    expect(images.validateImageUrl('https://image.coolapk.com/a.jpg').hostname).toBe('image.coolapk.com')
  })

  it('builds OSS thumbnail urls only for coolapk non-avatar static images', () => {
    const thumb = images.toThumbUrl('https://image.coolapk.com/feed/a@100x100.jpg')
    expect(thumb).toContain('.s.jpg')
    expect(decodeURIComponent(thumb)).toContain('x-oss-process=image/resize,w_480')
    expect(images.toThumbUrl('https://pp.myapp.com/ma_icon/1/256')).toBe(null)
    expect(images.toThumbUrl('https://avatar.coolapk.com/data/001/avatar.jpg')).toBe(null)
    expect(images.toThumbUrl('https://image.coolapk.com/feed/anim.gif')).toBe(null)
    expect(images.toThumbUrl('https://image.coolapk.com/feed/pic.webp')).toBe(null)
  })
})
