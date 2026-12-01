'use strict'

const crypto = require('node:crypto')
const https = require('node:https')
const zlib = require('node:zlib')

const PRIMARY_HOST = 'auni.telecome.cn'
const FALLBACK_HOST = 'global-auni.checktrustworthiness.com'
const REPORT_PATH = '/a/mdna/report?v=8.7&t=m&p=F9BD0FBDACFE80FCF34370FBCFEE1A98'
const TIMEOUT_MS = 15000
const MAX_RESPONSE_BYTES = 64 * 1024
const POOL_KEY = Buffer.from('xp7j@&!v5]2k#+3z{n9$q^r%[8f1*d4e:c>0l?m/6)yb-=w}', 'utf8')

const DUID_PATTERN = /^[A-Za-z0-9_+/.=-]{8,4096}$/
const SEED_PATTERN = /^[0-9a-f]{32}$/
const activeRequests = new Set()
let sessionAbort = new AbortController()

class SzlmDuidError extends Error {
  constructor(message) {
    super(message)
    this.name = 'SzlmDuidError'
    this.code = 'E_SZLM'
  }
}

function mod(n, m) {
  return ((n % m) + m) % m
}

function validateDuid(value) {
  if (typeof value !== 'string') return null
  const id = value.trim()
  if (!DUID_PATTERN.test(id)) return null
  if (/^0+$/.test(id)) return null
  return id
}

function parseOfficialIdentity(text) {
  if (typeof text !== 'string' || text.length > 32768) {
    throw new SzlmDuidError('复制内容过长或格式无效，请重新从官方酷安复制')
  }
  const cleaned = text.replace(/\uFEFF/g, '')
  const re = /^\s*ShuzlmID\s*[:：]\s*([^\r\n]*)$/gim
  const matches = []
  let m
  while ((m = re.exec(cleaned)) !== null) {
    matches.push(m[1])
  }
  if (matches.length !== 1) {
    throw new SzlmDuidError('未识别到唯一的 ShuzlmID。请在官方同一页面累计点击“复制 OAID”5次，再粘贴完整内容')
  }
  const id = String(matches[0] || '').trim()
  const lower = id.toLowerCase()
  if (lower === 'null' || lower === 'undefined' || validateDuid(id) === null) {
    throw new SzlmDuidError('数盟 ID 为空或格式不正确，请打开官方酷安稍等后重新复制')
  }
  return id
}

function createSeed(randomBytes) {
  if (typeof randomBytes === 'function') {
    const out = randomBytes(16)
    if (typeof out === 'string') return out
    return Buffer.from(out).toString('hex')
  }
  return crypto.randomBytes(16).toString('hex')
}

const SzlmFieldCodec = {
  parameter(ts) {
    const s = String(ts)
    return parseInt(s.slice(-3).replace(/\./g, ''), 10)
  },

  encode(value, p) {
    const k = mod(mod(p, 100), 57) + 1
    const s = []
    for (let i = 0; i < value.length; i++) {
      s.push(mod(value.charCodeAt(i) - 32 + k, 95) + 32)
    }
    const n = s.length
    const m = Math.floor(n / 2)
    const out = []
    switch (mod(Math.floor(p / 100), 4)) {
      case 0:
        if (n % 2 === 1) out.push(s[m])
        for (let i = 0; i < m; i++) {
          out.push(s[n - 1 - i], s[m - 1 - i])
        }
        break
      case 1:
        for (let i = 0; i < m; i++) {
          out.push(s[n - 1 - i], s[i])
        }
        if (n % 2 === 1) out.push(s[m])
        break
      case 2:
        for (let i = n - 1; i >= 0; i -= 2) {
          out.push(s[i])
        }
        for (let i = n - 2; i >= 0; i -= 2) {
          out.push(s[i])
        }
        break
      case 3:
        for (let i = 0; i < n; i += 2) {
          out.push(s[i])
        }
        for (let i = 1; i < n; i += 2) {
          out.push(s[i])
        }
        break
    }
    return String.fromCharCode(...out)
  },

  anchor(value, p) {
    const index = value.length > 9 ? value.length - 1 - mod(p, 10) : value.length - 1
    return SzlmFieldCodec.encode(value.slice(0, index) + value.slice(index + 1), p)
  },

  checksum(value, p) {
    let sum = 0
    for (let i = 0; i < value.length; i++) {
      sum += value.charCodeAt(i)
    }
    sum += Math.floor(mod(p, 100) / 10)
    return crypto.createHash('md5').update(String(sum), 'utf8').digest('hex').toUpperCase().slice(0, 7)
  },
}

function buildReport({
  seed,
  ts,
  manufacturer = 'Google',
  model = 'Pixel 7',
  androidVersion = '13',
  sdkInt = 33,
} = {}) {
  if (typeof seed !== 'string' || !SEED_PATTERN.test(seed)) {
    throw new SzlmDuidError('本机设备报文配置无法读取')
  }
  const input = seed.slice(0, 16)
  const p = SzlmFieldCodec.parameter(ts)
  const hash = crypto.createHash('sha1').update(input, 'utf8').digest('hex').toUpperCase()
  const mac = `${hash.slice(1, 7)}:${hash.slice(13, 19)}:${hash.slice(7, 13)}`
  return {
    DUv: 'com.coolapk.market',
    '75c': '11e7b222083a4b732b4b14811f6fc05995a01415eb',
    '3mS': 'v9.0.1',
    AAA: 'v1.0',
    BBB: 'v1.0',
    '2cO': String(ts),
    foO: SzlmFieldCodec.anchor(input, p),
    sfOo: SzlmFieldCodec.checksum(input, p),
    P1J: mac,
    AYk: mac,
    dLH: SzlmFieldCodec.encode(seed, p),
    R37: String(manufacturer),
    R3d: String(model),
    R41: String(androidVersion),
    SAN: Number(sdkInt) || 33,
  }
}

function xorBuffer(buf) {
  const src = Buffer.isBuffer(buf) ? buf : Buffer.from(buf)
  const out = Buffer.allocUnsafe(src.length)
  for (let i = 0; i < src.length; i++) {
    out[i] = src[i] ^ POOL_KEY[i % POOL_KEY.length]
  }
  return out
}

function encodeReport(report) {
  const json = JSON.stringify(report).replace(/\//g, '\\/')
  const compressed = zlib.deflateSync(Buffer.from(json, 'utf8'), { level: 6 })
  return xorBuffer(compressed)
}

function decodeId(raw) {
  if (!raw || raw.length === 0 || raw.length > MAX_RESPONSE_BYTES) return null
  const plain = xorBuffer(raw)
  let body
  try {
    let textBuf = plain
    if (plain.length >= 2 && plain[0] === 0x78 && (((plain[0] << 8) + plain[1]) % 31 === 0)) {
      textBuf = zlib.inflateSync(plain, { maxOutputLength: MAX_RESPONSE_BYTES })
    }
    body = JSON.parse(textBuf.toString('utf8'))
  } catch {
    return null
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  if (!(body.err === '0' || body.err === 0)) return null
  const primary = body.n_a
  // 显式全 0 等拒绝响应不得回退到 cdd 字段。
  if (primary !== undefined && primary !== null && primary !== '') {
    return validateDuid(primary)
  }
  return validateDuid(body.cdd)
}

function defaultPost(url, body) {
  const signal = sessionAbort.signal
  if (signal.aborted) {
    return Promise.reject(Object.assign(new SzlmDuidError('设备标识请求已取消'), { code: 'E_ABORT' }))
  }
  return new Promise((resolve, reject) => {
    let settled = false
    let req = null
    const onAbort = () => {
      const err = Object.assign(new SzlmDuidError('设备标识请求已取消'), { code: 'E_ABORT' })
      if (req) {
        try {
          req.destroy(err)
        } catch {
          // ignore
        }
      }
      finish(reject, err)
    }
    const finish = (fn, val) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      if (req) activeRequests.delete(req)
      fn(val)
    }

    req = https.request({
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Accept-Encoding': 'identity',
        'Content-Length': body.length,
      },
      timeout: TIMEOUT_MS,
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        finish(reject, new SzlmDuidError('设备标识服务暂时不可用'))
        return
      }
      const chunks = []
      let total = 0
      res.on('data', (chunk) => {
        total += chunk.length
        if (total > MAX_RESPONSE_BYTES) {
          req.destroy()
          finish(reject, new SzlmDuidError('设备标识服务响应异常'))
          return
        }
        chunks.push(chunk)
      })
      res.on('error', () => finish(reject, new SzlmDuidError('设备标识服务读取失败')))
      res.on('end', () => finish(resolve, Buffer.concat(chunks)))
    })

    activeRequests.add(req)
    signal.addEventListener('abort', onAbort, { once: true })

    req.on('timeout', () => {
      req.destroy()
      finish(reject, new SzlmDuidError('设备标识服务连接超时'))
    })
    req.on('error', (err) => {
      if (err && err.code === 'E_ABORT') {
        finish(reject, err)
        return
      }
      finish(reject, new SzlmDuidError('无法连接设备标识服务'))
    })
    req.write(body)
    req.end()
  })
}

function abortAll() {
  const err = Object.assign(new SzlmDuidError('设备标识请求已取消'), { code: 'E_ABORT' })
  sessionAbort.abort(err)
  sessionAbort = new AbortController()
  for (const req of [...activeRequests]) {
    try {
      req.destroy(err)
    } catch {
      // ignore
    }
  }
}

async function fetchDuid({
  seed,
  manufacturer = 'Google',
  model = 'Pixel 7',
  androidVersion = '13',
  sdkInt = 33,
  post,
  randomBytes,
  now,
} = {}) {
  const actualSeed = seed || createSeed(randomBytes)
  const nowMs = typeof now === 'number' ? now : Date.now()
  let randSub
  if (typeof randomBytes === 'function') {
    const rb = Buffer.from(randomBytes(2))
    randSub = (rb.readUInt16BE(0) % 999) + 1
  } else {
    randSub = crypto.randomInt(1, 1000)
  }
  const nanos = mod(nowMs, 1000) * 1000000 + randSub
  const ts = `${Math.floor(nowMs / 1000)}.${nanos}`
  const body = encodeReport(buildReport({
    seed: actualSeed,
    ts,
    manufacturer,
    model,
    androidVersion,
    sdkInt,
  }))
  const r = createSeed(randomBytes)
  const path = `${REPORT_PATH}&r=${r}&n=0&l=2&h=0`
  const sender = post || defaultPost

  for (const host of [PRIMARY_HOST, FALLBACK_HOST]) {
    let raw
    try {
      raw = await sender(new URL(`https://${host}${path}`), body)
    } catch (err) {
      if (err && err.code === 'E_ABORT') throw err
      if (host === PRIMARY_HOST) continue
      throw new SzlmDuidError('无法连接设备标识服务，请检查网络后稍后重试')
    }
    const id = decodeId(raw)
    if (!id) {
      throw new SzlmDuidError('取号失败：服务端没有返回有效的设备标识')
    }
    return id
  }
  throw new SzlmDuidError('无法连接设备标识服务，请稍后重试')
}

module.exports = {
  PRIMARY_HOST,
  FALLBACK_HOST,
  REPORT_PATH,
  TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  SzlmDuidError,
  validateDuid,
  parseOfficialIdentity,
  createSeed,
  SzlmFieldCodec,
  buildReport,
  xorBuffer,
  encodeReport,
  decodeId,
  fetchDuid,
  abortAll,
}
