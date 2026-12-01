'use strict'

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

function pick(obj, keys) {
  const out = {}
  for (const key of keys) {
    const value = obj ? obj[key] : undefined
    if (value === undefined) continue
    out[key] = typeof value === 'string' && value.length > 80 ? `<string:${value.length}>` : value
  }
  return out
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

async function main() {
  const index = await req('api2.coolapk.com', '/v6/main/indexV8', {
    page: 1, firstLaunch: 1, installTime: String(Date.now()), firstItem: null, lastItem: null, ids: '',
  })
  const feed = findFeed(index.data)
  console.log('feed selected:', pick(feed, ['id', 'uid', 'username', 'userAvatar', 'userInfo', 'feedType', 'entityType', 'title', 'message_title', 'message', 'pic', 'picArr', 'likenum', 'replynum', 'forwardnum', 'favnum', 'dateline', 'deviceTitle', 'isFollow', 'userAction', 'targetRow', 'relationRows']))

  for (const [listType, fromFeedAuthor] of [['lastupdate_desc', 0], ['', 1], ['popular', 0]]) {
    const replies = await req('api2.coolapk.com', '/v6/feed/replyList', {
      id: feed.id, listType, page: 1, firstItem: null, lastItem: null,
      discussMode: 1, feedType: feed.feedType || 'feed', blockStatus: 0, fromFeedAuthor,
    })
    console.log('replies', listType || '(empty)', 'fromAuthor', fromFeedAuthor, '=>', Array.isArray(replies.data) ? replies.data.length : 0)
  }

  const rank = await req('api.coolapk.com', '/v6/page/dataList', { url: '/page?url=V9_HOME_TAB_RANKING', title: '热榜', page: 1, lastItem: null })
  const rankFirst = (rank.data || [])[0]
  console.log('rank first keys:', rankFirst ? Object.keys(rankFirst).slice(0, 30).join(',') : '-')
  console.log('rank first pick:', pick(rankFirst, ['id', 'entityType', 'entityTemplate', 'title', 'url', 'entities', 'tabList', 'targetRow']))
  console.log('rank feeds found:', (rank.data || []).map((x) => findFeed(x) ? 1 : 0).reduce((a, b) => a + b, 0))

  const topicRes = await req('api.coolapk.com', '/v6/page/dataList', { url: '/page?url=V11_VERTICAL_TOPIC', title: '话题', page: 1, lastItem: null })
  const topicTabs = extractTopicTabs(topicRes.data)
  console.log('topic first tab:', topicTabs[0])
  if (topicTabs[0]) {
    const tf = await req('api.coolapk.com', '/v6/page/dataList', { url: topicTabs[0].url, title: topicTabs[0].title, page: 1, lastItem: null })
    console.log('topic feed:', Array.isArray(tf.data) ? tf.data.length : 0, 'types:', (tf.data || []).slice(0, 4).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(','))
  }

  const productRes = await req('api.coolapk.com', '/v6/product/categoryList')
  const productTabs = extractProductTabs(productRes.data)
  console.log('product first tab:', productTabs[0])
  if (productTabs[0]) {
    const pf = await req('api.coolapk.com', '/v6/page/dataList', { url: productTabs[0].url, title: productTabs[0].title, page: 1, lastItem: null })
    console.log('product feed:', Array.isArray(pf.data) ? pf.data.length : 0, 'types:', (pf.data || []).slice(0, 4).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(','))
  }

  const apkSearch = await req('api.coolapk.com', '/v6/search', {
    type: 'apk', feedType: '', sort: '', searchValue: '微信', pageType: null, pageParam: null, page: 1, lastItem: null, showAnonymous: -1,
  })
  const apkItem = (apkSearch.data || []).find((x) => x.entityType === 'apk')
  console.log('apk item pick:', pick(apkItem, ['id', 'title', 'logo', 'apkname', 'apkversionname', 'apkversioncode', 'apksize', 'url', 'entityType']))
  if (apkItem) {
    const comments = await req('api.coolapk.com', '/v6/page/dataList', {
      url: '/page?url=/feed/apkCommentList?id=' + apkItem.id, title: '最近回复', page: 1, lastItem: null,
    })
    console.log('apk comments:', Array.isArray(comments.data) ? comments.data.length : 0, 'types:', (comments.data || []).slice(0, 4).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(','))
  }

  const user = await req('api.coolapk.com', '/v6/user/space', { uid: feed.uid })
  console.log('user space pick:', pick(user.data, ['uid', 'username', 'displayUsername', 'userAvatar', 'avatar', 'cover', 'bio', 'fans', 'follow', 'feed', 'isFollow', 'level', 'experience']))

  const userFeeds = await req('api.coolapk.com', '/v6/user/feedList', { showAnonymous: 0, isIncludeTop: 1, showDoing: 0, uid: feed.uid, page: 1, lastItem: null })
  console.log('user feeds:', Array.isArray(userFeeds.data) ? userFeeds.data.length : 0, 'types:', (userFeeds.data || []).slice(0, 4).map((x) => x.entityType + '/' + (x.entityTemplate || '')).join(','))

  const userSearch = await req('api.coolapk.com', '/v6/search', {
    type: 'user', feedType: '', sort: '', searchValue: '酷安', pageType: null, pageParam: null, page: 1, lastItem: null, showAnonymous: -1,
  })
  console.log('user search:', Array.isArray(userSearch.data) ? userSearch.data.length : 0, 'first:', pick((userSearch.data || [])[0], ['uid', 'username', 'userAvatar', 'entityType', 'title']))

  const topicSearch = await req('api.coolapk.com', '/v6/search', {
    type: 'feedTopic', feedType: '', sort: '', searchValue: '手机', pageType: null, pageParam: null, page: 1, lastItem: null, showAnonymous: -1,
  })
  console.log('topic search:', Array.isArray(topicSearch.data) ? topicSearch.data.length : 0, 'first:', pick((topicSearch.data || [])[0], ['id', 'title', 'url', 'entityType', 'logo', 'tpic']))
}

main().catch((error) => {
  console.error('PROBE2 ERROR:', error.code || '', error.httpStatus || '', error.message)
  if (error.bodySnippet) console.error('BODY:', error.bodySnippet)
  process.exit(1)
})
