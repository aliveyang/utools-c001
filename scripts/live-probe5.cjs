'use strict'

const signerMod = require('../shared/signer.cjs')
const { requestJson, request } = require('../shared/http.cjs')
const C = require('../shared/constants.cjs')

const device = signerMod.createDevice()
const signer = signerMod.createSigner()

function ua(versionName, versionCode) {
  return 'Dalvik/2.1.0 (Linux; U; Android ' + device.androidVersion + '; ' + device.model + ' ' + device.buildNumber + ') ' +
    '(#Build; ' + device.brand + '; ' + device.model + '; ' + device.buildNumber + '; ' + device.androidVersion + ') ' +
    '+CoolMarket/' + versionName + '-' + versionCode + '-universal'
}

async function headers({ versionName = C.VERSION_NAME, versionCode = C.VERSION_CODE, apiVersion = C.API_VERSION, cookie = '' } = {}) {
  const h = {
    'User-Agent': ua(versionName, versionCode),
    'X-Requested-With': C.REQUEST_WITH,
    'X-Sdk-Int': device.sdkInt,
    'X-Sdk-Locale': C.LOCALE,
    'X-App-Id': C.APP_ID,
    'X-App-Token': await signer.getToken(device),
    'X-App-Version': versionName,
    'X-App-Code': versionCode,
    'X-Api-Version': apiVersion,
    'X-App-Device': device.deviceCode,
    'X-Dark-Mode': '0',
    'X-App-Channel': C.CHANNEL,
    'X-App-Mode': C.MODE,
    'X-App-Supported': versionCode,
    'Content-Type': 'application/x-www-form-urlencoded',
  }
  if (cookie) h.Cookie = cookie
  return h
}

function cookieFromHeaders(h) {
  const raw = h && h['set-cookie']
  if (!raw) return ''
  const first = Array.isArray(raw) ? raw[0] : raw
  return String(first || '').split(';')[0].trim()
}

async function call(label, host, path, query, opts) {
  try {
    const res = await requestJson({ host, path, query, headers: await headers(opts) })
    const d = res.data || {}
    console.log(label, '=>', {
      http: res.status,
      status: d.status,
      message: d.message || '',
      dataLen: Array.isArray(d.data) ? d.data.length : null,
      setCookie: cookieFromHeaders(res.headers).split('=')[0] || '',
    })
    return { res, cookie: cookieFromHeaders(res.headers) }
  } catch (e) {
    console.log(label, '=> ERR', { code: e.code, http: e.httpStatus, retryable: e.retryable, message: e.message, body: e.bodySnippet || '' })
    return { error: e }
  }
}

async function main() {
  const index = await call('index old', 'api2.coolapk.com', '/v6/main/indexV8', {
    page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '',
  })
  const cookie = index.cookie
  console.log('captured cookie name:', cookie ? cookie.split('=')[0] : '(none)')

  await call('reply old no-cookie', 'api2.coolapk.com', '/v6/feed/replyList', {
    id: '75330679', listType: 'lastupdate_desc', page: 1, firstItem: null, lastItem: null,
    discussMode: 1, feedType: 'feed', blockStatus: 0, fromFeedAuthor: 0,
  })
  if (cookie) {
    await call('reply old + cookie', 'api2.coolapk.com', '/v6/feed/replyList', {
      id: '75330679', listType: 'lastupdate_desc', page: 1, firstItem: null, lastItem: null,
      discussMode: 1, feedType: 'feed', blockStatus: 0, fromFeedAuthor: 0,
    }, { cookie })
  }

  await call('index new', 'api2.coolapk.com', '/v6/main/indexV8', {
    page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '',
  }, { versionName: '16.7.4', versionCode: '2611261' })

  for (const apiVersion of ['13', '14', '15', '16']) {
    await call('reply new api' + apiVersion, 'api2.coolapk.com', '/v6/feed/replyList', {
      id: '75330679', listType: 'lastupdate_desc', page: 1, firstItem: null, lastItem: null,
      discussMode: 1, feedType: 'feed', blockStatus: 0, fromFeedAuthor: 0,
    }, { versionName: '16.7.4', versionCode: '2611261', apiVersion, cookie })
  }

  await call('detail old', 'api2.coolapk.com', '/v6/feed/detail', { id: '75330679', rid: null })
  await call('detail new', 'api2.coolapk.com', '/v6/feed/detail', { id: '75330679', rid: null }, { versionName: '16.7.4', versionCode: '2611261' })
}

main().catch((e) => { console.error('FATAL', e); process.exit(1) })
