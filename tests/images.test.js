import { afterAll, describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const images = require('../shared/images.cjs')
const diskCacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'c001-img-cache-'))

afterAll(() => {
  images.clearCache()
  fs.rmSync(diskCacheDir, { recursive: true, force: true })
})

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
    expect(images.toThumbUrl('https://evilcoolapk.com/feed/pic.jpg')).toBe(null)
    expect(images.toThumbUrl('https://image.coolapk.com:8443/feed/pic.jpg')).toBe(null)
  })

  it('serves cached images from disk across memory clears and clears disk cache', async () => {
    images.configure({ cacheDir: diskCacheDir, maxDiskBytes: 1024 * 1024, diskTtlMs: 60_000 })
    images.clearCache()

    const url = 'https://image.coolapk.com/feed/unit-disk-hit.jpg'
    const hash = crypto.createHash('sha256').update(url).digest('hex')
    const bin = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    fs.writeFileSync(path.join(diskCacheDir, hash + '.bin'), bin)
    fs.writeFileSync(path.join(diskCacheDir, hash + '.json'), JSON.stringify({
      mime: 'image/jpeg',
      bytes: bin.length,
      expiresAt: Date.now() + 60_000,
      touchedAt: Date.now(),
    }))

    const first = await images.getImage(url, { binary: true })
    expect(first.mime).toBe('image/jpeg')
    expect(Buffer.from(first.bytes)).toEqual(bin)

    images.clearCache()
    expect(fs.readdirSync(diskCacheDir)).toEqual([])
  })

  it('rejects svg or invalid disk cache entries safely', async () => {
    images.configure({ cacheDir: diskCacheDir, maxDiskBytes: 1024 * 1024, diskTtlMs: 60_000 })
    const url = 'https://image.coolapk.com/feed/svg-bad.jpg'
    const hash = crypto.createHash('sha256').update(url).digest('hex')
    const binPath = path.join(diskCacheDir, hash + '.bin')
    const metaPath = path.join(diskCacheDir, hash + '.json')
    fs.writeFileSync(binPath, Buffer.from('<svg></svg>'))
    fs.writeFileSync(metaPath, JSON.stringify({
      mime: 'image/svg+xml',
      bytes: 11,
      expiresAt: Date.now() + 60_000,
      touchedAt: Date.now(),
    }))

    expect(() => images.validateImageUrl('https://image.coolapk.com:8443/a.jpg')).toThrow()
    // 读磁盘遇到非法 MIME 时会自动删除并回源（此处无网络会报错，仅验证非法条目已被清理）
    await expect(images.getImage(url)).rejects.toThrow()
    expect(fs.existsSync(binPath)).toBe(false)
    expect(fs.existsSync(metaPath)).toBe(false)
  })
})
