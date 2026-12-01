'use strict'

// 酷安 Android 客户端的固定身份常量（源码：constant/Constants.kt）
const APP_ID = 'com.coolapk.market'
const APP_LABEL = 'token://com.coolapk.market/dcf01e569c1e3db93a3d0fcf191a622c'
const CHANNEL = 'coolapk'
const MODE = 'universal'
const REQUEST_WITH = 'XMLHttpRequest'
const LOCALE = 'zh-CN'
const VERSION_NAME = '13.4.1'
const VERSION_CODE = '2312121'
const API_VERSION = '13'
const REPLY_VERSION_NAME = '16.6.4'
const REPLY_VERSION_CODE = '2609291'
const REPLY_API_VERSION = '16'

const ALLOWED_HOSTS = new Set([
  'api.coolapk.com',
  'api2.coolapk.com',
])

const DEFAULT_TIMEOUT_MS = 15000
const RATE_LIMIT_MS = 300
const MAX_CONCURRENCY = 2
const PAGE_SIZE = 30
const MAX_LIST_ITEMS = 300

module.exports = {
  APP_ID,
  APP_LABEL,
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
  ALLOWED_HOSTS,
  DEFAULT_TIMEOUT_MS,
  RATE_LIMIT_MS,
  MAX_CONCURRENCY,
  PAGE_SIZE,
  MAX_LIST_ITEMS,
}
