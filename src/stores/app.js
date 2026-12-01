import { reactive } from 'vue'

const MAX_STACK = 30

export const appState = reactive({
  detail: null,
  detailTitle: '',
  detailStack: [],
  imageViewer: null,
  confirm: null,
  toast: null,
  refreshTick: 0,
  detailRefreshTick: 0,
  detailForceRefresh: false,
  searchFocusTick: 0,
})

let toastTimer = null

export function showToast(message, type = 'info') {
  appState.toast = { message: String(message || ''), type }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    appState.toast = null
    toastTimer = null
  }, 2800)
}

function sameDetail(a, b) {
  if (!a || !b) return false
  return a.type === b.type && String(a.id) === String(b.id)
}

export function openDetail(detail) {
  if (!detail || !detail.type || detail.id === undefined || detail.id === null) return
  const next = { ...detail, id: String(detail.id) }
  if (sameDetail(appState.detail, next)) return
  if (appState.detail) {
    appState.detailStack.push({
      ...appState.detail,
      title: appState.detailTitle,
    })
    if (appState.detailStack.length > MAX_STACK) {
      appState.detailStack.shift()
    }
  }
  appState.detail = next
  appState.detailForceRefresh = false
  appState.detailTitle = detail.title ? String(detail.title).trim() : ''
}

export function backDetail() {
  if (!appState.detailStack.length) {
    closeDetail()
    return false
  }
  const prev = appState.detailStack.pop()
  appState.detailTitle = prev.title || ''
  appState.detailForceRefresh = false
  appState.detail = { type: prev.type, id: prev.id, ...(prev.rid ? { rid: prev.rid } : {}) }
  return true
}

export function closeDetail() {
  appState.detail = null
  appState.detailForceRefresh = false
  appState.detailTitle = ''
  appState.detailStack = []
}

export function setDetailTitle(title) {
  appState.detailTitle = String(title || '').trim()
}

export function openImage(urls, index = 0) {
  const list = (urls || []).filter(Boolean)
  if (!list.length) return
  appState.imageViewer = { urls: list, index: Math.max(0, Math.min(index, list.length - 1)) }
}

export function closeImage() {
  appState.imageViewer = null
}

export function confirmDialog(message) {
  if (appState.confirm) {
    resolveConfirm(false)
  }
  return new Promise((resolve) => {
    appState.confirm = { message: String(message || ''), resolve }
  })
}

export function resolveConfirm(value) {
  if (!appState.confirm) return
  const resolve = appState.confirm.resolve
  appState.confirm = null
  resolve(Boolean(value))
}

export function bumpRefresh() {
  appState.refreshTick += 1
}

export function bumpDetailRefresh() {
  appState.detailForceRefresh = true
  appState.detailRefreshTick += 1
}
