'use strict'

// 真实桥接层联调：模拟 uTools 的 window/utools，加载 public/preload.js，
// 再通过 window.c001Bridge 调用真实接口。仅匿名只读，不输出 token/请求头。

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'c001-bridge-'))

global.window = {
  dispatchEvent() {},
  addEventListener() {},
  __c001EnterQueue: [],
}

if (typeof global.CustomEvent === 'undefined') {
  global.CustomEvent = class CustomEvent {
    constructor(type, options) {
      this.type = type
      this.detail = options && options.detail
    }
  }
}

global.utools = {
  getPluginLocalDataPath: () => tempRoot,
  getPluginTempPath: () => tempRoot,
  onPluginEnter: () => {},
  onPluginOut: () => {},
  shellOpenExternal: () => Promise.resolve(),
  copyText: () => {},
}

require('../public/preload.js')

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
  const bridge = global.window.c001Bridge
  if (!bridge) throw new Error('bridge 未注入')

  const meta = await bridge.app.meta()
  console.log('meta:', { ok: meta.ok, version: meta.data && meta.data.version, loggedIn: meta.data && meta.data.loggedIn })

  const home = await bridge.home.feed({ tab: 'top', page: 1, firstLaunch: 1 })
  console.log('home.feed:', { ok: home.ok, dataLen: home.ok && Array.isArray(home.data.data) ? home.data.data.length : null, error: home.ok ? '' : home.error })

  const feed = home.ok ? findFeed(home.data.data) : null
  console.log('feed found:', feed ? { id: feed.id, uid: feed.uid, feedType: feed.feedType, messageLen: String(feed.message || '').length } : null)
  if (!feed) return

  const detail = await bridge.feed.detail({ id: String(feed.id), rid: null })
  console.log('feed.detail:', { ok: detail.ok, id: detail.ok && detail.data.data && detail.data.data.id, messageLen: detail.ok && detail.data.data ? String(detail.data.data.message || '').length : null, error: detail.ok ? '' : detail.error })

  const replies = await bridge.feed.replies({
    id: String(feed.id),
    listType: 'lastupdate_desc',
    page: 1,
    firstItem: null,
    lastItem: null,
    discussMode: 1,
    feedType: feed.feedType || 'feed',
    blockStatus: 0,
    fromFeedAuthor: 0,
  })
  console.log('feed.replies:', {
    ok: replies.ok,
    dataLen: replies.ok && Array.isArray(replies.data.data) ? replies.data.data.length : null,
    message: replies.ok ? (replies.data.message || '') : '',
    messageStatus: replies.ok ? (replies.data.messageStatus || '') : '',
    error: replies.ok ? '' : replies.error,
  })

  const search = await bridge.search.query({ type: 'feed', keyword: '酷安', page: 1 })
  console.log('search.query:', { ok: search.ok, dataLen: search.ok && Array.isArray(search.data.data) ? search.data.data.length : null, error: search.ok ? '' : search.error })

  const user = await bridge.user.space({ uid: String(feed.uid) })
  console.log('user.space:', { ok: user.ok, username: user.ok && user.data.data && user.data.data.username, error: user.ok ? '' : user.error })

  const apk = await bridge.apk.detail({ id: 'com.tencent.mm' })
  console.log('apk.detail:', { ok: apk.ok, title: apk.ok && apk.data.data && apk.data.data.title, version: apk.ok && apk.data.data && apk.data.data.apkversionname, error: apk.ok ? '' : apk.error })

  const topicTabs = await bridge.home.topicTabs()
  console.log('home.topicTabs:', { ok: topicTabs.ok, count: topicTabs.ok && Array.isArray(topicTabs.data) ? topicTabs.data.length : null, first: topicTabs.ok && topicTabs.data && topicTabs.data[0] })

  if (topicTabs.ok && topicTabs.data && topicTabs.data[0]) {
    const topicFeed = await bridge.home.topicFeed({ preset: 'topic', key: topicTabs.data[0].key, page: 1 })
    console.log('home.topicFeed:', { ok: topicFeed.ok, dataLen: topicFeed.ok && Array.isArray(topicFeed.data.data) ? topicFeed.data.data.length : null, error: topicFeed.ok ? '' : topicFeed.error })
  }

  const productTabs = await bridge.product.categories()
  console.log('product.categories:', { ok: productTabs.ok, count: productTabs.ok && Array.isArray(productTabs.data) ? productTabs.data.length : null, first: productTabs.ok && productTabs.data && productTabs.data[0] })
}

main()
  .catch((error) => {
    console.error('BRIDGE PROBE ERROR:', error && error.message ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => {
    try {
      fs.rmSync(tempRoot, { recursive: true, force: true })
    } catch {
      // ignore
    }
  })
