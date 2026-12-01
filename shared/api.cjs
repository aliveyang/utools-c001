'use strict'

const crypto = require('node:crypto')
const path = require('node:path')
const { requestJson } = require('./http.cjs')
const { applyDeviceIdentity } = require('./signer.cjs')
const szlmMod = require('./szlm.cjs')
const { createResponseCache } = require('./response-cache.cjs')
const {
  APP_ID,
  CHANNEL,
  MODE,
  REQUEST_WITH,
  LOCALE,
  VERSION_NAME,
  VERSION_CODE,
  API_VERSION,
} = require('./constants.cjs')

const SZLM_SUCCESS_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000
const SZLM_COOLDOWN_MS = 5 * 60 * 1000
const SZLM_ATTEMPT_WINDOW_MS = 24 * 60 * 60 * 1000
const SZLM_MAX_ATTEMPTS = 3

const TTL_TABS_MS = 6 * 60 * 60 * 1000
const TTL_STATIC_DETAIL_MS = 30 * 60 * 1000
const TTL_DETAIL_MS = 15 * 60 * 1000
const TTL_LIST_MS = 5 * 60 * 1000
const TTL_FEED_MS = 3 * 60 * 1000
const TTL_HOME_FIRST_MS = 2 * 60 * 1000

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

function isCacheableResponse(data) {
  return Boolean(
    data &&
    typeof data === 'object' &&
    !data.message &&
    !data.messageStatus &&
    (data.status === undefined || Number(data.status) >= 0) &&
    data.data !== undefined &&
    data.data !== null,
  )
}

function buildCacheKey({ host = 'api.coolapk.com', path: pathname, query } = {}) {
  const params = []
  if (query && typeof query === 'object') {
    const keys = Object.keys(query).sort()
    for (const key of keys) {
      if (key === 'installTime') continue
      const value = query[key]
      if (value === undefined || value === null || value === '') continue
      params.push(`${key}=${String(value)}`)
    }
  }
  return `${host}${pathname || '/'}${params.length ? '?' + params.join('&') : ''}`
}

function createApi({ store, signer, szlm = szlmMod, clock = Date.now, requestFn = requestJson, cache } = {}) {
  let topicTabCache = null
  let productTabCache = null
  let sessid = ''
  let duidInflight = null
  const responseCache = cache || createResponseCache({
    cacheDir: store && store.tempRoot ? path.join(store.tempRoot, 'cache', 'api') : '',
    clock,
  })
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
    const list = Array.isArray(raw) ? raw : [raw]
    for (const item of list) {
      if (!item) continue
      const pair = String(item).split(';')[0].trim()
      if (/^SESSID=/.test(pair)) {
        sessid = pair
        break
      }
    }
  }

  async function buildHeaders(device) {
    const token = await signer.getToken(device, { appCode: Number(VERSION_CODE) })
    const agentSuffix = `+CoolMarket/${VERSION_NAME}-${VERSION_CODE}-${MODE}`
    const rawUa = String((device && device.userAgent) || '')
    const userAgent = /\+CoolMarket\/\S+/.test(rawUa)
      ? rawUa.replace(/\+CoolMarket\/\S+/, agentSuffix)
      : (rawUa ? `${rawUa} ${agentSuffix}` : agentSuffix)
    const headers = {
      'User-Agent': userAgent,
      'X-Requested-With': REQUEST_WITH,
      'X-Sdk-Int': device.sdkInt,
      'X-Sdk-Locale': LOCALE,
      'X-App-Id': APP_ID,
      'X-App-Token': token,
      'X-App-Version': VERSION_NAME,
      'X-App-Code': VERSION_CODE,
      'X-Api-Version': API_VERSION,
      'X-App-Device': device.deviceCode,
      'X-Dark-Mode': '0',
      'X-App-Channel': CHANNEL,
      'X-App-Mode': MODE,
      'X-App-Supported': VERSION_CODE,
      'Content-Type': 'application/x-www-form-urlencoded',
    }
    if (sessid) headers.Cookie = sessid
    return headers
  }

  function recentAttempts(device, now) {
    const raw = Array.isArray(device && device.szlmAttempts) ? device.szlmAttempts : []
    const threshold = now - SZLM_ATTEMPT_WINDOW_MS
    return raw
      .filter((t) => typeof t === 'number' && Number.isFinite(t) && t > threshold)
      .sort((a, b) => a - b)
  }

  function nextAllowedAt(device, now, { respectSuccessInterval = true } = {}) {
    let next = null
    const include = (candidate) => {
      if (candidate > now && (next === null || candidate > next)) {
        next = candidate
      }
    }
    if (respectSuccessInterval && typeof device.szlmAcquiredAt === 'number' && Number.isFinite(device.szlmAcquiredAt)) {
      include(device.szlmAcquiredAt + SZLM_SUCCESS_INTERVAL_MS)
    }
    const attempts = recentAttempts(device, now)
    if (attempts.length > 0) {
      include(attempts[attempts.length - 1] + SZLM_COOLDOWN_MS)
    }
    if (attempts.length >= SZLM_MAX_ATTEMPTS) {
      include(attempts[attempts.length - SZLM_MAX_ATTEMPTS] + SZLM_ATTEMPT_WINDOW_MS)
    }
    return next
  }

  function formatNextAllowed(ts) {
    const d = new Date(ts)
    const two = (n) => String(n).padStart(2, '0')
    return `可再次获取时间：${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
  }

  function acquireDuid({ force = false, rotateSeed = false, respectSuccessInterval = true } = {}) {
    if (duidInflight) return duidInflight
    const task = (async () => {
      const device = store.loadDevice()
      const now = clock()
      const blockedUntil = nextAllowedAt(device, now, { respectSuccessInterval })
      if (blockedUntil !== null) {
        throw Object.assign(new Error(formatNextAllowed(blockedUntil)), { code: 'E_SZLM_COOLDOWN' })
      }
      const seed = !rotateSeed && typeof device.szlmSeed === 'string' && /^[0-9a-f]{32}$/.test(device.szlmSeed)
        ? device.szlmSeed
        : szlm.createSeed()
      const attempts = [...recentAttempts(device, now), now]
      // 联网前落盘 seed 与尝试记录，确保失败与跨重启均计入冷却。
      store.saveDevice({
        ...device,
        szlmSeed: seed,
        szlmAttempts: attempts,
      })

      const id = await szlm.fetchDuid({
        seed,
        manufacturer: device.manufacturer || 'Google',
        model: device.model || 'Pixel 7',
        androidVersion: device.androidVersion || '13',
        sdkInt: Number(device.sdkInt) || 33,
      })
      const latest = store.loadDevice()
      const latestMode = latest && latest.identityMode ? latest.identityMode : 'generated'
      if (!force && (latestMode === 'custom-szlm' || latestMode === 'custom-device')) {
        return meta()
      }
      if (latest.deviceCode !== device.deviceCode && !force) {
        return meta()
      }
      const next = applyDeviceIdentity(latest, {
        mode: 'auto-szlm',
        value: id,
        seed,
        acquiredAt: clock(),
      })
      next.szlmAttempts = attempts
      store.saveDevice(next)
      signer.clear()
      sessid = ''
      clearCache()
      return meta()
    })().finally(() => {
      if (duidInflight === task) duidInflight = null
    })
    duidInflight = task
    return task
  }

  async function ensureDuid() {
    const device = store.loadDevice()
    const mode = device && device.identityMode ? device.identityMode : 'generated'
    if (mode !== 'generated') return false
    if (nextAllowedAt(device, clock(), { respectSuccessInterval: false }) !== null) return false
    try {
      await acquireDuid({ force: false, rotateSeed: false, respectSuccessInterval: false })
      return true
    } catch {
      return false
    }
  }

  async function maybeRotateOnCaptcha(data, requestDeviceCode) {
    if (!data || data.messageStatus !== 'err_request_captcha_v2') return false
    const current = store.loadDevice()
    if (current.deviceCode !== requestDeviceCode) return true
    const mode = current && current.identityMode ? current.identityMode : 'generated'
    if (mode !== 'generated' && mode !== 'auto-szlm') return false
    if (nextAllowedAt(current, clock(), { respectSuccessInterval: true }) !== null) return false
    try {
      await acquireDuid({ force: true, rotateSeed: false, respectSuccessInterval: true })
      return true
    } catch {
      return false
    }
  }

  async function apiRequest(opts) {
    const {
      host = 'api.coolapk.com',
      path: reqPath,
      method = 'GET',
      query,
      form,
      redirect = 'follow',
      timeout,
      cacheTtlMs = 0,
      force = false,
      cacheDisk = true,
      shouldCache = isCacheableResponse,
      _retried = false,
    } = opts || {}

    async function execNetwork(retried = _retried) {
      await ensureDuid()
      const device = store.loadDevice()
      const headers = await buildHeaders(device)
      const res = await requestFn({ host, path: reqPath, method, query, form, redirect, timeout, headers })
      if (store.loadDevice().deviceCode === device.deviceCode) {
        captureSetCookie(res.headers)
      }
      if (!retried && res.data && res.data.messageStatus === 'err_request_captcha_v2') {
        const rotated = await maybeRotateOnCaptcha(res.data, device.deviceCode)
        if (rotated) {
          return execNetwork(true)
        }
      }
      return res.data
    }

    let data
    if (method === 'GET' && cacheTtlMs > 0 && !_retried) {
      const key = buildCacheKey({ host, path: reqPath, query })
      data = await responseCache.getOrFetch(key, () => execNetwork(false), {
        ttlMs: cacheTtlMs,
        disk: cacheDisk,
        force: Boolean(force),
        shouldCache,
      })
    } else {
      data = await execNetwork(_retried)
    }

    if (data && data.data !== undefined) {
      registerPageLinks(data.data)
    }
    return data
  }

  function meta() {
    const device = store.loadDevice()
    return {
      version: VERSION_NAME,
      identityMode: device && device.identityMode ? device.identityMode : 'generated',
      szlmAcquiredAt: device && device.szlmAcquiredAt ? device.szlmAcquiredAt : null,
    }
  }

  function homeFeed({ tab = 'top', page = 1, firstItem = null, lastItem = null, firstLaunch = 1, force = false } = {}) {
    const cacheTtlMs = Number(page) <= 1 ? TTL_HOME_FIRST_MS : TTL_LIST_MS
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
        cacheTtlMs,
        force,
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
      cacheTtlMs,
      force,
    })
  }

  async function loadTopicTabs({ force = false } = {}) {
    if (force || !topicTabCache || !topicTabCache.length) {
      const data = await apiRequest({
        path: '/v6/page/dataList',
        query: { url: '/page?url=V11_VERTICAL_TOPIC', title: '话题', page: 1 },
        cacheTtlMs: TTL_TABS_MS,
        force,
        shouldCache: (res) => isCacheableResponse(res) && extractTopicTabs(res.data).length > 0,
      })
      topicTabCache = extractTopicTabs(data && data.data)
    }
    return topicTabCache
  }

  async function topicTabs({ force = false } = {}) {
    const tabs = await loadTopicTabs({ force })
    return tabs.map((tab, index) => ({ key: 'topic:' + index, title: tab.title }))
  }

  async function loadProductTabs({ force = false } = {}) {
    if (force || !productTabCache || !productTabCache.length) {
      const data = await apiRequest({
        path: '/v6/product/categoryList',
        cacheTtlMs: TTL_TABS_MS,
        force,
        shouldCache: (res) => isCacheableResponse(res) && extractProductTabs(res.data).length > 0,
      })
      productTabCache = extractProductTabs(data && data.data)
    }
    return productTabCache
  }

  async function productCategories({ force = false } = {}) {
    const tabs = await loadProductTabs({ force })
    return tabs.map((tab, index) => ({ key: 'product:' + index, title: tab.title }))
  }

  async function topicFeed({ preset, key, page = 1, lastItem = null, force = false } = {}) {
    const source = preset === 'product' ? await loadProductTabs() : await loadTopicTabs()
    const index = Number(String(key || '').split(':')[1])
    const tab = Number.isInteger(index) ? source[index] : null
    if (!tab) throw Object.assign(new Error('Tab 不存在: ' + key), { code: 'E_TAB' })
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: tab.url, title: tab.title, subTitle: null, lastItem, page },
      cacheTtlMs: TTL_FEED_MS,
      force,
    })
  }

  function feedDetail({ id, rid = null, force = false } = {}) {
    return apiRequest({
      host: 'api2.coolapk.com',
      path: '/v6/feed/detail',
      query: { id, rid },
      cacheTtlMs: TTL_DETAIL_MS,
      force,
    })
  }

  function feedReplies({ id, listType = '', page = 1, firstItem = null, lastItem = null, discussMode = 1, feedType = 'feed', blockStatus = 0, fromFeedAuthor = 0, force = false } = {}) {
    return apiRequest({
      host: 'api2.coolapk.com',
      path: '/v6/feed/replyList',
      query: { id, listType, page, firstItem, lastItem, discussMode, feedType, blockStatus, fromFeedAuthor },
      cacheTtlMs: TTL_LIST_MS,
      force,
    })
  }

  function reply2Reply({ id, page = 1, firstItem = null, lastItem = null, force = false } = {}) {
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
        firstItem,
        lastItem,
      },
      cacheTtlMs: TTL_LIST_MS,
      force,
    })
  }

  function search({ type = 'feed', feedType = '', sort = '', keyword, pageType = null, pageParam = null, page = 1, lastItem = null, force = false } = {}) {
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
      cacheTtlMs: TTL_LIST_MS,
      force,
    })
  }

  function userSpace({ uid, force = false } = {}) {
    return apiRequest({
      path: '/v6/user/space',
      query: { uid },
      cacheTtlMs: TTL_DETAIL_MS,
      force,
    })
  }

  function userFeeds({ uid, page = 1, lastItem = null, force = false } = {}) {
    return apiRequest({
      path: '/v6/user/feedList',
      query: { showAnonymous: 0, isIncludeTop: 1, showDoing: 0, uid, page, lastItem },
      cacheTtlMs: TTL_LIST_MS,
      force,
    })
  }

  function apkDetail({ id, force = false } = {}) {
    return apiRequest({
      path: '/v6/apk/detail',
      query: { id, installed: 1 },
      cacheTtlMs: TTL_STATIC_DETAIL_MS,
      force,
    })
  }

  async function topicDetail({ tag, force = false } = {}) {
    const res = await apiRequest({
      host: 'api2.coolapk.com',
      path: '/v6/topic/newTagDetail',
      query: { tag },
      cacheTtlMs: TTL_DETAIL_MS,
      force,
    })
    rememberTabs(topicDetailTabs, tag, res && res.data && res.data.tabList)
    return res
  }

  async function topicDiscussions({ tag, tabKey = 'topic:0', page = 1, lastItem = null, force = false } = {}) {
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
      cacheTtlMs: TTL_FEED_MS,
      force,
    })
  }

  async function productDetail({ id, force = false } = {}) {
    const res = await apiRequest({
      path: '/v6/product/detail',
      query: { id },
      cacheTtlMs: TTL_STATIC_DETAIL_MS,
      force,
    })
    rememberTabs(productDetailTabs, id, res && res.data && res.data.tabList)
    return res
  }

  async function productDiscussions({ id, tabKey = 'product:1', page = 1, lastItem = null, force = false } = {}) {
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
      cacheTtlMs: TTL_FEED_MS,
      force,
    })
  }

  function pageDataList({ preset, id = null, sort = '', page = 1, lastItem = null, force = false } = {}) {
    if (preset !== 'apkComments') {
      throw Object.assign(new Error('未知数据页: ' + preset), { code: 'E_ARG' })
    }
    if (!id) throw Object.assign(new Error('缺少应用 id'), { code: 'E_ARG' })
    const sortPart = sort === 'dateline_desc' || sort === 'popular' ? '&sort=' + sort : ''
    const url = '/page?url=/feed/apkCommentList?id=' + encodeURIComponent(String(id)) + sortPart
    const title = sort === 'dateline_desc' ? '最新发布' : sort === 'popular' ? '热度排序' : '最近回复'
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url, title, subTitle: null, lastItem, page },
      cacheTtlMs: TTL_LIST_MS,
      force,
    })
  }

  function pageByKey({ key, page = 1, lastItem = null, force = false } = {}) {
    const entry = pageLinks.get(key)
    if (!entry) {
      throw Object.assign(new Error('页面入口已过期，请刷新后重试'), { code: 'E_PAGE_EXPIRED' })
    }
    return apiRequest({
      path: '/v6/page/dataList',
      query: { url: entry.url, title: entry.title || '', subTitle: null, lastItem, page },
      cacheTtlMs: TTL_FEED_MS,
      force,
    })
  }

  function clearCache() {
    topicTabCache = null
    productTabCache = null
    topicDetailTabs.clear()
    productDetailTabs.clear()
    pageLinks.clear()
    responseCache.clear()
  }

  function resetDevice() {
    const device = store.resetDevice()
    signer.clear()
    sessid = ''
    clearCache()
    return device
  }

  function setDeviceIdentity({ mode, value } = {}) {
    const current = store.loadDevice()
    const next = applyDeviceIdentity(current, { mode, value })
    store.saveDevice(next)
    signer.clear()
    sessid = ''
    clearCache()
    return meta()
  }

  return {
    meta,
    acquireDuid: () => acquireDuid({ force: true, rotateSeed: false, respectSuccessInterval: false }),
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
