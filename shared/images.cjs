'use strict'

const https = require('node:https')
const { HttpError } = require('./http.cjs')

const MAX_BYTES = 5 * 1024 * 1024
const MAX_CACHE_BYTES = 32 * 1024 * 1024
const MAX_CONCURRENCY = 6
const CACHE_MAX = 120
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'
const REFERER = 'https://www.coolapk.com/'
const agent = new https.Agent({ keepAlive: true, maxSockets: MAX_CONCURRENCY })

const cache = new Map()
const inflight = new Map()
let cacheBytes = 0
let active = 0
const waiters = []
const activeRequests = new Set()

function acquire() {
  if (active < MAX_CONCURRENCY) {
    active++
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    waiters.push({
      resolve: () => {
        active++
        resolve()
      },
      reject,
    })
  })
}

function release() {
  active = Math.max(0, active - 1)
  const next = waiters.shift()
  if (next) next.resolve()
}

function abortAll() {
  const err = new HttpError('图片请求已取消', { code: 'E_ABORT', retryable: false })
  while (waiters.length) {
    const entry = waiters.shift()
    if (entry && entry.reject) entry.reject(err)
  }
  for (const req of [...activeRequests]) {
    try {
      req.destroy(err)
    } catch {
      // ignore
    }
  }
}

function isAllowedImageHost(host) {
  const value = String(host || '').toLowerCase()
  return value === 'pp.myapp.com' || value === 'coolapk.com' || value.endsWith('.coolapk.com')
}

function validateImageUrl(raw) {
  let url
  try {
    url = new URL(String(raw || ''))
  } catch {
    throw new HttpError('图片地址无效', { code: 'E_IMAGE_URL' })
  }
  if (url.protocol !== 'https:') {
    throw new HttpError('图片仅支持 https', { code: 'E_IMAGE_URL' })
  }
  if (!isAllowedImageHost(url.hostname)) {
    throw new HttpError('图片域名不在白名单: ' + url.hostname, { code: 'E_IMAGE_HOST' })
  }
  return url
}

function normalizeMime(type) {
  const value = String(type || '').toLowerCase().split(';')[0]
  if (value === 'image/jpg' || value === 'image/pjpeg') return 'image/jpeg'
  return value || 'image/jpeg'
}

function toThumbUrl(raw) {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return null
    const host = url.hostname.toLowerCase()
    if (!host.endsWith('coolapk.com')) return null
    // 头像域名和动图/WebP 跳过 .s.jpg 试探，避免无效 404 往返。
    if (host === 'avatar.coolapk.com') return null
    if (/\.(gif|webp)$/i.test(url.pathname)) return null

    if (!url.pathname.endsWith('.s.jpg')) {
      url.pathname += '.s.jpg'
    }

    // 酷安图片托管在 OSS 上时支持按宽度缩放；失败时 getImage 会回退到原图。
    const params = new URLSearchParams(url.search)
    if (!params.has('x-oss-process')) {
      params.set('x-oss-process', 'image/resize,w_480')
    }
    url.search = params.toString()
    return url.toString()
  } catch {
    return null
  }
}

function fetchOnce(rawUrl, redirectsLeft) {
  return new Promise((resolve, reject) => {
    let url
    try {
      url = new URL(rawUrl)
    } catch {
      reject(new HttpError('图片地址无效', { code: 'E_IMAGE_URL' }))
      return
    }

    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      activeRequests.delete(req)
      fn(value)
    }

    const req = https.get({
      hostname: url.hostname,
      path: url.pathname + url.search,
      headers: {
        'User-Agent': UA,
        Referer: REFERER,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'Accept-Encoding': 'identity',
      },
      agent,
      timeout: 12000,
    }, (res) => {
      const status = res.statusCode || 0

      if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
        res.resume()
        let next
        try {
          next = new URL(String(res.headers.location), url)
        } catch {
          finish(reject, new HttpError('图片重定向无效', { code: 'E_IMAGE_REDIRECT' }))
          return
        }
        if (next.protocol !== 'https:') {
          finish(reject, new HttpError('图片重定向仅支持 https', { code: 'E_IMAGE_REDIRECT' }))
          return
        }
        if (!isAllowedImageHost(next.hostname)) {
          finish(reject, new HttpError('图片重定向域名不在白名单: ' + next.hostname, { code: 'E_IMAGE_HOST' }))
          return
        }
        finish(resolve, fetchOnce(next.toString(), redirectsLeft - 1))
        return
      }

      if (status !== 200) {
        res.resume()
        finish(reject, new HttpError('图片 HTTP ' + status, {
          code: 'E_IMAGE_HTTP',
          httpStatus: status,
          retryable: status >= 500,
        }))
        return
      }

      const type = String(res.headers['content-type'] || '')
      if (!type.toLowerCase().startsWith('image/')) {
        res.resume()
        finish(reject, new HttpError('响应不是图片', { code: 'E_IMAGE_TYPE' }))
        return
      }

      const chunks = []
      let total = 0
      res.on('error', (err) => {
        finish(reject, new HttpError('图片流读取失败: ' + (err && err.code ? err.code : 'unknown'), {
          code: (err && err.code) || 'E_IMAGE_NET',
          retryable: true,
        }))
      })
      res.on('data', (chunk) => {
        total += chunk.length
        if (total > MAX_BYTES) {
          const err = new HttpError('图片过大', { code: 'E_IMAGE_SIZE' })
          req.destroy(err)
          finish(reject, err)
          return
        }
        chunks.push(chunk)
      })
      res.on('end', () => {
        finish(resolve, { buffer: Buffer.concat(chunks), mime: type.split(';')[0] || 'image/jpeg' })
      })
    })

    activeRequests.add(req)
    req.on('timeout', () => {
      const err = new HttpError('图片请求超时', { code: 'E_TIMEOUT', retryable: true })
      req.destroy(err)
      finish(reject, err)
    })
    req.on('error', (error) => {
      if (error instanceof HttpError) {
        finish(reject, error)
        return
      }
      finish(reject, new HttpError('图片网络失败: ' + (error && error.code ? error.code : 'unknown'), {
        code: (error && error.code) || 'E_IMAGE_NET',
        retryable: true,
      }))
    })
  })
}

function clearCache() {
  cache.clear()
  cacheBytes = 0
}

function formatResult(entry, binary) {
  if (binary) {
    const buf = entry.buffer
    const bytes = new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
    return { bytes, mime: entry.mime, bytesLength: entry.bytes }
  }
  return {
    dataUrl: 'data:' + entry.mime + ';base64,' + entry.buffer.toString('base64'),
    mime: entry.mime,
    bytes: entry.bytes,
  }
}

async function getImage(rawUrl, { thumb = false, binary = false } = {}) {
  const url = validateImageUrl(rawUrl)
  const originUrl = url.toString()
  const target = thumb ? (toThumbUrl(originUrl) || originUrl) : originUrl
  const key = target

  const hit = cache.get(key)
  if (hit && hit.expiresAt > Date.now()) {
    // 命中时刷新 LRU 位置，保留高频头像与热门图片。
    cache.delete(key)
    cache.set(key, hit)
    return formatResult(hit, binary)
  }
  if (hit) {
    cache.delete(key)
    cacheBytes -= hit.bytes || 0
  }

  let task = inflight.get(key)
  if (!task) {
    task = (async () => {
      await acquire()
      try {
        let result
        try {
          result = await fetchOnce(target, 3)
        } catch (error) {
          if (thumb && target !== originUrl && (!error || error.code !== 'E_ABORT')) {
            result = await fetchOnce(originUrl, 3)
          } else {
            throw error
          }
        }

        const mime = normalizeMime(result.mime)
        const entry = {
          buffer: result.buffer,
          mime,
          bytes: result.buffer.length,
          expiresAt: Date.now() + (thumb ? 10 * 60 * 1000 : 5 * 60 * 1000),
        }
        cache.set(key, entry)
        cacheBytes += entry.bytes
        while ((cache.size > CACHE_MAX || cacheBytes > MAX_CACHE_BYTES) && cache.size > 1) {
          const first = cache.entries().next().value
          if (!first) break
          const [oldKey, oldValue] = first
          cache.delete(oldKey)
          cacheBytes -= oldValue.bytes || 0
        }
        return entry
      } finally {
        release()
      }
    })().finally(() => {
      if (inflight.get(key) === task) inflight.delete(key)
    })
    inflight.set(key, task)
  }

  const entry = await task
  return formatResult(entry, binary)
}

module.exports = {
  isAllowedImageHost,
  validateImageUrl,
  toThumbUrl,
  getImage,
  clearCache,
  abortAll,
}
