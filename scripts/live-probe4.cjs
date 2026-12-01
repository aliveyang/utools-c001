'use strict'

const signerMod = require('../shared/signer.cjs')
const { requestJson } = require('../shared/http.cjs')
const C = require('../shared/constants.cjs')

const device = signerMod.createDevice()
const signer = signerMod.createSigner()

async function baseHeaders(versionName = C.VERSION_NAME, versionCode = C.VERSION_CODE, apiVersion = C.API_VERSION) {
  const ua = 'Dalvik/2.1.0 (Linux; U; Android ' + device.androidVersion + '; ' + device.model + ' ' + device.buildNumber + ') ' +
    '(#Build; ' + device.brand + '; ' + device.model + '; ' + device.buildNumber + '; ' + device.androidVersion + ') ' +
    '+CoolMarket/' + versionName + '-' + versionCode + '-universal'
  return {
    'User-Agent': ua,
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
}

async function req(host, path, query, headers) {
  const res = await requestJson({ host, path, query, headers: headers || await baseHeaders() })
  return res.data || {}
}

async function main() {
  const detail = await req('api.coolapk.com', '/v6/apk/detail', { id: 'com.coolapk.market', installed: 1 })
  const d = detail.data || {}
  console.log('market detail:', {
    status: detail.status,
    message: detail.message || '',
    title: d.title,
    apkname: d.apkname,
    apkversionname: d.apkversionname,
    apkversioncode: d.apkversioncode,
    apksize: d.apksize,
  })

  const versionName = d.apkversionname || C.VERSION_NAME
  const versionCode = String(d.apkversioncode || C.VERSION_CODE)
  for (const apiVersion of ['13', '14']) {
    const headers = await baseHeaders(versionName, versionCode, apiVersion)
    const res = await req('api2.coolapk.com', '/v6/feed/replyList', {
      id: '75330679', listType: 'lastupdate_desc', page: 1, firstItem: null, lastItem: null,
      discussMode: 1, feedType: 'feed', blockStatus: 0, fromFeedAuthor: 0,
    }, headers)
    console.log('reply with', { versionName, versionCode, apiVersion }, '=>', {
      status: res.status, message: res.message || '', dataLen: Array.isArray(res.data) ? res.data.length : null,
    })
    if (Array.isArray(res.data) && res.data.length) break
  }
}

main().catch((error) => {
  console.error('PROBE4 ERROR:', error.code || '', error.httpStatus || '', error.message)
  if (error.bodySnippet) console.error('BODY:', error.bodySnippet)
  process.exit(1)
})
