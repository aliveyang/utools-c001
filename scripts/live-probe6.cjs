'use strict'

const signerMod = require('../shared/signer.cjs')
const { requestJson } = require('../shared/http.cjs')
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

async function call(label, host, path, query, opts) {
  const res = await requestJson({ host, path, query, headers: await headers(opts) })
  console.log('---', label, 'http', res.status)
  console.log('headers keys:', Object.keys(res.headers).join(','))
  const sc = res.headers['set-cookie']
  if (sc) console.log('set-cookie names:', (Array.isArray(sc) ? sc : [sc]).map((x) => String(x).split('=')[0]).join(','))
  console.log('json:', JSON.stringify(res.data).slice(0, 1500))
  return res
}

async function main() {
  const index = await call('index old', 'api2.coolapk.com', '/v6/main/indexV8', {
    page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '',
  })
  const sc = index.headers['set-cookie']
  const cookie = sc ? String(Array.isArray(sc) ? sc[0] : sc).split(';')[0] : ''

  await call('reply new api16', 'api2.coolapk.com', '/v6/feed/replyList', {
    id: '75330679', listType: 'lastupdate_desc', page: 1, firstItem: null, lastItem: null,
    discussMode: 1, feedType: 'feed', blockStatus: 0, fromFeedAuthor: 0,
  }, { versionName: '16.7.4', versionCode: '2611261', apiVersion: '16', cookie })

  const detail = await call('detail old', 'api2.coolapk.com', '/v6/feed/detail', { id: '75330679', rid: null })
  const d = (detail.data && detail.data.data) || {}
  const keys = ['id', 'feedType', 'replynum', 'replyRows', 'replyRowsMore', 'topReplyRows', 'replyMeRows', 'message', 'userAction']
  for (const key of keys) {
    const value = d[key]
    if (value === undefined) { console.log('detail.' + key + ': (absent)'); continue }
    if (typeof value === 'string') console.log('detail.' + key + ': string len ' + value.length)
    else if (Array.isArray(value)) console.log('detail.' + key + ': array len ' + value.length)
    else console.log('detail.' + key + ':', JSON.stringify(value).slice(0, 300))
  }
}

main().catch((e) => { console.error('FATAL', e.code || '', e.httpStatus || '', e.message, e.bodySnippet || ''); process.exit(1) })
