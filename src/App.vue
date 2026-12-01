<script setup>
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import NavRail from './components/NavRail.vue'
import TopBar from './components/TopBar.vue'
import DetailPanel from './components/DetailPanel.vue'
import ImageViewer from './components/ImageViewer.vue'
import ConfirmDialog from './components/ConfirmDialog.vue'
import Toast from './components/Toast.vue'
import { appState, closeDetail, closeImage, openDetail, resolveConfirm, showToast } from './stores/app.js'
import { applyPrefs, prefs } from './stores/prefs.js'
import { detailKey, parseCoolapkTarget, parseDetailKey } from './utils/links.js'

const route = useRoute()
const router = useRouter()

function navigateToTarget(target) {
  const key = detailKey(target)
  if (!key) return false
  openDetail(target)
  if (!route.path.startsWith('/home') && !route.path.startsWith('/search')) {
    router.push({ path: '/home/' + (prefs.defaultTab || 'top'), query: { ...route.query, detail: key } })
  }
  return true
}

function extractTarget(payload) {
  const direct = parseCoolapkTarget(payload)
  if (direct) return direct
  const match = /(?:https?:\/\/(?:www\.)?coolapk\.com\/[^\s"'<>]+|coolmarket:\/\/[^\s"'<>]+)/i.exec(String(payload || ''))
  return match ? parseCoolapkTarget(match[0]) : null
}

function handleEnter(action) {
  if (!action) return
  if (action.code === 'search') {
    router.push('/search')
    appState.searchFocusTick += 1
    return
  }
  if (action.code === 'open-link' || action.type === 'over' || action.type === 'regex') {
    const payload = typeof action.payload === 'string' ? action.payload : ''
    const target = extractTarget(payload)
    if (target && navigateToTarget(target)) return
    showToast('没有识别到可打开的酷安链接')
    return
  }
  if (action.code === 'home') {
    router.push('/home/' + (prefs.defaultTab || 'top'))
  }
}

watch(
  () => route.query.detail,
  (key) => {
    const parsed = parseDetailKey(key)
    if (!parsed) {
      if (appState.detail) closeDetail()
      return
    }
    if (detailKey(appState.detail) !== detailKey(parsed)) {
      openDetail(parsed)
    }
  },
  { immediate: true },
)

watch(
  () => appState.detail,
  (detail) => {
    const key = detailKey(detail)
    const current = String(route.query.detail || '')
    if (key === current) return
    const query = { ...route.query }
    if (key) query.detail = key
    else delete query.detail
    router.replace({ query })
  },
)

function isEditableElement(target) {
  if (!target || typeof target.tagName !== 'string') return false
  const tag = target.tagName.toUpperCase()
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable)
}

function onKeydown(event) {
  if (event.key === 'Escape') {
    if (appState.imageViewer) {
      closeImage()
      return
    }
    if (appState.confirm) {
      resolveConfirm(false)
      return
    }
    if (appState.detail) {
      closeDetail()
    }
    return
  }

  if ((event.key === 'k' || event.key === 'K') && (event.ctrlKey || event.metaKey)) {
    event.preventDefault()
    appState.searchFocusTick += 1
    return
  }

  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !isEditableElement(event.target)) {
    event.preventDefault()
    appState.searchFocusTick += 1
  }
}

function onEnter(event) {
  handleEnter(event.detail)
}

onMounted(() => {
  applyPrefs()
  window.addEventListener('keydown', onKeydown)
  window.addEventListener('c001:enter', onEnter)

  window.__c001Ready = true
  const queue = Array.isArray(window.__c001EnterQueue) ? window.__c001EnterQueue : []
  const pending = queue.splice(0, queue.length)
  for (const action of pending) handleEnter(action)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  window.removeEventListener('c001:enter', onEnter)
})
</script>

<template>
  <div class="app-shell">
    <NavRail />
    <div class="app-main">
      <TopBar />
      <div class="app-content">
        <router-view v-slot="{ Component }">
          <KeepAlive :include="['HomeView', 'SearchView']">
            <component :is="Component" />
          </KeepAlive>
        </router-view>
        <DetailPanel v-if="appState.detail" />
      </div>
    </div>
    <ImageViewer />
    <ConfirmDialog />
    <Toast />
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  height: 100%;
  min-height: 0;
}

.app-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.app-content {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}
</style>
