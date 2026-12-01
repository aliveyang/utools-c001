'use strict'

const https = require('node:https')
const zlib = require('node:zlib')
const { promisify } = require('node:util')
const {
  ALLOWED_HOSTS,
  DEFAULT_TIMEOUT_MS,
  RATE_LIMIT_MS,
  MAX_CONCURRENCY,
} = require('./constants.cjs')

const MAX_RESPONSE_BYTES = 10 * 1024 * 1024
const gunzipAsync = promisify(zlib.gunzip)
const brotliDecompressAsync = promisify(zlib.brotliDecompress)
const inflateAsync = promisify(zlib.inflate)
const inflateRawAsync = promisify(zlib.inflateRaw)

class HttpError extends Error {
  constructor(message, options = {}) {
    super(message)
    this.name = 'HttpError'
    this.code = options.code || 'E_HTTP'
    this.httpStatus = options.httpStatus
    this.retryable = Boolean(options.retryable)
    this.bodySnippet = options.bodySnippet
  }
}

function assertAllowedHost(host) {
  if (!ALLOWED_HOSTS.has(host)) {
    throw new HttpError('域名不在白名单: ' + host, { code: 'E_HOST', retryable: false })
  }
}

function buildPath(pathname, query) {
  let path = String(pathname || '/')
  if (!path.startsWith('/')) path = '/' + path
  if (!query) return path
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue
    params.append(key, String(value))
  }
  const qs = params.toString()
  if (!qs) return path
  return path + (path.includes('?') ? '&' : '?') + qs
}

function decompress(buffer, encoding) {
  const enc = String(encoding || '').toLowerCase()
  if (!buffer || !buffer.length || !enc) return buffer
  const opts = { maxOutputLength: MAX_RESPONSE_BYTES }
  if (enc.includes('br')) return zlib.brotliDecompressSync(buffer, opts)
  if (enc.includes('gzip')) return zlib.gunzipSync(buffer, opts)
  if (enc.includes('deflate')) {
    try {
      return zlib.inflateSync(buffer, opts)
    } catch {
      return zlib.inflateRawSync(buffer, opts)
    }
  }
  return buffer
}

async function decompressAsync(buffer, encoding) {
  const enc = String(encoding || '').toLowerCase()
  if (!buffer || !buffer.length || !enc) return buffer
  const opts = { maxOutputLength: MAX_RESPONSE_BYTES }
  if (enc.includes('br')) return brotliDecompressAsync(buffer, opts)
  if (enc.includes('gzip')) return gunzipAsync(buffer, opts)
  if (enc.includes('deflate')) {
    try {
      return await inflateAsync(buffer, opts)
    } catch {
      return inflateRawAsync(buffer, opts)
    }
  }
  return buffer
}

function delay(ms, signal) {
  if (!signal) return new Promise((resolve) => setTimeout(resolve, ms))
  if (signal.aborted) return Promise.reject(new HttpError('请求已取消', { code: 'E_ABORT', retryable: false }))
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(new HttpError('请求已取消', { code: 'E_ABORT', retryable: false }))
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

const agent = new https.Agent({ keepAlive: true, maxSockets: MAX_CONCURRENCY })
let active = 0
const waiters = []
const activeRequests = new Set()
const lastAt = new Map()
const chains = new Map()
let sessionAbort = new AbortController()

function combineSignals(sessionSignal, userSignal) {
  if (!userSignal) return sessionSignal
  if (sessionSignal.aborted) return sessionSignal
  if (userSignal.aborted) return userSignal
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return AbortSignal.any([sessionSignal, userSignal])
  }
  const combined = new AbortController()
  const onAbort = () => combined.abort()
  sessionSignal.addEventListener('abort', onAbort, { once: true })
  userSignal.addEventListener('abort', onAbort, { once: true })
  return combined.signal
}

function acquire(signal) {
  if (signal && signal.aborted) {
    return Promise.reject(new HttpError('请求已取消', { code: 'E_ABORT', retryable: false }))
  }
  if (active < MAX_CONCURRENCY) {
    active++
    return Promise.resolve()
  }
  return new Promise((resolve, reject) => {
    const entry = {
      resolve: () => {
        if (signal) signal.removeEventListener('abort', onAbort)
        active++
        resolve()
      },
      reject: (err) => {
        if (signal) signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    }
    const onAbort = () => {
      const idx = waiters.indexOf(entry)
      if (idx >= 0) waiters.splice(idx, 1)
      reject(new HttpError('请求已取消', { code: 'E_ABORT', retryable: false }))
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    waiters.push(entry)
  })
}

function release() {
  active = Math.max(0, active - 1)
  const next = waiters.shift()
  if (next) next.resolve()
}

function abortAll() {
  const err = new HttpError('请求已取消', { code: 'E_ABORT', retryable: false })
  sessionAbort.abort(err)
  sessionAbort = new AbortController()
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

function pruneLastAt(now) {
  if (lastAt.size <= 100) return
  const expireBefore = now - 60000
  for (const [k, ts] of lastAt) {
    if (ts < expireBefore) lastAt.delete(k)
  }
}

function throttle(key, signal) {
  if (signal && signal.aborted) {
    return Promise.reject(new HttpError('请求已取消', { code: 'E_ABORT', retryable: false }))
  }
  const prev = chains.get(key) || Promise.resolve()
  const next = prev.catch(() => {}).then(async () => {
    if (signal && signal.aborted) {
      throw new HttpError('请求已取消', { code: 'E_ABORT', retryable: false })
    }
    const last = lastAt.get(key) || 0
    const wait = RATE_LIMIT_MS - (Date.now() - last)
    if (wait > 0) await delay(wait, signal)
    const now = Date.now()
    lastAt.set(key, now)
    pruneLastAt(now)
  })
  const settled = next.catch(() => {}).finally(() => {
    if (chains.get(key) === settled) chains.delete(key)
  })
  chains.set(key, settled)
  return next
}

function mapNetworkError(err) {
  if (err instanceof HttpError) return err
  const code = err && err.code ? String(err.code) : 'E_NETWORK'
  const retryable = ['ETIMEDOUT', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(code)
  return new HttpError('网络请求失败: ' + code, { code, retryable })
}

function doRequest({ host, path, method, body, headers, redirect, timeout, redirectsLeft, signal }) {
  if (signal && signal.aborted) {
    return Promise.reject(new HttpError('请求已取消', { code: 'E_ABORT', retryable: false }))
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      if (signal) signal.removeEventListener('abort', onAbort)
      activeRequests.delete(req)
      fn(value)
    }

    const req = https.request({ hostname: host, path, method, headers, agent, timeout }, (res) => {
      const chunks = []
      let total = 0
      res.on('error', (err) => finish(reject, mapNetworkError(err)))
      res.on('data', (chunk) => {
        total += chunk.length
        if (total > MAX_RESPONSE_BYTES) {
          const err = new HttpError('响应体过大', { code: 'E_RESPONSE_SIZE', retryable: false })
          req.destroy(err)
          finish(reject, err)
          return
        }
        chunks.push(chunk)
      })
      res.on('end', async () => {
        if (settled) return
        let buffer
        try {
          buffer = await decompressAsync(Buffer.concat(chunks), res.headers['content-encoding'])
        } catch {
          finish(reject, new HttpError('响应解压失败', { code: 'E_DECOMPRESS', retryable: false }))
          return
        }

        const status = res.statusCode || 0
        const location = res.headers.location
        if (status >= 300 && status < 400 && location && redirect === 'follow' && redirectsLeft > 0) {
          let next
          try {
            next = new URL(String(location), `https://${host}${path}`)
          } catch {
            finish(reject, new HttpError('重定向地址无效', { code: 'E_REDIRECT', retryable: false }))
            return
          }
          if (next.protocol !== 'https:' || next.port || !ALLOWED_HOSTS.has(next.hostname)) {
            finish(reject, new HttpError('重定向域名不在白名单', { code: 'E_HOST', retryable: false }))
            return
          }
          const nextMethod = status === 303 || ((status === 301 || status === 302) && method !== 'GET')
            ? 'GET'
            : method
          const nextBody = nextMethod === 'GET' ? null : body
          const nextHeaders = { ...headers }
          if (nextBody === null) {
            delete nextHeaders['Content-Length']
            delete nextHeaders['Content-Type']
          } else {
            nextHeaders['Content-Length'] = Buffer.byteLength(nextBody)
          }
          finish(resolve, doRequest({
            host: next.hostname,
            path: next.pathname + next.search,
            method: nextMethod,
            body: nextBody,
            headers: nextHeaders,
            redirect,
            timeout,
            redirectsLeft: redirectsLeft - 1,
            signal,
          }))
          return
        }

        if (status >= 400) {
          finish(reject, new HttpError('HTTP ' + status, {
            code: 'E_HTTP_STATUS',
            httpStatus: status,
            retryable: status >= 500,
            bodySnippet: buffer.toString('utf8').slice(0, 300),
          }))
          return
        }

        finish(resolve, { status, headers: res.headers, body: buffer })
      })
    })

    activeRequests.add(req)
    const onAbort = () => {
      const err = new HttpError('请求已取消', { code: 'E_ABORT', retryable: false })
      req.destroy(err)
      finish(reject, err)
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true })

    req.on('timeout', () => {
      const err = new HttpError('请求超时', { code: 'E_TIMEOUT', retryable: true })
      req.destroy(err)
      finish(reject, err)
    })
    req.on('error', (err) => finish(reject, mapNetworkError(err)))
    if (body !== null && body !== undefined) req.write(body)
    req.end()
  })
}

async function request(options) {
  const {
    host,
    path: pathname,
    method = 'GET',
    query,
    form,
    headers = {},
    redirect = 'follow',
    timeout = DEFAULT_TIMEOUT_MS,
    maxRedirects = 5,
    signal,
  } = options || {}

  assertAllowedHost(host)
  const path = buildPath(pathname, query)
  const body = form === undefined || form === null ? null : new URLSearchParams(form).toString()
  const finalHeaders = {
    'Accept-Encoding': 'gzip, deflate, br',
    ...headers,
  }
  if (body !== null) {
    if (!finalHeaders['Content-Type']) {
      finalHeaders['Content-Type'] = 'application/x-www-form-urlencoded'
    }
    finalHeaders['Content-Length'] = Buffer.byteLength(body)
  }

  const throttleKey = host + path.split('?')[0]
  const effectiveSignal = combineSignals(sessionAbort.signal, signal)
  const attempt = () => doRequest({
    host,
    path,
    method,
    body,
    headers: finalHeaders,
    redirect,
    timeout,
    redirectsLeft: maxRedirects,
    signal: effectiveSignal,
  })

  // 先限速再占并发槽，避免单端点排队或退避休眠阻塞其它端点的并发请求。
  await throttle(throttleKey, effectiveSignal)
  await acquire(effectiveSignal)
  try {
    return await attempt()
  } catch (error) {
    if (method !== 'GET' || !error || !error.retryable) throw error
  } finally {
    release()
  }

  await delay(300, effectiveSignal)
  await throttle(throttleKey, effectiveSignal)
  await acquire(effectiveSignal)
  try {
    return await attempt()
  } finally {
    release()
  }
}

async function requestJson(options) {
  const res = await request(options)
  const text = res.body.toString('utf8')
  if (!text) return { status: res.status, headers: res.headers, data: null }
  try {
    return { status: res.status, headers: res.headers, data: JSON.parse(text) }
  } catch {
    throw new HttpError('响应不是合法 JSON', {
      code: 'E_PARSE',
      retryable: false,
      bodySnippet: text.slice(0, 300),
    })
  }
}

module.exports = {
  MAX_RESPONSE_BYTES,
  HttpError,
  assertAllowedHost,
  buildPath,
  decompress,
  request,
  requestJson,
  abortAll,
}
