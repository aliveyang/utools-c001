<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { appState, backDetail, bumpDetailRefresh, bumpRefresh, showToast } from '../stores/app.js'
import { prefs, setPref } from '../stores/prefs.js'
import { parseCoolapkTarget } from '../utils/links.js'
import { openTarget } from '../utils/navigation.js'

const route = useRoute()
const router = useRouter()
const keyword = ref(String(route.query.q || ''))
const inputRef = ref(null)

const isSearchRoute = computed(() => route.path.startsWith('/search'))

watch(
  () => route.query.q,
  (value) => {
    keyword.value = String(value || '')
  },
)

watch(
  () => appState.searchFocusTick,
  () => {
    if (!isSearchRoute.value && inputRef.value) {
      inputRef.value.focus()
      inputRef.value.select()
    }
  },
)

const systemDark = ref(
  typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches,
)
let mediaQuery = null

function syncSystemDark(event) {
  systemDark.value = Boolean(event && event.matches)
}

onMounted(() => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  syncSystemDark(mediaQuery)
  mediaQuery.addEventListener('change', syncSystemDark)
})

onBeforeUnmount(() => {
  if (mediaQuery) mediaQuery.removeEventListener('change', syncSystemDark)
  mediaQuery = null
})

const useDark = computed(() => {
  if (prefs.theme === 'dark') return true
  if (prefs.theme === 'light') return false
  return systemDark.value
})

function submitSearch() {
  const q = keyword.value.trim()
  if (!q) return
  const target = parseCoolapkTarget(q)
  if (target) {
    openTarget(target, router)
    return
  }
  router.push({ path: '/search', query: { q } })
}

function goBack() {
  if (appState.detail) {
    backDetail()
    return
  }
  router.back()
}

function refreshAll() {
  bumpRefresh()
  if (appState.detail) bumpDetailRefresh()
}

function toggleTheme() {
  setPref('theme', useDark.value ? 'light' : 'dark')
}

async function pasteLink() {
  if (typeof navigator === 'undefined' || !navigator.clipboard || !navigator.clipboard.readText) {
    showToast('当前环境不支持读取剪贴板', 'error')
    return
  }
  try {
    const text = await navigator.clipboard.readText()
    const match = /(?:https?:\/\/(?:www\.)?coolapk\.com\/[^\s"'<>]+|coolmarket:\/\/[^\s"'<>]+)/i.exec(text || '')
    const target = parseCoolapkTarget(match ? match[0] : text)
    if (!target) {
      showToast('剪贴板中没有可识别的酷安链接')
      return
    }
    openTarget(target, router)
  } catch {
    showToast('无法读取剪贴板，请确认已授权或直接在搜索框粘贴', 'error')
  }
}
</script>

<template>
  <header class="top-bar">
    <button class="icon-btn" type="button" title="返回" aria-label="返回" @click="goBack">←</button>

    <div v-if="!isSearchRoute" class="search-wrap">
      <input
        ref="inputRef"
        v-model="keyword"
        class="input search-input"
        type="search"
        placeholder="搜索酷安动态 / 应用 / 用户 / 话题（快捷键 /）"
        aria-label="全局搜索"
        @keydown.enter.prevent="submitSearch"
      />
    </div>
    <div v-else class="search-title">搜索酷安内容</div>

    <button class="icon-btn" type="button" title="解析剪贴板中的酷安链接" aria-label="粘贴链接" @click="pasteLink">
      粘贴链接
    </button>
    <button class="icon-btn" type="button" title="刷新当前列表与详情" aria-label="刷新" @click="refreshAll">刷新</button>
    <button class="icon-btn" type="button" title="切换主题" aria-label="切换主题" @click="toggleTheme">
      {{ useDark ? '浅色' : '深色' }}
    </button>
    <button class="icon-btn" type="button" title="设置" aria-label="设置" @click="router.push('/settings')">设置</button>
  </header>
</template>

<style scoped>
.top-bar {
  height: 54px;
  flex: 0 0 54px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
}

.icon-btn {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  border-radius: var(--radius-sm);
  padding: 5px 9px;
  font-size: 0.86em;
  white-space: nowrap;
}

.icon-btn:hover {
  background: var(--bg-muted);
  color: var(--text);
}

.search-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
}

.search-input {
  width: 100%;
  height: 34px;
  border-radius: 999px;
  padding: 0 14px;
}

.search-title {
  flex: 1;
  min-width: 0;
  font-weight: 600;
  font-size: 0.94em;
  color: var(--text-muted);
  padding-left: 4px;
}
</style>
