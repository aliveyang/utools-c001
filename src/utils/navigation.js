import { api } from '../api/client.js'
import { confirmDialog, openDetail, showToast } from '../stores/app.js'
import { prefs } from '../stores/prefs.js'
import { classifyLink, detailKey } from './links.js'

/**
 * 统一调度站内目标（搜索页与右侧详情面板）。
 */
export function openTarget(target, router, { ensureListRoute = false } = {}) {
  if (!target) return false
  if (target.type === 'search') {
    if (router) {
      router.push({ path: '/search', query: { q: target.keyword } })
      return true
    }
    return false
  }
  const key = detailKey(target)
  if (!key) return false

  if (ensureListRoute && router) {
    const current = router.currentRoute.value
    const path = current && current.path ? current.path : ''
    if (!path.startsWith('/home') && !path.startsWith('/search')) {
      // 直接带 detail 跳转列表路由，避免先 openDetail 再 push 触发 replace 竞态。
      router.push({
        path: '/home/' + (prefs.defaultTab || 'top'),
        query: { ...(current && current.query ? current.query : {}), detail: key },
      })
      return true
    }
  }

  openDetail(target)
  return true
}

/**
 * 确认并在系统浏览器打开外部 http(s) 链接。
 */
export async function openExternalUrl(url, confirmText = '在浏览器打开该链接？\n' + url) {
  if (!url) return false
  if (!(await confirmDialog(confirmText))) return false
  try {
    await api.openExternal(url)
    return true
  } catch (error) {
    showToast((error && error.message) || '打开失败', 'error')
    return false
  }
}

/**
 * 统一分流任意链接（站内目标 / 外部确认跳转 / 拦截提示）。
 */
export async function openLink(rawUrl, router, { confirmText } = {}) {
  const info = classifyLink(rawUrl)
  if (info.kind === 'internal') {
    return openTarget(info.target, router)
  }
  if (info.kind === 'external') {
    return openExternalUrl(info.url, confirmText || '在浏览器打开该链接？\n' + info.url)
  }
  showToast('不支持的链接')
  return false
}
