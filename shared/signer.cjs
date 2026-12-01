'use strict'

const crypto = require('node:crypto')
const bcrypt = require('bcryptjs')
const {
  APP_ID,
  APP_LABEL,
  VERSION_NAME,
  VERSION_CODE,
  MODE,
} = require('./constants.cjs')

const MANUFACTURERS = [
  'Samsung', 'Google', 'Huawei', 'Xiaomi', 'OnePlus', 'Sony', 'LG',
  'Motorola', 'HTC', 'Nokia', 'Lenovo', 'Asus', 'ZTE', 'Alcatel',
  'OPPO', 'Vivo', 'Realme',
]

const BRANDS = [
  'Samsung', 'Google', 'Huawei', 'Xiaomi', 'Redmi', 'OnePlus', 'Sony',
  'LG', 'Motorola', 'HTC', 'Nokia', 'Lenovo', 'Asus', 'ZTE', 'Alcatel',
  'OPPO', 'Vivo', 'Realme',
]

const MODELS = [
  'SM-S9180', 'Pixel 7', 'Pixel 8', 'ALN-AL00', '2201123C', 'M2012K11AC',
  'PGZ110', 'LE2120', 'XQ-CT72', 'LM-G900N', 'XT2201-2', 'HTC U23 pro',
  'Nokia X30', 'Lenovo L71091', 'ASUS_AI2201', 'ZTE A2023P', 'PHT110',
  'PDEM10', 'RMX3366', 'V2183A', 'PGT-AN10',
]

const ANDROID_VERSIONS = [
  '5.0.1', '6.0', '7.0', '7.1.1', '8.0.0', '8.1.0',
  '9', '10', '11', '12', '13', '14',
]

function randomInt(rand, min, max) {
  return Math.floor(rand() * (max - min + 1)) + min
}

function pick(rand, list) {
  return list[randomInt(rand, 0, list.length - 1)]
}

function randHex(rand, n) {
  let out = ''
  for (let i = 0; i < n; i++) out += randomInt(rand, 0, 255).toString(16)
  return out
}

function randomMac(rand) {
  const parts = []
  for (let i = 0; i < 6; i++) {
    parts.push(randomInt(rand, 0, 255).toString(16).padStart(2, '0'))
  }
  return parts.join(':').toUpperCase()
}

function md5hex(value) {
  return crypto.createHash('md5').update(String(value), 'utf8').digest('hex')
}

function base64Raw(value) {
  return Buffer.from(String(value), 'utf8').toString('base64').replace(/=+$/g, '')
}

// 与 Android java.lang.Float.toString 对齐：取能唯一还原 float32 的最短十进制。
function javaFloatToString(value) {
  const f = Math.fround(value)
  if (!Number.isFinite(f)) return String(f)
  if (f === 0) return Object.is(f, -0) ? '-0.0' : '0.0'

  const abs = Math.abs(f)
  if (abs >= 1e-3 && abs < 1e7) {
    for (let p = 1; p <= 9; p++) {
      const s = f.toPrecision(p)
      if (Math.fround(Number(s)) === f) {
        if (s.includes('e') || s.includes('E')) break
        return s.includes('.') ? s : `${s}.0`
      }
    }
  }

  for (let p = 1; p <= 9; p++) {
    const s = f.toExponential(p - 1)
    if (Math.fround(Number(s)) === f) {
      let [mantissa, exp] = s.split('e')
      if (!mantissa.includes('.')) mantissa += '.0'
      return `${mantissa}E${String(Number(exp))}`
    }
  }
  return String(f)
}

function deviceTimestamp(nowMs) {
  return javaFloatToString(Math.fround(Math.fround(nowMs) / 1000))
}

function buildUserAgent(params, versionName = VERSION_NAME, versionCode = VERSION_CODE) {
  const { androidVersion, model, buildNumber, brand } = params
  return 'Dalvik/2.1.0 (Linux; U; Android ' + androidVersion + '; ' + model + ' ' + buildNumber + ') ' +
    '(#Build; ' + brand + '; ' + model + '; ' + buildNumber + '; ' + androidVersion + ') ' +
    '+CoolMarket/' + versionName + '-' + versionCode + '-' + MODE
}

function buildDeviceParams(rand = Math.random) {
  const manufacturer = pick(rand, MANUFACTURERS)
  const brand = pick(rand, BRANDS)
  const model = pick(rand, MODELS)
  const buildNumber = randHex(rand, 16)
  const sdkInt = String(randomInt(rand, 21, 33))
  const androidVersion = pick(rand, ANDROID_VERSIONS)
  const mac = randomMac(rand)
  const szlmId = randHex(rand, 16)
  const params = { manufacturer, brand, model, buildNumber, sdkInt, androidVersion, mac, szlmId }
  params.userAgent = buildUserAgent(params)
  return params
}

function buildDeviceCode(params) {
  const info = [
    params.szlmId, '', '', params.mac,
    params.manufacturer, params.brand, params.model, params.buildNumber, 'null',
  ].join('; ')
  return Buffer.from(info, 'utf8')
    .toString('base64')
    .split('')
    .reverse()
    .join('')
    .replace(/[=\r\n]/g, '')
}

function buildTokenParts(deviceCode, nowMs) {
  const ts = deviceTimestamp(nowMs)
  const b64ts = base64Raw(ts)
  const md5ts = md5hex(ts)
  const md5dev = md5hex(deviceCode)
  const plain = APP_LABEL + '?' + md5ts + '$' + md5dev + '&' + APP_ID
  const b64plain = base64Raw(plain)
  const md5b64 = md5hex(b64plain)
  const md5plain = md5hex(plain)
  const salt = (('$2a$10$' + b64ts + '/' + md5plain).slice(0, 31) + 'u').slice(0, 29)
  return { ts, b64ts, md5ts, md5dev, md5b64, md5plain, salt }
}

async function buildAppToken(deviceCode, nowMs) {
  const parts = buildTokenParts(deviceCode, nowMs)
  const hash = await bcrypt.hash(parts.md5b64, parts.salt)
  const hash2y = '$2y' + hash.slice(3)
  return 'v2' + Buffer.from(hash2y, 'utf8').toString('base64').replace(/=+$/g, '')
}

function createDevice(rand = Math.random, nowMs = Date.now()) {
  const params = buildDeviceParams(rand)
  return {
    ...params,
    deviceCode: buildDeviceCode(params),
    installTime: String(nowMs),
    identityMode: 'generated',
  }
}

function applyDeviceIdentity(device, { mode, value } = {}) {
  if (mode !== 'szlm' && mode !== 'deviceCode') {
    throw Object.assign(new Error('不支持的设备标识类型'), { code: 'E_ARG' })
  }
  if (typeof value !== 'string' || !value || value.length > 512 || /[\s\x00-\x1f\x7f]/.test(value)) {
    throw Object.assign(new Error('设备标识格式不合法'), { code: 'E_ARG' })
  }
  const next = { ...(device || createDevice()) }
  if (mode === 'szlm') {
    next.szlmId = value
    next.deviceCode = buildDeviceCode(next)
    next.identityMode = 'custom-szlm'
  } else {
    next.deviceCode = value
    next.identityMode = 'custom-device'
  }
  return next
}

function createSigner({ tokenTtlMs = 30000 } = {}) {
  let cache = null
  let inflight = null
  let inflightDevice = ''
  let generation = 0

  async function getToken(device) {
    const now = Date.now()
    const code = device && device.deviceCode ? String(device.deviceCode) : ''
    if (cache && cache.deviceCode === code && cache.expiresAt > now) {
      return cache.token
    }
    if (inflight && inflightDevice === code) {
      return inflight
    }

    const currentGen = generation
    const task = buildAppToken(code, now).then((token) => {
      if (currentGen === generation && inflightDevice === code) {
        cache = { deviceCode: code, token, expiresAt: Date.now() + tokenTtlMs }
      }
      return token
    }).finally(() => {
      if (inflight === task) {
        inflight = null
        inflightDevice = ''
      }
    })

    inflight = task
    inflightDevice = code
    return task
  }

  function clear() {
    generation += 1
    cache = null
    inflight = null
    inflightDevice = ''
  }

  return { getToken, clear }
}

module.exports = {
  MANUFACTURERS,
  BRANDS,
  MODELS,
  ANDROID_VERSIONS,
  randomInt,
  pick,
  randHex,
  randomMac,
  md5hex,
  base64Raw,
  javaFloatToString,
  deviceTimestamp,
  buildUserAgent,
  buildDeviceParams,
  buildDeviceCode,
  buildTokenParts,
  buildAppToken,
  createDevice,
  applyDeviceIdentity,
  createSigner,
}
