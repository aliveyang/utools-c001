'use strict'

// 只读接口探针：仅用于开发期核对端点与响应结构，不输出 token/请求头/正文。
// 使用：node scripts/live-probe.cjs

const signerMod = require('../shared/signer.cjs')
const { requestJson } = require('../shared/http.cjs')
const { extractTopicTabs, extractProductTabs } = require('../shared/api.cjs')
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

function summarizeFeed(feed) {
  if (!feed) return null
  return {
    id: feed.id,
    uid: feed.uid,
    feedType: feed.feedType,
    messageLen: typeof feed.message === 'string' ? feed.message.length : 0,
    pic: feed.pic ? 1 : 0,
    picArr: Array.isArray(feed.picArr) ? feed.picArr.length : 0,
    likenum: feed.likenum,
    replynum: feed.replynum,
    dateline: feed.dateline,
    userAction: feed.userAction,
  }
}

async function main() {
  const index = await req('api2.coolapk.com', '/v6/main/indexV8', {
    page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '',
  })
  console.log('indexV8:', Array.isArray(index.data) ? index.data.length : 0, 'items')
  console.log('top entity types:', (index.data || []).slice(0, 6).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(', '))
  const feed = findFeed(index.data)
  console.log('first feed:', summarizeFeed(feed))
  if (!feed) return

  const detail = await req('api2.coolapk.com', '/v6/feed/detail', { id: feed.id, rid: null })
  const d = detail.data || {}
  console.log('detail keys:', Object.keys(d).slice(0, 40).join(','))
  console.log('detail summary:', summarizeFeed(d), 'feedType:', d.feedType)

  const replies = await req('api2.coolapk.com', '/v6/feed/replyList', {
    id: feed.id, listType: '', page: 1, firstItem: null, lastItem: null,
    discussMode: 1, feedType: d.feedType || 'feed', blockStatus: 0, fromFeedAuthor: 0,
  })
  const r0 = (replies.data || [])[0]
  console.log('replies:', Array.isArray(replies.data) ? replies.data.length : 0, 'first keys:', r0 ? Object.keys(r0).slice(0, 30).join(',') : '-')
  if (r0) console.log('reply summary:', { id: r0.id, uid: r0.uid, replynum: r0.replynum, replyRows: Array.isArray(r0.replyRows) ? r0.replyRows.length : 0, likenum: r0.likenum })

  const rank = await req('api.coolapk.com', '/v6/page/dataList', { url: '/page?url=V9_HOME_TAB_RANKING', title: '热榜', page: 1, lastItem: null })
  console.log('rank:', Array.isArray(rank.data) ? rank.data.length : 0, 'types:', (rank.data || []).slice(0, 5).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(', '))

  const topicRes = await req('api.coolapk.com', '/v6/page/dataList', { url: '/page?url=V11_VERTICAL_TOPIC', title: '话题', page: 1, lastItem: null })
  const topicTabs = extractTopicTabs(topicRes.data)
  console.log('topic tabs:', topicTabs.length, topicTabs.slice(0, 8).map((x) => x.title).join('|'))

  const productRes = await req('api.coolapk.com', '/v6/product/categoryList')
  const productTabs = extractProductTabs(productRes.data)
  console.log('product tabs:', productTabs.length, productTabs.slice(0, 8).map((x) => x.title).join('|'))

  const search = await req('api.coolapk.com', '/v6/search', {
    type: 'feed', feedType: '', sort: '', searchValue: '酷安', pageType: null, pageParam: null, page: 1, lastItem: null, showAnonymous: -1,
  })
  console.log('search feed:', Array.isArray(search.data) ? search.data.length : 0, 'types:', (search.data || []).slice(0, 4).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(', '))

  const user = await req('api.coolapk.com', '/v6/user/space', { uid: feed.uid })
  console.log('user space keys:', user.data ? Object.keys(user.data).slice(0, 25).join(',') : '-')

  const apkSearch = await req('api.coolapk.com', '/v6/search', {
    type: 'apk', feedType: '', sort: '', searchValue: '微信', pageType: null, pageParam: null, page: 1, lastItem: null, showAnonymous: -1,
  })
  const apkItem = (apkSearch.data || []).find((x) => x.id && (x.entityType === 'apk' || x.title))
  console.log('apk search:', Array.isArray(apkSearch.data) ? apkSearch.data.length : 0, 'first:', apkItem ? { id: apkItem.id, entityType: apkItem.entityType, title: apkItem.title } : '-')
  if (apkItem && /^[0-9]+$/.test(String(apkItem.id))) {
    const apk = await req('api.coolapk.com', '/v6/apk/detail', { id: apkItem.id, installed: 1 })
    console.log('apk detail keys:', apk.data ? Object.keys(apk.data).slice(0, 25).join(',') : '-')
  }

  const pics = await req('api.coolapk.com', '/v6/picture/list', { tag: '', type: 'recommend', showDefault: 0, page: 1, lastItem: null })
  console.log('picture list:', Array.isArray(pics.data) ? pics.data.length : 0)
}

main().catch((error) => {
  console.error('PROBE ERROR:', error.code || '', error.httpStatus || '', error.message)
  if (error.bodySnippet) console.error('BODY:', error.bodySnippet)
  process.exit(1)
})
