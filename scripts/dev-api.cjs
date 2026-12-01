'use strict'

// 仅开发期使用：把渲染层桥接调用代理到真实酷安接口（匿名只读）。
// 启动：node scripts/dev-api.cjs，然后在 npm run dev 的浏览器预览中使用。

const http = require('node:http')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dataDir = path.join(os.homedir(), '.c001-dev')
fs.mkdirSync(dataDir, { recursive: true })

global.utools = {
  getPluginLocalDataPath: () => dataDir,
  getPluginTempPath: () => dataDir,
}

const signerMod = require('../shared/signer.cjs')
const { createStore } = require('../shared/local-store.cjs')
const { createApi } = require('../shared/api.cjs')
const images = require('../shared/images.cjs')

const signer = signerMod.createSigner()
const store = createStore({ createDevice: () => signerMod.createDevice() })
const api = createApi({ store, signer })
images.configure({ cacheDir: path.join(dataDir, 'cache', 'images') })

const handlers = {
  'app.meta': () => api.meta(),
  'app.acquireDuid': () => api.acquireDuid(),
  'app.resetDevice': () => {
    api.resetDevice()
    return api.meta()
  },
  'app.setDeviceIdentity': (p) => api.setDeviceIdentity(p),
  'home.feed': (p) => api.homeFeed(p),
  'home.topicTabs': (p) => api.topicTabs({ force: Boolean(p && p.force) }),
  'home.topicFeed': (p) => api.topicFeed(p),
  'product.categories': (p) => api.productCategories({ force: Boolean(p && p.force) }),
  'product.detail': (p) => api.productDetail({ id: p.id, force: Boolean(p && p.force) }),
  'product.discussions': (p) => api.productDiscussions(p),
  'feed.detail': (p) => api.feedDetail({ id: p.id, rid: p.rid, force: Boolean(p && p.force) }),
  'feed.replies': (p) => api.feedReplies(p),
  'feed.reply2reply': (p) => api.reply2Reply(p),
  'search.query': (p) => api.search(p),
  'user.space': (p) => api.userSpace(p),
  'user.feeds': (p) => api.userFeeds(p),
  'apk.detail': (p) => api.apkDetail({ id: p.id, force: Boolean(p && p.force) }),
  'topic.detail': (p) => api.topicDetail({ tag: p.tag, force: Boolean(p && p.force) }),
  'topic.discussions': (p) => api.topicDiscussions(p),
  'page.dataList': (p) => api.pageDataList(p),
  'page.byKey': (p) => api.pageByKey(p),
  // JSON 无法承载 Uint8Array；联调只回传 dataUrl，与 preload 的 dataUrl/bytes 二选一契约一致。
  'misc.image': async (p) => {
    const result = await images.getImage(p.url, { thumb: Boolean(p.thumb), force: Boolean(p.force) })
    return { dataUrl: result.dataUrl, mime: result.mime }
  },
  'settings.clearCache': () => {
    api.clearCache()
    store.clearCache()
    images.clearCache()
    return { cleared: true }
  },
}

function allowedHost(host) {
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(String(host || ''))
}

function allowedOrigin(origin) {
  if (!origin) return ''
  return /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin) ? origin : ''
}

function send(res, status, payload, origin) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
  }
  if (origin) headers['Access-Control-Allow-Origin'] = origin
  res.writeHead(status, headers)
  res.end(JSON.stringify(payload))
}

const server = http.createServer((req, res) => {
  const origin = allowedOrigin(req.headers.origin)
  if (!allowedHost(req.headers.host)) {
    send(res, 403, { ok: false, error: { code: 'E_HOST', message: 'Forbidden host' } }, origin)
    return
  }
  if (req.headers.origin && !origin) {
    send(res, 403, { ok: false, error: { code: 'E_ORIGIN', message: 'Forbidden origin' } }, '')
    return
  }
  if (req.method === 'OPTIONS') {
    send(res, 204, {}, origin)
    return
  }

  if (req.method !== 'POST' || req.url !== '/__c001/api') {
    send(res, 404, { ok: false, error: { code: 'E_NOT_FOUND', message: 'Not found' } }, origin)
    return
  }

  let body = ''
  req.on('data', (chunk) => {
    body += chunk
    if (body.length > 1024 * 1024) req.destroy()
  })
  req.on('end', async () => {
    let method = ''
    let args = {}
    try {
      const parsed = JSON.parse(body || '{}')
      method = String(parsed.method || '')
      args = parsed.args && typeof parsed.args === 'object' ? parsed.args : {}
    } catch {
      send(res, 400, { ok: false, error: { code: 'E_ARG', message: 'Bad JSON' } }, origin)
      return
    }

    const handler = handlers[method]
    if (!handler) {
      send(res, 404, { ok: false, error: { code: 'E_NOT_FOUND', message: 'Unknown method: ' + method } }, origin)
      return
    }

    try {
      const data = await handler(args)
      send(res, 200, { ok: true, data }, origin)
    } catch (error) {
      send(res, 200, {
        ok: false,
        error: {
          code: error.code || 'E_DEV',
          message: error.message || '请求失败',
          retryable: Boolean(error.retryable),
          httpStatus: error.httpStatus,
          messageStatus: error.messageStatus,
        },
      }, origin)
    }
  })
})

const port = 8787
server.listen(port, '127.0.0.1', () => {
  console.log('C001 dev api listening on http://127.0.0.1:' + port)
})
