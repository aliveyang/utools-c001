class ApiError extends Error {
  constructor(payload = {}) {
    super(payload.message || '请求失败')
    this.name = 'ApiError'
    this.code = payload.code || 'E_UNKNOWN'
    this.httpStatus = payload.httpStatus
    this.retryable = Boolean(payload.retryable)
    this.messageStatus = payload.messageStatus
  }
}

function bridge() {
  const value = typeof window !== 'undefined' ? window.c001Bridge : null
  if (!value) throw new ApiError({ code: 'E_CORE', message: '桥接层未加载，请重新打开插件' })
  return value
}

async function call(path, args) {
  const [namespace, method] = String(path).split('.')
  const group = bridge()[namespace]
  const fn = group && group[method]
  if (typeof fn !== 'function') {
    throw new ApiError({ code: 'E_CORE', message: '桥接方法不存在: ' + path })
  }
  const res = await fn(args)
  if (!res || res.ok !== true) {
    throw new ApiError((res && res.error) || {})
  }
  return res.data
}

export const api = {
  meta: () => call('app.meta'),
  acquireDuid: () => call('app.acquireDuid'),
  resetDevice: () => call('app.resetDevice'),
  setDeviceIdentity: (params) => call('app.setDeviceIdentity', params),
  homeFeed: (params) => call('home.feed', params),
  topicTabs: (params) => call('home.topicTabs', params),
  topicFeed: (params) => call('home.topicFeed', params),
  productCategories: (params) => call('product.categories', params),
  productDetail: (params) => call('product.detail', params),
  productDiscussions: (params) => call('product.discussions', params),
  feedDetail: (params) => call('feed.detail', params),
  feedReplies: (params) => call('feed.replies', params),
  reply2Reply: (params) => call('feed.reply2reply', params),
  search: (params) => call('search.query', params),
  userSpace: (params) => call('user.space', params),
  userFeeds: (params) => call('user.feeds', params),
  apkDetail: (params) => call('apk.detail', params),
  topicDetail: (params) => call('topic.detail', params),
  topicDiscussions: (params) => call('topic.discussions', params),
  pageDataList: (params) => call('page.dataList', params),
  pageByKey: (params) => call('page.byKey', params),
  openExternal: (url) => call('misc.openExternal', { url }),
  copyText: (text) => call('misc.copyText', { text }),
  image: (url, thumb = false, force = false) => call('misc.image', { url, thumb: Boolean(thumb), force: Boolean(force) }),
  clearCache: () => call('settings.clearCache'),
}
