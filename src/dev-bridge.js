import {
  apkComments,
  apkDetail,
  apkSearch,
  feedDetail,
  homeFeed,
  productDetail,
  productTabs,
  replies,
  searchFeed,
  topicDetail,
  topicSearch,
  topicTabs,
  userFeeds,
  userSearch,
  userSpace,
} from './mock/fixtures.js'

const API_URL = 'http://127.0.0.1:8787/__c001/api'
const ok = (data) => ({ ok: true, data })
const fail = (message, code = 'E_DEV') => ({ ok: false, error: { code, message, retryable: false } })
let modePromise = null

function pageOf(list, page, size = 10) {
  const p = Math.max(1, Number(page) || 1)
  return list.slice((p - 1) * size, p * size)
}

async function detectMode() {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1500)
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method: 'app.meta', args: {} }),
      signal: controller.signal,
    })
    const json = await res.json()
    return json && json.ok === true ? 'remote' : 'mock'
  } catch {
    return 'mock'
  } finally {
    clearTimeout(timer)
  }
}

async function remote(method, args) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), method === 'misc.image' ? 20000 : 8000)
  try {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, args: args || {} }),
      signal: controller.signal,
    })
    const json = await res.json()
    if (!json || json.ok !== true) {
      const err = (json && json.error) || {}
      return {
        ok: false,
        error: {
          code: err.code || 'E_DEV',
          message: err.message || 'dev api error',
          retryable: Boolean(err.retryable),
          httpStatus: err.httpStatus,
          messageStatus: err.messageStatus,
        },
      }
    }
    return { ok: true, data: json.data }
  } catch (error) {
    const isAbort = error && error.name === 'AbortError'
    return fail(isAbort ? '请求超时' : (error && error.message) || 'dev api error', isAbort ? 'E_TIMEOUT' : 'E_DEV')
  } finally {
    clearTimeout(timer)
  }
}

async function call(method, args, fallback) {
  const mode = modePromise ? await modePromise : 'mock'
  if (mode === 'remote') return remote(method, args)
  return ok(fallback(args || {}))
}

function install() {
  if (window.c001Bridge) return
  modePromise = detectMode()

  const bridge = {
    app: {
      meta: () => call('app.meta', {}, () => ({ version: 'dev', identityMode: 'generated' })),
      acquireDuid: () => call('app.acquireDuid', {}, () => ({ version: '16.2.0', identityMode: 'auto-szlm', szlmAcquiredAt: Date.now() })),
      resetDevice: () => call('app.resetDevice', {}, () => ({ version: 'dev', identityMode: 'generated' })),
      setDeviceIdentity: (params) => call('app.setDeviceIdentity', params, ({ mode } = {}) => ({
        version: 'dev',
        identityMode: mode === 'deviceCode' ? 'custom-device' : 'custom-szlm',
      })),
    },
    home: {
      feed: (params) => call('home.feed', params, ({ page = 1 } = {}) => ({
        data: pageOf(homeFeed.concat(homeFeed), page),
      })),
      topicTabs: (params) => call('home.topicTabs', params, () => topicTabs),
      topicFeed: (params) => call('home.topicFeed', params, ({ page = 1 } = {}) => ({ data: pageOf(homeFeed.concat(homeFeed), page) })),
    },
    product: {
      categories: (params) => call('product.categories', params, () => productTabs),
      detail: (params) => call('product.detail', params, () => ({ data: productDetail })),
      discussions: (params) => call('product.discussions', params, ({ page = 1 } = {}) => ({ data: pageOf(homeFeed.concat(homeFeed), page) })),
    },
    feed: {
      detail: (params) => call('feed.detail', params, ({ id } = {}) => ({ data: { ...feedDetail, id: String(id || feedDetail.id) } })),
      replies: (params) => call('feed.replies', params, ({ page = 1 } = {}) => ({ data: pageOf(replies, page, 6) })),
      reply2reply: (params) => call('feed.reply2reply', params, () => ({ data: replies[0].replyRows })),
    },
    search: {
      query: (params) => call('search.query', params, ({ type = 'feed', page = 1 } = {}) => {
        const map = {
          feed: searchFeed,
          user: userSearch,
          apk: apkSearch,
          game: apkSearch,
          feedTopic: topicSearch,
          product: topicSearch,
        }
        return { data: pageOf(map[type] || searchFeed, page) }
      }),
    },
    user: {
      space: (params) => call('user.space', params, () => ({ data: userSpace })),
      feeds: (params) => call('user.feeds', params, ({ page = 1 } = {}) => ({ data: pageOf(userFeeds.concat(userFeeds, userFeeds), page) })),
    },
    apk: {
      detail: (params) => call('apk.detail', params, () => ({ data: apkDetail })),
    },
    topic: {
      detail: (params) => call('topic.detail', params, () => ({ data: topicDetail })),
      discussions: (params) => call('topic.discussions', params, ({ page = 1 } = {}) => ({ data: pageOf(homeFeed.concat(homeFeed), page) })),
    },
    page: {
      dataList: (params) => call('page.dataList', params, ({ preset, page = 1 } = {}) => {
        if (preset === 'apkComments') return { data: pageOf(apkComments.concat(apkComments), page) }
        return { data: pageOf(homeFeed, page) }
      }),
      byKey: (params) => call('page.byKey', params, ({ page = 1 } = {}) => ({ data: pageOf(homeFeed, page) })),
    },
    misc: {
      image: (params) => call('misc.image', params, ({ url } = {}) => ({
        dataUrl: /^data:image\//i.test(String(url || '')) ? String(url) : '',
      })),
      openExternal: async ({ url } = {}) => {
        if (!/^https?:\/\//i.test(String(url || ''))) return fail('仅支持 http(s) 链接', 'E_URL')
        window.open(url, '_blank', 'noopener')
        return ok({ url })
      },
      copyText: async ({ text } = {}) => {
        try {
          await navigator.clipboard.writeText(String(text || ''))
        } catch {
          // ignore
        }
        return ok({ copied: true })
      },
    },
    settings: {
      clearCache: () => call('settings.clearCache', {}, () => {
        for (const key of Object.keys(localStorage)) {
          if (key.startsWith('c001.cache.')) localStorage.removeItem(key)
        }
        return { cleared: true }
      }),
    },
  }

  window.c001Bridge = bridge
}

install()
