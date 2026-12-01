// C001 preload：渲染层 ↔ Node/uTools 薄桥接层
// 核心逻辑在 shared/*.cjs（dev 用 ../shared，构建后 dist 用 ./shared）
'use strict'

const path = require('node:path')

function loadShared(name) {
  for (const rel of ['./shared/' + name, '../shared/' + name]) {
    try {
      return require(rel)
    } catch {
      // try next
    }
  }
  return null
}

const storeMod = loadShared('local-store.cjs')
const signerMod = loadShared('signer.cjs')
const httpMod = loadShared('http.cjs')
const szlmMod = loadShared('szlm.cjs')
const apiMod = loadShared('api.cjs')
const imagesMod = loadShared('images.cjs')

let coreError = ''
let store = null
let signer = null
let api = null

if (!storeMod || !signerMod || !apiMod) {
  coreError = '核心模块加载失败'
} else {
  try {
    signer = signerMod.createSigner()
    store = storeMod.createStore({ createDevice: () => signerMod.createDevice() })
    api = apiMod.createApi({ store, signer })
    if (imagesMod && typeof imagesMod.configure === 'function') {
      imagesMod.configure({ cacheDir: path.join(store.tempRoot, 'cache', 'images') })
    }
  } catch (error) {
    coreError = error && error.message ? String(error.message) : '核心模块初始化失败'
  }
}

const ready = Boolean(store && signer && api)

function ok(data) {
  return { ok: true, data }
}

function fail(error) {
  const code = error && error.code ? String(error.code) : 'E_UNKNOWN'
  const message = error && error.message ? String(error.message) : '请求失败'
  const out = {
    code,
    message: message.slice(0, 300),
    retryable: Boolean(error && error.retryable),
  }
  if (error && error.httpStatus !== undefined) out.httpStatus = error.httpStatus
  if (error && error.messageStatus !== undefined) out.messageStatus = error.messageStatus
  return { ok: false, error: out }
}

async function wrap(fn) {
  if (!ready) {
    return fail({ code: 'E_CORE', message: coreError || '核心模块未就绪' })
  }
  try {
    return ok(await fn())
  } catch (error) {
    return fail(error)
  }
}

function argError(name) {
  return Object.assign(new Error('参数不合法: ' + name), { code: 'E_ARG' })
}

function str(value, name, max = 300) {
  if (typeof value !== 'string' || !value || value.length > max) throw argError(name)
  return value
}

function idStr(value, name, max = 40) {
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value)
  return str(value, name, max)
}

function safeIdStr(value, name, max = 40) {
  const out = idStr(value, name, max)
  if (!/^[A-Za-z0-9._-]+$/.test(out)) throw argError(name)
  return out
}

function optStr(value, name, max = 500) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number' && Number.isFinite(value)) value = String(value)
  if (typeof value !== 'string' || value.length > max) throw argError(name)
  return value
}

function optTokenStr(value, name, max = 100) {
  const out = optStr(value, name, max)
  if (out !== null && !/^[A-Za-z0-9_,-]+$/.test(out)) throw argError(name)
  return out
}

function int(value, name, min = 1, max = 100000) {
  const n = Number(value)
  if (!Number.isInteger(n) || n < min || n > max) throw argError(name)
  return n
}

function optInt(value, name, min = 0, max = 100000) {
  if (value === undefined || value === null || value === '') return null
  return int(value, name, min, max)
}

function optBool(value) {
  return Boolean(value)
}

function pickEnum(value, name, allowed, fallback) {
  if (value === undefined || value === null || value === '') return fallback
  if (!allowed.includes(value)) throw argError(name)
  return value
}

function validateHomeFeed(p = {}) {
  return {
    tab: pickEnum(p.tab, 'tab', ['top', 'rank', 'coolPic'], 'top'),
    page: int(p.page || 1, 'page'),
    firstItem: optStr(p.firstItem, 'firstItem'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    firstLaunch: int(p.firstLaunch === undefined ? 1 : p.firstLaunch, 'firstLaunch', 0, 1),
    force: optBool(p.force),
  }
}

function validateTopicFeed(p = {}) {
  return {
    preset: pickEnum(p.preset, 'preset', ['topic', 'product'], 'topic'),
    key: str(p.key, 'key', 40),
    page: int(p.page || 1, 'page'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validateFeedDetail(p = {}) {
  return { id: safeIdStr(p.id, 'id', 40), rid: optStr(p.rid, 'rid', 40), force: optBool(p.force) }
}

function validateReplies(p = {}) {
  return {
    id: safeIdStr(p.id, 'id', 40),
    listType: pickEnum(p.listType, 'listType', ['', 'lastupdate_desc', 'dateline_desc', 'popular'], ''),
    page: int(p.page || 1, 'page'),
    firstItem: optStr(p.firstItem, 'firstItem'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    discussMode: int(p.discussMode === undefined ? 1 : p.discussMode, 'discussMode', 0, 9),
    feedType: optTokenStr(p.feedType, 'feedType', 40) || 'feed',
    blockStatus: int(p.blockStatus === undefined ? 0 : p.blockStatus, 'blockStatus', 0, 9),
    fromFeedAuthor: int(p.fromFeedAuthor === undefined ? 0 : p.fromFeedAuthor, 'fromFeedAuthor', 0, 1),
    force: optBool(p.force),
  }
}

function validateReply2(p = {}) {
  return {
    id: safeIdStr(p.id, 'id', 40),
    page: int(p.page || 1, 'page'),
    firstItem: optStr(p.firstItem, 'firstItem'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validateSearch(p = {}) {
  return {
    type: pickEnum(p.type, 'type', ['feed', 'apk', 'game', 'product', 'user', 'feedTopic'], 'feed'),
    feedType: optTokenStr(p.feedType, 'feedType', 40) || '',
    sort: optTokenStr(p.sort, 'sort', 40) || '',
    keyword: str(p.keyword, 'keyword', 200),
    pageType: optTokenStr(p.pageType, 'pageType', 100),
    pageParam: optTokenStr(p.pageParam, 'pageParam', 100),
    page: int(p.page || 1, 'page'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validateUid(p = {}) {
  return { uid: safeIdStr(p.uid, 'uid', 40), force: optBool(p.force) }
}

function validateUserFeeds(p = {}) {
  return { uid: safeIdStr(p.uid, 'uid', 40), page: int(p.page || 1, 'page'), lastItem: optStr(p.lastItem, 'lastItem'), force: optBool(p.force) }
}

function validatePageDataList(p = {}) {
  return {
    preset: pickEnum(p.preset, 'preset', ['apkComments'], 'apkComments'),
    id: safeIdStr(p.id, 'id', 40),
    sort: pickEnum(p.sort, 'sort', ['', 'dateline_desc', 'popular'], ''),
    page: int(p.page || 1, 'page'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validatePageByKey(p = {}) {
  const key = str(p.key, 'key', 32)
  if (!/^p:[a-f0-9]{12}$/.test(key)) throw argError('key')
  return {
    key,
    page: int(p.page || 1, 'page'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validateTopicDiscussion(p = {}) {
  return {
    tag: str(p.tag, 'tag', 100),
    tabKey: optStr(p.tabKey, 'tabKey', 40) || 'topic:0',
    page: int(p.page || 1, 'page'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validateProductDiscussion(p = {}) {
  return {
    id: safeIdStr(p.id, 'id', 40),
    tabKey: optStr(p.tabKey, 'tabKey', 40) || 'product:1',
    page: int(p.page || 1, 'page'),
    lastItem: optStr(p.lastItem, 'lastItem'),
    force: optBool(p.force),
  }
}

function validateDeviceIdentity(p = {}) {
  const mode = pickEnum(p.mode, 'mode', ['szlm', 'deviceCode'], 'szlm')
  if (mode === 'szlm') {
    const value = str(p.value, 'value', 32768)
    return { mode, value }
  }
  const value = str(p.value, 'value', 512)
  if (/[\s\x00-\x1f\x7f]/.test(value)) throw argError('value')
  return { mode, value }
}

function safeHttpUrl(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null
  let url
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  return url.toString()
}

function bridgeCall(fn) {
  return wrap(fn)
}

const bridge = {
  app: {
    meta: () => bridgeCall(() => api.meta()),
    acquireDuid: () => bridgeCall(() => api.acquireDuid()),
    resetDevice: () => bridgeCall(() => {
      api.resetDevice()
      return api.meta()
    }),
    setDeviceIdentity: (p) => bridgeCall(() => api.setDeviceIdentity(validateDeviceIdentity(p))),
  },
  home: {
    feed: (p) => bridgeCall(() => api.homeFeed(validateHomeFeed(p))),
    topicTabs: (p) => bridgeCall(() => api.topicTabs({ force: optBool(p && p.force) })),
    topicFeed: (p) => bridgeCall(() => api.topicFeed(validateTopicFeed(p))),
  },
  product: {
    categories: (p) => bridgeCall(() => api.productCategories({ force: optBool(p && p.force) })),
    detail: (p) => bridgeCall(() => api.productDetail({ id: safeIdStr(p && p.id, 'id', 40), force: optBool(p && p.force) })),
    discussions: (p) => bridgeCall(() => api.productDiscussions(validateProductDiscussion(p))),
  },
  feed: {
    detail: (p) => bridgeCall(() => api.feedDetail(validateFeedDetail(p))),
    replies: (p) => bridgeCall(() => api.feedReplies(validateReplies(p))),
    reply2reply: (p) => bridgeCall(() => api.reply2Reply(validateReply2(p))),
  },
  search: {
    query: (p) => bridgeCall(() => api.search(validateSearch(p))),
  },
  user: {
    space: (p) => bridgeCall(() => api.userSpace(validateUid(p))),
    feeds: (p) => bridgeCall(() => api.userFeeds(validateUserFeeds(p))),
  },
  apk: {
    detail: (p) => bridgeCall(() => api.apkDetail({ id: safeIdStr(p && p.id, 'id', 40), force: optBool(p && p.force) })),
  },
  topic: {
    detail: (p) => bridgeCall(() => api.topicDetail({ tag: str(p && p.tag, 'tag', 100), force: optBool(p && p.force) })),
    discussions: (p) => bridgeCall(() => api.topicDiscussions(validateTopicDiscussion(p))),
  },
  page: {
    dataList: (p) => bridgeCall(() => api.pageDataList(validatePageDataList(p))),
    byKey: (p) => bridgeCall(() => api.pageByKey(validatePageByKey(p))),
  },
  misc: {
    image: (p) => bridgeCall(async () => {
      const url = safeHttpUrl(p && p.url)
      if (!url) throw Object.assign(new Error('图片地址无效'), { code: 'E_URL' })
      if (!imagesMod || typeof imagesMod.getImage !== 'function') {
        throw Object.assign(new Error('图片模块未加载'), { code: 'E_CORE' })
      }
      return imagesMod.getImage(url, { thumb: Boolean(p && p.thumb), binary: true, force: optBool(p && p.force) })
    }),
    openExternal: (p) => bridgeCall(async () => {
      const url = safeHttpUrl(p && p.url)
      if (!url) throw Object.assign(new Error('仅支持 http(s) 链接'), { code: 'E_URL' })
      if (typeof utools === 'undefined' || !utools) throw Object.assign(new Error('uTools 不可用'), { code: 'E_UTOOLS' })
      await Promise.resolve(utools.shellOpenExternal(url))
      return { url }
    }),
    copyText: (p) => bridgeCall(async () => {
      const text = p && typeof p.text === 'string' ? p.text : ''
      if (!text || text.length > 10000) throw Object.assign(new Error('文本不合法'), { code: 'E_ARG' })
      if (typeof utools === 'undefined' || !utools) throw Object.assign(new Error('uTools 不可用'), { code: 'E_UTOOLS' })
      utools.copyText(text)
      return { copied: true }
    }),
  },
  settings: {
    clearCache: () => bridgeCall(async () => {
      api.clearCache()
      store.clearCache()
      if (imagesMod && typeof imagesMod.clearCache === 'function') imagesMod.clearCache()
      return { cleared: true }
    }),
  },
}

window.c001Bridge = bridge

// 生命周期：尽早入队，避免 Vue 挂载晚于 onPluginEnter 丢事件。
if (typeof utools !== 'undefined' && utools) {
  const queue = []
  window.__c001EnterQueue = queue
  try {
    utools.onPluginEnter((action) => {
      // 渲染层挂载前先入队；挂载后只走事件，避免队列无限增长。
      if (!window.__c001Ready) queue.push(action)
      window.dispatchEvent(new CustomEvent('c001:enter', { detail: action }))
    })
    utools.onPluginOut((isKill) => {
      window.dispatchEvent(new CustomEvent('c001:out', { detail: Boolean(isKill) }))
      if (isKill) {
        if (httpMod && typeof httpMod.abortAll === 'function') httpMod.abortAll()
        if (szlmMod && typeof szlmMod.abortAll === 'function') szlmMod.abortAll()
        if (imagesMod && typeof imagesMod.abortAll === 'function') imagesMod.abortAll()
      }
    })
  } catch {
    // uTools 未就绪时忽略
  }
}
