'use strict'

const crypto = require('node:crypto')
const { requestJson } = require('./http.cjs')
const { applyDeviceIdentity } = require('./signer.cjs')
const {
  APP_ID,
  CHANNEL,
  MODE,
  REQUEST_WITH,
  LOCALE,
  VERSION_NAME,
  VERSION_CODE,
  API_VERSION,
  REPLY_VERSION_NAME,
  REPLY_VERSION_CODE,
  REPLY_API_VERSION,
} = require('./constants.cjs')

function normalizeTabs(list) {
  const out = []
  const seen = new Set()
  for (const item of list || []) {
    if (!item || !item.url || !item.title) continue
    const key = String(item.url) + '|' + String(item.title)
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ url: String(item.url), title: String(item.title) })
  }
  return out
}

function extractTopicTabs(data) {
  const first = Array.isArray(data) ? data[0] : null
  const nested = first && Array.isArray(first.entities) ? first.entities : []
  const candidates = []
  for (const item of nested) {
    if (item && Array.isArray(item.entities)) candidates.push(...item.entities)
    else candidates.push(item)
  }
  return normalizeTabs(candidates)
}

function extractProductTabs(data) {
  return normalizeTabs(Array.isArray(data) ? data : [])
}

function rememberTabs(map, key, tabs) {
  if (!Array.isArray(tabs) || !tabs.length) return
  map.set(key, tabs)
  if (map.size > 50) map.delete(map.keys().next().value)
}

const IGNORED_COOKIE_KEYS = new Set(['uid', 'username', 'token'])
const MAX_PAGE_LINKS = 500

function isSafeInternalPageUrl(raw) {
  if (typeof raw !== 'string') return false
  const value = raw.trim()
  if (!value || value.length > 512) return false
  if (!value.startsWith('/page?') && !value.startsWith('#/')) return false
  if (/https?:\/\//i.test(value) || value.includes('//') || value.includes('..')) return false
  if (/[\r\n\t\x00-\x1f]/.test(value)) return false
  return true
}

function createApi({ store, signer }) {
  let topicTabCache = null
  let productTabCache = null
  let sessid = ''
  // 详情页已经返回 tabList；讨论翻页时复用它，避免每页重复拉详情。
  const topicDetailTabs = new Map()
  const productDetailTabs = new Map()
  // 仅允许渲染层按签发短 key 打开响应中出现过的站内动态页，禁止透传任意 URL。
  const pageLinks = new Map()

  function rememberPageLink(key, entry) {
    if (pageLinks.has(key)) pageLinks.delete(key)
    pageLinks.set(key, entry)
    while (pageLinks.size > MAX_PAGE_LINKS) {
      const oldest = pageLinks.keys().next().value
      if (oldest === undefined) break
      pageLinks.delete(oldest)
    }
  }

  function registerPageLinks(node, depth = 0) {
    if (!node || depth > 6 || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const item of node) registerPageLinks(item, depth + 1)
      return
    }
    if (typeof node.url === 'string' && isSafeInternalPageUrl(node.url)) {
      const url = node.url.trim()
      const key = 'p:' + crypto.createHash('sha256').update(url).digest('hex').slice(0, 12)
      rememberPageLink(key, { url, title: String(node.title || '') })
      node._pageKey = key
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === 'object') {
        registerPageLinks(value, depth + 1)
      }
    }
  }

  function captureSetCookie(headers) {
    const raw = headers && headers['set-cookie']
    if (!raw) return
    const first = Array.isArray(raw) ? raw[0] : raw
    if (!first) return
    const pair = String(first).split(';')[0].trim()
    const eq = pair.indexOf('=')
    if (eq <= 0) return
    const name = pair.slice(0, eq)
    if (IGNORED_COOKIE_KEYS.has(name)) return
    sessid = pair
  }

  async function buildHeaders(device, { replyCompat = false } = {}) {
    const token = await signer.getToken(device)
    const versionName = replyCompat ? REPLY_VERSION_NAME : VERSION_NAME
    const versionCode = replyCompat ? REPLY_VERSION_CODE : VERSION_CODE
    const apiVersion = replyCompat ? REPLY_API_VERSION : API_VERSION
    const userAgent = replyCompat
      ? String(device.userAgent || '').replace(
        /\+CoolMarket\/\S+/,
        '+CoolMarket/' + versionName + '-' + versionCode + '-' + MODE,
      )
      : device.userAgent
    const headers = {
      'User-Agent': userAgent,
      'X-Requested-With': REQUEST_WITH,
      'X-Sdk-Int': device.sdkInt,
      'X-Sdk-Locale': LOCALE,
      'X-App-Id': APP_ID,
      'X-App-Token': token,
      'X-App-Version': versionName,
      'X-App-Code': versionCode,
      'X-Api-Version': apiVersion,
      'X-App-Device': device.deviceCode,
      'X-Dark-Mode': '0',
      'X-App-Channel': CHANNEL,
      'X-App-Mode': MODE,
      'X-App-Supported': versionCode,
      'Content-Type': 'application/x-www-form-urlencoded',
    }
    if (sessid) headers.Cookie = sessid
    return headers
  }

  async function apiRequest({
    host = 'api.coolapk.com',
    path,
    method = 'GET',
    query,
    form,
    redirect = 'follow',
    timeout,
    replyCompat = false,
  }) {
    const device = store.loadDevice()
    const headers = await buildHeaders(device, { replyCompat })
    const res = await requestJson({ host, path, method, query, form, redirect, timeout, headers })
    captureSetCookie(res.headers)
    if (res.data && res.data.data !== undefined) {
      registerPageLinks(res.data.data)
    }
    return res.data
  }

  function meta() {
    const device = store.loadDevice()
    return {
      version: VERSION_NAME,
      identityMode: device && device.identityMode ? device.identityMode : 'generated',
    }
  }

  function homeFeed({ tab = 'top', page = 1, firstItem = null, lastItem = null, firstLaunch = 1 } = {}) {
    if (tab === 'top') {
      return apiRequest({
        host: 'api2.coolapk.com',
        path: '/v6/main/indexV8',
        query: {
          page,
          firstLaunch,
          installTime: store.getInstallTime(),
          firstItem,
          lastItem,
          ids: '',
        },
      })
    }

    const presets = {
      rank: { url: '/page?url=V9_HOME_TAB_RANKING', title: '热榜' },
      coolPic: { url: '/page?url=V11_FIND_COOLPIC', title: '酷图' },
    }
    const preset = presets[tab]
    if (!preset) throw Object.assign(new Error('未知首页 Tab: ' + tab), { code: 'E_TAB' })

    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: preset.url, title: preset.title, subTitle: null, lastItem, page },
    })
  }

  async function loadTopicTabs() {
    if (!topicTabCache || !topicTabCache.length) {
      const data = await apiRequest({
        path: '/v6/page/dataList',
        query: { url: '/page?url=V11_VERTICAL_TOPIC', title: '话题', page: 1 },
      })
      topicTabCache = extractTopicTabs(data && data.data)
    }
    return topicTabCache
  }

  async function topicTabs() {
    const tabs = await loadTopicTabs()
    return tabs.map((tab, index) => ({ key: 'topic:' + index, title: tab.title }))
  }

  async function loadProductTabs() {
    if (!productTabCache || !productTabCache.length) {
      const data = await apiRequest({ path: '/v6/product/categoryList' })
      productTabCache = extractProductTabs(data && data.data)
    }
    return productTabCache
  }

  async function productCategories() {
    const tabs = await loadProductTabs()
    return tabs.map((tab, index) => ({ key: 'product:' + index, title: tab.title }))
  }

  async function topicFeed({ preset, key, page = 1, lastItem = null } = {}) {
    const source = preset === 'product' ? await loadProductTabs() : await loadTopicTabs()
    const index = Number(String(key || '').split(':')[1])
    const tab = Number.isInteger(index) ? source[index] : null
    if (!tab) throw Object.assign(new Error('Tab 不存在: ' + key), { code: 'E_TAB' })
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: tab.url, title: tab.title, subTitle: null, lastItem, page },
    })
  }

  function feedDetail({ id, rid = null } = {}) {
    return apiRequest({
      host: 'api2.coolapk.com',
      path: '/v6/feed/detail',
      query: { id, rid },
    })
  }

  function feedReplies({ id, listType = '', page = 1, firstItem = null, lastItem = null, discussMode = 1, feedType = 'feed', blockStatus = 0, fromFeedAuthor = 0 } = {}) {
    return apiRequest({
      host: 'api2.coolapk.com',
      path: '/v6/feed/replyList',
      query: { id, listType, page, firstItem, lastItem, discussMode, feedType, blockStatus, fromFeedAuthor },
      replyCompat: true,
    })
  }

  function reply2Reply({ id, page = 1, lastItem = null } = {}) {
    return apiRequest({
      path: '/v6/feed/replyList',
      query: {
        listType: '',
        discussMode: 0,
        feedType: 'feed_reply',
        blockStatus: 0,
        fromFeedAuthor: 0,
        id,
        page,
        lastItem,
      },
      replyCompat: true,
    })
  }

  function search({ type = 'feed', feedType = '', sort = '', keyword, pageType = null, pageParam = null, page = 1, lastItem = null } = {}) {
    return apiRequest({
      path: '/v6/search',
      query: {
        type,
        feedType,
        sort,
        searchValue: keyword,
        pageType,
        pageParam,
        page,
        lastItem,
        showAnonymous: -1,
      },
    })
  }

  function userSpace({ uid } = {}) {
    return apiRequest({ path: '/v6/user/space', query: { uid } })
  }

  function userFeeds({ uid, page = 1, lastItem = null } = {}) {
    return apiRequest({
      path: '/v6/user/feedList',
      query: { showAnonymous: 0, isIncludeTop: 1, showDoing: 0, uid, page, lastItem },
    })
  }

  function apkDetail({ id } = {}) {
    return apiRequest({ path: '/v6/apk/detail', query: { id, installed: 1 } })
  }

  async function topicDetail({ tag } = {}) {
    const res = await apiRequest({ host: 'api2.coolapk.com', path: '/v6/topic/newTagDetail', query: { tag } })
    rememberTabs(topicDetailTabs, tag, res && res.data && res.data.tabList)
    return res
  }

  async function topicDiscussions({ tag, tabKey = 'topic:0', page = 1, lastItem = null } = {}) {
    let tabs = topicDetailTabs.get(tag)
    if (!tabs) {
      const detail = await topicDetail({ tag })
      tabs = detail && detail.data && Array.isArray(detail.data.tabList) ? detail.data.tabList : []
    }
    tabs = tabs.filter((item) => item && item.url)
    const index = Number(String(tabKey || 'topic:0').split(':')[1])
    const tab = Number.isInteger(index) ? tabs[index] : null
    if (!tab || !tab.url) {
      throw Object.assign(new Error('话题讨论 Tab 不存在: ' + tabKey), { code: 'E_TAB' })
    }
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: tab.url, title: tab.title, subTitle: null, lastItem, page },
    })
  }

  async function productDetail({ id } = {}) {
    const res = await apiRequest({ path: '/v6/product/detail', query: { id } })
    rememberTabs(productDetailTabs, id, res && res.data && res.data.tabList)
    return res
  }

  async function productDiscussions({ id, tabKey = 'product:1', page = 1, lastItem = null } = {}) {
    let tabs = productDetailTabs.get(id)
    if (!tabs) {
      const detail = await productDetail({ id })
      tabs = detail && detail.data && Array.isArray(detail.data.tabList) ? detail.data.tabList : []
    }
    tabs = tabs.filter((item) => item && item.url)
    const index = Number(String(tabKey || 'product:1').split(':')[1])
    const tab = Number.isInteger(index) ? tabs[index] : null
    if (!tab || !tab.url) {
      throw Object.assign(new Error('数码讨论 Tab 不存在: ' + tabKey), { code: 'E_TAB' })
    }
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: tab.url, title: tab.title, subTitle: null, lastItem, page },
    })
  }

  function pageDataList({ preset, id = null, sort = '', page = 1, lastItem = null } = {}) {
    if (preset !== 'apkComments') {
      throw Object.assign(new Error('未知数据页: ' + preset), { code: 'E_ARG' })
    }
    if (!id) throw Object.assign(new Error('缺少应用 id'), { code: 'E_ARG' })
    const sortPart = sort === 'dateline_desc' || sort === 'popular' ? '&sort=' + sort : ''
    const url = '/page?url=/feed/apkCommentList?id=' + id + sortPart
    const title = sort === 'dateline_desc' ? '最新发布' : sort === 'popular' ? '热度排序' : '最近回复'
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url, title, subTitle: null, lastItem, page },
    })
  }

  function pageByKey({ key, page = 1, lastItem = null } = {}) {
    const entry = pageLinks.get(key)
    if (!entry) {
      throw Object.assign(new Error('页面入口已过期，请刷新后重试'), { code: 'E_PAGE_EXPIRED' })
    }
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: entry.url, title: entry.title || '', subTitle: null, lastItem, page },
    })
  }

  function clearCache() {
    topicTabCache = null
    productTabCache = null
    topicDetailTabs.clear()
    productDetailTabs.clear()
    pageLinks.clear()
  }

  function resetDevice() {
    const device = store.resetDevice()
    signer.clear()
    sessid = ''
    return device
  }

  function setDeviceIdentity({ mode, value } = {}) {
    const current = store.loadDevice()
    const next = applyDeviceIdentity(current, { mode, value })
    store.saveDevice(next)
    signer.clear()
    sessid = ''
    return meta()
  }

  return {
    meta,
    homeFeed,
    topicTabs,
    topicFeed,
    productCategories,
    feedDetail,
    feedReplies,
    reply2Reply,
    search,
    userSpace,
    userFeeds,
    apkDetail,
    topicDetail,
    topicDiscussions,
    productDetail,
    productDiscussions,
    pageDataList,
    pageByKey,
    clearCache,
    resetDevice,
    setDeviceIdentity,
  }
}

module.exports = {
  createApi,
  normalizeTabs,
  extractTopicTabs,
  extractProductTabs,
  isSafeInternalPageUrl,
}
