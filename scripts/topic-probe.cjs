'use strict'

const signerMod = require('../shared/signer.cjs')
const { requestJson } = require('../shared/http.cjs')
const { extractTopicTabs } = require('../shared/api.cjs')
const C = require('../shared/constants.cjs')

const device = signerMod.createDevice()
const signer = signerMod.createSigner()

async function headers(cookie = '') {
  const h = {
    'User-Agent': device.userAgent,
    'X-Requested-With': C.REQUEST_WITH,
    'X-Sdk-Int': device.sdkInt,
    'X-Sdk-Locale': C.LOCALE,
    'X-App-Id': C.APP_ID,
    'X-App-Token': await signer.getToken(device),
    'X-App-Version': C.VERSION_NAME,
    'X-App-Code': C.VERSION_CODE,
    'X-Api-Version': C.API_VERSION,
    'X-App-Device': device.deviceCode,
    'X-Dark-Mode': '0',
    'X-App-Channel': C.CHANNEL,
    'X-App-Mode': C.MODE,
    'X-App-Supported': C.VERSION_CODE,
    'Content-Type': 'application/x-www-form-urlencoded',
  }
  if (cookie) h.Cookie = cookie
  return h
}

function cookieFrom(headers) {
  const raw = headers && headers['set-cookie']
  if (!raw) return ''
  const first = Array.isArray(raw) ? raw[0] : raw
  return String(first || '').split(';')[0].trim()
}

function shape(data) {
  if (!Array.isArray(data)) return { type: typeof data }
  return {
    len: data.length,
    firstKeys: data[0] ? Object.keys(data[0]).slice(0, 30) : [],
    firstEntityType: data[0] && data[0].entityType,
    firstEntityTemplate: data[0] && data[0].entityTemplate,
    firstEntitiesLen: data[0] && Array.isArray(data[0].entities) ? data[0].entities.length : null,
    firstNested: data[0] && data[0].entities && data[0].entities[0] ? {
      entityType: data[0].entities[0].entityType,
      keys: Object.keys(data[0].entities[0]).slice(0, 20),
      hasEntities: Array.isArray(data[0].entities[0].entities),
      nestedLen: data[0].entities[0].entities ? data[0].entities[0].entities.length : null,
    } : null,
  }
}

async function main() {
  const index = await requestJson({ host: 'api2.coolapk.com', path: '/v6/main/indexV8', query: { page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '' }, headers: await headers() })
  const cookie = cookieFrom(index.headers)
  console.log('cookie name:', cookie ? cookie.split('=')[0] : '(none)')

  const noCookie = await requestJson({ host: 'api.coolapk.com', path: '/v6/page/dataList', query: { url: '/page?url=V11_VERTICAL_TOPIC', title: '话题', page: 1 }, headers: await headers() })
  console.log('topic no-cookie shape:', shape(noCookie.data && noCookie.data.data))
  console.log('topic no-cookie extract:', extractTopicTabs(noCookie.data && noCookie.data.data).length)

  if (cookie) {
    const withCookie = await requestJson({ host: 'api.coolapk.com', path: '/v6/page/dataList', query: { url: '/page?url=V11_VERTICAL_TOPIC', title: '话题', page: 1 }, headers: await headers(cookie) })
    console.log('topic with-cookie shape:', shape(withCookie.data && withCookie.data.data))
    console.log('topic with-cookie extract:', extractTopicTabs(withCookie.data && withCookie.data.data).length)
    console.log('with-cookie message:', withCookie.data && withCookie.data.message)
  }
}

main().catch((error) => {
  console.error('TOPIC PROBE ERROR:', error.code || '', error.httpStatus || '', error.message)
  if (error.bodySnippet) console.error('BODY:', error.bodySnippet)
  process.exit(1)
})
