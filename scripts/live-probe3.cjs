'use strict'

const signerMod = require('../shared/signer.cjs')
const { requestJson } = require('../shared/http.cjs')
const C = require('../shared/constants.cjs')

const device = signerMod.createDevice()
const signer = signerMod.createSigner()

async function headers() {
  return {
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
}

async function req(host, path, query) {
  const res = await requestJson({ host, path, query, headers: await headers() })
  return res.data || {}
}

async function tryReplies(label, feed, extra = {}) {
  const res = await req('api2.coolapk.com', '/v6/feed/replyList', {
    id: feed.id,
    listType: 'lastupdate_desc',
    page: 1,
    firstItem: null,
    lastItem: null,
    discussMode: 1,
    feedType: feed.feedType || 'feed',
    blockStatus: 0,
    fromFeedAuthor: 0,
    ...extra,
  })
  console.log(label, {
    status: res.status,
    message: res.message || '',
    messageStatus: res.messageStatus,
    dataLen: Array.isArray(res.data) ? res.data.length : null,
    firstKeys: res.data && res.data[0] ? Object.keys(res.data[0]).slice(0, 12).join(',') : '-',
  })
}

async function main() {
  const search = await req('api.coolapk.com', '/v6/search', {
    type: 'feed', feedType: '', sort: '', searchValue: '酷安', pageType: null, pageParam: null, page: 1, lastItem: null, showAnonymous: -1,
  })
  const feed = (search.data || []).find((x) => x.entityType === 'feed' && x.id && x.uid)
  console.log('normal feed:', {
    id: feed && feed.id,
    uid: feed && feed.uid,
    feedType: feed && feed.feedType,
    replynum: feed && feed.replynum,
    messageLen: feed && typeof feed.message === 'string' ? feed.message.length : 0,
  })

  if (feed) {
    await tryReplies('normal lastupdate_desc discuss1', feed)
    await tryReplies('normal lastupdate_desc discuss0', feed, { discussMode: 0 })
    await tryReplies('normal popular', feed, { listType: 'popular' })
    await tryReplies('normal empty lastItem string', feed, { lastItem: '' })
  }

  const index = await req('api2.coolapk.com', '/v6/main/indexV8', {
    page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '',
  })
  function findFeed(node, depth = 0) {
    if (!node || depth > 8) return null
    if (Array.isArray(node)) {
      for (const item of node) {
        const found = findFeed(item, depth + 1)
        if (found) return found
      }
      return null
    }
    if (typeof node !== 'object') return null
    if (node.entityType === 'feed' && node.id && node.uid) return node
    for (const value of Object.values(node)) {
      const found = findFeed(value, depth + 1)
      if (found) return found
    }
    return null
  }
  const article = findFeed(index.data)
  console.log('article feed:', { id: article.id, feedType: article.feedType, replynum: article.replynum })
  await tryReplies('article lastupdate_desc', article)
  await tryReplies('article favorite', article, { listType: 'favorite' })
}

main().catch((error) => {
  console.error('PROBE3 ERROR:', error.code || '', error.httpStatus || '', error.message)
  if (error.bodySnippet) console.error('BODY:', error.bodySnippet)
  process.exit(1)
})
