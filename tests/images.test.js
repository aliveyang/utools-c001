import { afterAll, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'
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

  it('reuses cached origin image when requesting thumbnail and throttles touchedAt writes', async () => {
    images.configure({ cacheDir: diskCacheDir, maxDiskBytes: 1024 * 1024, diskTtlMs: 60_000 })
    images.clearCache()

    const originUrl = 'https://image.coolapk.com/feed/origin-reuse.jpg'
    const hash = crypto.createHash('sha256').update(originUrl).digest('hex')
    const bin = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const recentTouch = Date.now() - 1000
    const metaPath = path.join(diskCacheDir, hash + '.json')
    fs.writeFileSync(path.join(diskCacheDir, hash + '.bin'), bin)
    fs.writeFileSync(metaPath, JSON.stringify({
      mime: 'image/jpeg',
      bytes: bin.length,
      expiresAt: Date.now() + 60_000,
      touchedAt: recentTouch,
    }))

    // 请求缩略图时可直接命中已缓存的原图，避免再次请求服务器
    const thumbHit = await images.getImage(originUrl, { thumb: true, binary: true })
    expect(Buffer.from(thumbHit.bytes)).toEqual(bin)

    await new Promise((r) => setTimeout(r, 30))
    const savedMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'))
    expect(savedMeta.touchedAt).toBe(recentTouch)
  })

  it('caches 404 image failures briefly and allows bypassing via force=true', async () => {
    images.configure({ cacheDir: diskCacheDir, maxDiskBytes: 1024 * 1024, diskTtlMs: 60_000 })
    images.clearCache()

    let networkCalls = 0
    const spy = vi.spyOn(https, 'get').mockImplementation((_opts, cb) => {
      networkCalls += 1
      const req = new EventEmitter()
      req.destroy = () => {}
      const res = new EventEmitter()
      res.resume = () => {}
      if (networkCalls <= 2) {
        // 第 1 次为 .s.jpg 试探，第 2 次为原图回退，均返回 404
        res.statusCode = 404
        res.headers = {}
        queueMicrotask(() => cb(res))
      } else {
        res.statusCode = 200
        res.headers = { 'content-type': 'image/png' }
        queueMicrotask(() => {
          cb(res)
          res.emit('data', Buffer.from([0x89, 0x50, 0x4e, 0x47]))
          res.emit('end')
        })
      }
      return req
    })

    try {
      const targetUrl = 'https://image.coolapk.com/feed/neg-cache-test.jpg'
      await expect(images.getImage(targetUrl, { thumb: true })).rejects.toThrow(/404/)
      expect(networkCalls).toBe(2)

      // 负缓存生效：再次请求不再触发网络
      await expect(images.getImage(targetUrl, { thumb: true })).rejects.toThrow(/404/)
      expect(networkCalls).toBe(2)

      // force=true 绕过负缓存并成功回源更新
      const recovered = await images.getImage(targetUrl, { thumb: true, binary: true, force: true })
      expect(recovered.mime).toBe('image/png')
      expect(networkCalls).toBe(3)
    } finally {
      spy.mockRestore()
    }
  })
})
