'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const https = require('node:https')
const path = require('node:path')
const { HttpError } = require('./http.cjs')
const { getTempRoot } = require('./local-store.cjs')

const MAX_BYTES = 5 * 1024 * 1024
const MAX_CACHE_BYTES = 64 * 1024 * 1024
const DEFAULT_MAX_DISK_BYTES = 200 * 1024 * 1024
const DEFAULT_DISK_TTL_MS = 14 * 24 * 60 * 60 * 1000
const DISK_TOUCH_THROTTLE_MS = 6 * 60 * 60 * 1000
const FAILED_TTL_MS = 2 * 60 * 1000
const FAILED_MAX = 200
const MAX_CONCURRENCY = 6
const CACHE_MAX = 300
const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
])
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/132.0.0.0 Safari/537.36'
const REFERER = 'https://www.coolapk.com/'
const agent = new https.Agent({ keepAlive: true, maxSockets: MAX_CONCURRENCY })

const cache = new Map()
const inflight = new Map()
const failedCache = new Map()
const keyVersions = new Map()
let cacheBytes = 0
let active = 0
const waiters = []
const activeRequests = new Set()

let diskDir = path.join(getTempRoot(), 'cache', 'images')
let maxDiskBytes = DEFAULT_MAX_DISK_BYTES
let diskTtlMs = DEFAULT_DISK_TTL_MS
let pruneScheduled = false
let pruneRunning = false
let cacheGeneration = 0

function configure(options = {}) {
  if (typeof options.cacheDir === 'string' && options.cacheDir.trim()) {
    diskDir = options.cacheDir.trim()
  }
  if (Number.isFinite(options.maxDiskBytes) && options.maxDiskBytes >= 0) {
    maxDiskBytes = Number(options.maxDiskBytes)
  }
  if (Number.isFinite(options.diskTtlMs) && options.diskTtlMs > 0) {
    diskTtlMs = Number(options.diskTtlMs)
  }
}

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
  if (url.protocol !== 'https:' || url.port) {
    throw new HttpError('图片仅支持标准 https', { code: 'E_IMAGE_URL' })
  }
  if (!isAllowedImageHost(url.hostname)) {
    throw new HttpError('图片域名不在白名单: ' + url.hostname, { code: 'E_IMAGE_HOST' })
  }
  return url
}

function normalizeMime(type) {
  const value = String(type || '').toLowerCase().split(';')[0].trim()
  if (value === 'image/jpg' || value === 'image/pjpeg') return 'image/jpeg'
  return value || 'image/jpeg'
}

function toThumbUrl(raw) {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.port) return null
    const host = url.hostname.toLowerCase()
    if (host !== 'coolapk.com' && !host.endsWith('.coolapk.com')) return null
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
        if (next.protocol !== 'https:' || next.port) {
          finish(reject, new HttpError('图片重定向仅支持标准 https', { code: 'E_IMAGE_REDIRECT' }))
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

      const rawMime = String(res.headers['content-type'] || '').toLowerCase().split(';')[0].trim()
      if (!ALLOWED_IMAGE_MIMES.has(rawMime)) {
        res.resume()
        finish(reject, new HttpError('不支持的图片类型', { code: 'E_IMAGE_TYPE' }))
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
        finish(resolve, { buffer: Buffer.concat(chunks), mime: rawMime })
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

function setMemoryEntry(key, entry) {
  const prev = cache.get(key)
  if (prev) {
    cache.delete(key)
    cacheBytes = Math.max(0, cacheBytes - (prev.bytes || 0))
  }
  cache.set(key, entry)
  cacheBytes += entry.bytes
  while ((cache.size > CACHE_MAX || cacheBytes > MAX_CACHE_BYTES) && cache.size > 1) {
    const first = cache.entries().next().value
    if (!first) break
    const [oldKey, oldValue] = first
    cache.delete(oldKey)
    cacheBytes = Math.max(0, cacheBytes - (oldValue.bytes || 0))
  }
}

function diskHash(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex')
}

function diskPaths(key) {
  const hash = diskHash(key)
  return {
    bin: path.join(diskDir, hash + '.bin'),
    meta: path.join(diskDir, hash + '.json'),
  }
}

async function unlinkPair(binPath, metaPath) {
  await Promise.allSettled([
    fs.promises.unlink(binPath),
    fs.promises.unlink(metaPath),
  ])
}

async function writeAtomic(filePath, content) {
  const tmp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
  try {
    await fs.promises.writeFile(tmp, content)
    await fs.promises.rename(tmp, filePath)
  } finally {
    await fs.promises.unlink(tmp).catch(() => {})
  }
}

async function readDiskEntry(key, gen, memTtlMs = 30 * 60 * 1000) {
  if (!diskDir || maxDiskBytes <= 0) return null
  const { bin, meta } = diskPaths(key)
  try {
    const [metaText, buffer] = await Promise.all([
      fs.promises.readFile(meta, 'utf8'),
      fs.promises.readFile(bin),
    ])
    if (gen !== cacheGeneration) return null
    const info = JSON.parse(metaText)
    if (!info || !ALLOWED_IMAGE_MIMES.has(String(info.mime || '').toLowerCase())) {
      await unlinkPair(bin, meta)
      return null
    }
    const now = Date.now()
    if (!info.expiresAt || info.expiresAt <= now || buffer.length === 0 || buffer.length > MAX_BYTES) {
      await unlinkPair(bin, meta)
      return null
    }
    const mime = normalizeMime(info.mime)
    const entry = {
      buffer,
      mime,
      bytes: buffer.length,
      expiresAt: now + Math.min(memTtlMs, Math.max(60 * 1000, info.expiresAt - now)),
    }
    // 节流刷新 touchedAt，避免每次缓存命中都触发写盘；若中途 clear 则清掉防复活。
    if (gen === cacheGeneration && now - Number(info.touchedAt || 0) >= DISK_TOUCH_THROTTLE_MS) {
      writeAtomic(meta, JSON.stringify({
        mime,
        bytes: buffer.length,
        expiresAt: info.expiresAt,
        touchedAt: now,
      })).then(() => {
        if (gen !== cacheGeneration) return fs.promises.unlink(meta).catch(() => {})
      }).catch(() => {})
    }
    return entry
  } catch {
    return null
  }
}

async function pruneDiskCache() {
  if (pruneRunning || !diskDir) return
  pruneRunning = true
  try {
    const names = await fs.promises.readdir(diskDir)
    const now = Date.now()
    const entries = []
    let totalBytes = 0
    const metaSet = new Set(names.filter((name) => name.endsWith('.json')))
    for (const name of names) {
      if (name.endsWith('.bin')) {
        const hash = name.slice(0, -4)
        if (!metaSet.has(hash + '.json')) {
          await fs.promises.unlink(path.join(diskDir, name)).catch(() => {})
        }
      }
    }
    for (const name of metaSet) {
      const hash = name.slice(0, -5)
      const metaPath = path.join(diskDir, name)
      const binPath = path.join(diskDir, hash + '.bin')
      try {
        const raw = await fs.promises.readFile(metaPath, 'utf8')
        const info = JSON.parse(raw)
        const stat = await fs.promises.stat(binPath)
        if (!info || !info.expiresAt || info.expiresAt <= now) {
          await unlinkPair(binPath, metaPath)
          continue
        }
        const size = stat.size || 0
        totalBytes += size
        entries.push({
          binPath,
          metaPath,
          size,
          touchedAt: Number(info.touchedAt || stat.mtimeMs || 0),
        })
      } catch {
        await unlinkPair(binPath, metaPath)
      }
    }
    const targetBytes = Math.floor(maxDiskBytes * 0.8)
    if (totalBytes <= maxDiskBytes) return
    entries.sort((a, b) => a.touchedAt - b.touchedAt)
    for (const item of entries) {
      if (totalBytes <= targetBytes) break
      await unlinkPair(item.binPath, item.metaPath)
      totalBytes = Math.max(0, totalBytes - item.size)
    }
  } catch {
    // 缓存目录异常时静默降级
  } finally {
    pruneRunning = false
  }
}

function bumpKeyVersion(key) {
  const next = (keyVersions.get(key) || 0) + 1
  keyVersions.delete(key)
  keyVersions.set(key, next)
  while (keyVersions.size > 1000) {
    const oldest = keyVersions.keys().next().value
    if (oldest === undefined) break
    keyVersions.delete(oldest)
  }
  return next
}

function isCurrentKey(key, startGen, startVer) {
  return startGen === cacheGeneration && (keyVersions.get(key) || 0) === startVer
}

function schedulePrune() {
  if (pruneScheduled || !diskDir || maxDiskBytes <= 0) return
  pruneScheduled = true
  const timer = setTimeout(() => {
    pruneScheduled = false
    pruneDiskCache()
  }, 500)
  if (typeof timer.unref === 'function') timer.unref()
}

async function writeDiskEntry(key, entry, gen, startVer) {
  if (!diskDir || maxDiskBytes <= 0 || !entry || !entry.buffer || entry.buffer.length > maxDiskBytes) return
  if (!isCurrentKey(key, gen, startVer)) return
  const { bin, meta } = diskPaths(key)
  const now = Date.now()
  const payload = JSON.stringify({
    mime: entry.mime,
    bytes: entry.bytes,
    expiresAt: now + diskTtlMs,
    touchedAt: now,
  })
  try {
    await fs.promises.mkdir(diskDir, { recursive: true })
    if (!isCurrentKey(key, gen, startVer)) return
    await writeAtomic(bin, entry.buffer)
    if (!isCurrentKey(key, gen, startVer)) {
      await fs.promises.unlink(bin).catch(() => {})
      return
    }
    await writeAtomic(meta, payload)
    if (!isCurrentKey(key, gen, startVer)) {
      await unlinkPair(bin, meta)
      return
    }
    schedulePrune()
  } catch {
    // 写盘失败不影响本次内存渲染
  }
}

function clearCache() {
  cacheGeneration += 1
  cache.clear()
  failedCache.clear()
  keyVersions.clear()
  cacheBytes = 0
  if (!diskDir) return
  try {
    for (const name of fs.readdirSync(diskDir)) {
      if (!name.endsWith('.bin') && !name.endsWith('.json') && !name.endsWith('.tmp')) continue
      try {
        fs.unlinkSync(path.join(diskDir, name))
      } catch {
        // ignore
      }
    }
  } catch {
    // 目录尚未创建时忽略
  }
}

function getMemoryHit(key, now = Date.now()) {
  const hit = cache.get(key)
  if (!hit) return null
  if (hit.expiresAt <= now) {
    cache.delete(key)
    cacheBytes = Math.max(0, cacheBytes - (hit.bytes || 0))
    return null
  }
  // 命中时刷新 LRU 位置，保留高频头像与热门图片。
  cache.delete(key)
  cache.set(key, hit)
  return hit
}

function isNegativelyCacheable(error) {
  if (!error || error.code === 'E_ABORT') return false
  return (
    error.httpStatus === 404 ||
    error.httpStatus === 410 ||
    error.code === 'E_IMAGE_TYPE' ||
    error.code === 'E_IMAGE_SIZE'
  )
}

function rememberFailure(key, error) {
  if (!isNegativelyCacheable(error)) return
  failedCache.delete(key)
  failedCache.set(key, {
    code: error.code || 'E_IMAGE_HTTP',
    message: error.message || '图片加载失败',
    httpStatus: error.httpStatus,
    expiresAt: Date.now() + FAILED_TTL_MS,
  })
  while (failedCache.size > FAILED_MAX) {
    const oldest = failedCache.keys().next().value
    if (oldest === undefined) break
    failedCache.delete(oldest)
  }
}

function checkFailure(key, now = Date.now()) {
  const rec = failedCache.get(key)
  if (!rec) return
  if (rec.expiresAt <= now) {
    failedCache.delete(key)
    return
  }
  throw new HttpError(rec.message, {
    code: rec.code,
    httpStatus: rec.httpStatus,
    retryable: false,
  })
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

async function fetchAndStore(target, originUrl, thumb, startGen, startVer) {
  await acquire()
  try {
    let result
    let fellBackToOrigin = false
    try {
      result = await fetchOnce(target, 3)
    } catch (error) {
      if (thumb && target !== originUrl && (!error || error.code !== 'E_ABORT')) {
        result = await fetchOnce(originUrl, 3)
        fellBackToOrigin = true
      } else {
        throw error
      }
    }

    const mime = normalizeMime(result.mime)
    const ttlMs = (thumb && !fellBackToOrigin) ? 60 * 60 * 1000 : 30 * 60 * 1000
    const entry = {
      buffer: result.buffer,
      mime,
      bytes: result.buffer.length,
      expiresAt: Date.now() + ttlMs,
    }
    // 缩略图回退到原图时统一落在 originUrl 键（getImage 请求缩略图时会自动复用 originUrl），避免双份重复计数 cacheBytes。
    const storeKey = fellBackToOrigin ? originUrl : target
    const storeVer = fellBackToOrigin && target !== originUrl ? (keyVersions.get(originUrl) || 0) : startVer
    if (isCurrentKey(target, startGen, startVer) && isCurrentKey(storeKey, startGen, storeVer)) {
      setMemoryEntry(storeKey, entry)
      writeDiskEntry(storeKey, entry, startGen, storeVer)
    }
    return entry
  } finally {
    release()
  }
}

async function getImage(rawUrl, { thumb = false, binary = false, force = false } = {}) {
  const url = validateImageUrl(rawUrl)
  const originUrl = url.toString()
  const target = thumb ? (toThumbUrl(originUrl) || originUrl) : originUrl
  const key = target

  if (force) {
    failedCache.delete(key)
    const startGen = cacheGeneration
    const startVer = bumpKeyVersion(key)
    if (key !== originUrl) bumpKeyVersion(originUrl)
    inflight.delete(key)
    const entry = await fetchAndStore(key, originUrl, thumb, startGen, startVer)
    return formatResult(entry, binary)
  }

  const now = Date.now()
  const hit = getMemoryHit(key, now) || (thumb && key !== originUrl ? getMemoryHit(originUrl, now) : null)
  if (hit) {
    return formatResult(hit, binary)
  }

  checkFailure(key, now)

  let task = inflight.get(key)
  if (!task) {
    const startGen = cacheGeneration
    const startVer = keyVersions.get(key) || 0
    const originStartVer = keyVersions.get(originUrl) || 0
    const memTtlMs = thumb ? 60 * 60 * 1000 : 30 * 60 * 1000
    task = (async () => {
      const diskHit = await readDiskEntry(key, startGen, memTtlMs)
      if (diskHit) {
        if (isCurrentKey(key, startGen, startVer)) setMemoryEntry(key, diskHit)
        return diskHit
      }
      if (thumb && key !== originUrl) {
        const originDiskHit = await readDiskEntry(originUrl, startGen, 30 * 60 * 1000)
        if (originDiskHit) {
          if (isCurrentKey(originUrl, startGen, originStartVer)) setMemoryEntry(originUrl, originDiskHit)
          return originDiskHit
        }
      }

      try {
        return await fetchAndStore(key, originUrl, thumb, startGen, startVer)
      } catch (error) {
        if (isCurrentKey(key, startGen, startVer)) rememberFailure(key, error)
        throw error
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
  configure,
  isAllowedImageHost,
  validateImageUrl,
  toThumbUrl,
  getImage,
  clearCache,
  abortAll,
}
