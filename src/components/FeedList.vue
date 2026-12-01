<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import FeedCard from './FeedCard.vue'
import LoadingState from './LoadingState.vue'
import EmptyState from './EmptyState.vue'
import ErrorState from './ErrorState.vue'
import { appState } from '../stores/app.js'
import { deleteFeedCache, getFeedCache, setFeedCache } from '../stores/feed-cache.js'
import { openTarget } from '../utils/navigation.js'
import { createPaginator } from '../utils/paginator.js'

const props = defineProps({
  fetcher: { type: Function, required: true },
  emptyText: { type: String, default: '这里什么也没有' },
  cacheKey: { type: String, default: '' },
  listenGlobalRefresh: { type: Boolean, default: true },
  forceInitial: { type: Boolean, default: false },
})

const router = useRouter()
const rootRef = ref(null)
const sentinel = ref(null)
const showBackTop = ref(false)
let observer = null
let scrollEl = null
let cachedScrollTop = 0

const paginator = createPaginator({ fetchPage: (params) => props.fetcher(params) })
const { state, refresh, loadMore, snapshot, restore } = paginator

function open(target) {
  openTarget(target, router)
}

const itemKeys = new WeakMap()
let fallbackKey = 0

function idOf(item) {
  if (!item || typeof item !== 'object') return String(item)
  const cached = itemKeys.get(item)
  if (cached) return cached
  const id = item.id ?? item.entityId ?? item.uid
  const key = id !== undefined && id !== null
    ? String(id)
    : 'row:' + (item.entityTemplate || item.entityType || 'item') + ':' + (++fallbackKey)
  itemKeys.set(item, key)
  return key
}

function saveToCache() {
  if (!props.cacheKey || !state.items.length) return
  setFeedCache(props.cacheKey, {
    paginator: snapshot(),
    scrollTop: scrollEl ? scrollEl.scrollTop : cachedScrollTop,
  })
}

async function handleRefresh(force = false) {
  if (props.cacheKey) deleteFeedCache(props.cacheKey)
  cachedScrollTop = 0
  await refresh({ force: Boolean(force) })
  saveToCache()
}

async function handleLoadMore() {
  await loadMore()
  saveToCache()
}

function disconnectObserver() {
  if (observer) {
    observer.disconnect()
    observer = null
  }
}

watch(
  sentinel,
  (el) => {
    disconnectObserver()
    if (!el || typeof IntersectionObserver === 'undefined') return
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) handleLoadMore()
    }, { rootMargin: '240px 0px' })
    observer.observe(el)
  },
  { flush: 'post' },
)

function findScrollContainer() {
  const el = rootRef.value
  if (!el || !el.closest) return null
  return el.closest('.view-scroll, .detail-body')
}

function onScroll() {
  if (!scrollEl) return
  cachedScrollTop = scrollEl.scrollTop
  showBackTop.value = cachedScrollTop > 600
}

function scrollToTop() {
  if (!scrollEl) return
  scrollEl.scrollTo({ top: 0, behavior: 'smooth' })
}

onMounted(async () => {
  scrollEl = findScrollContainer()
  if (scrollEl) {
    scrollEl.addEventListener('scroll', onScroll, { passive: true })
  }

  if (!props.forceInitial) {
    const cached = props.cacheKey ? getFeedCache(props.cacheKey) : null
    if (cached && restore(cached.paginator)) {
      cachedScrollTop = cached.scrollTop || 0
      await nextTick()
      if (scrollEl && cachedScrollTop > 0) {
        scrollEl.scrollTop = cachedScrollTop
        onScroll()
      }
      return
    }
  }

  await handleRefresh(props.forceInitial)
})

onBeforeUnmount(() => {
  saveToCache()
  disconnectObserver()
  if (scrollEl) {
    scrollEl.removeEventListener('scroll', onScroll)
    scrollEl = null
  }
})

watch(() => appState.refreshTick, () => {
  // 首页/搜索被 KeepAlive 缓存时 DOM 会移出文档；隐藏页不应因顶栏刷新而预取。
  if (props.listenGlobalRefresh && rootRef.value?.isConnected) handleRefresh(true)
})
</script>

<template>
  <div ref="rootRef" class="feed-list">
    <ErrorState
      v-if="state.error && !state.items.length"
      :message="state.error.message"
      @retry="handleRefresh(true)"
    />
    <EmptyState
      v-else-if="!state.loading && state.end && !state.items.length"
      :text="emptyText"
    />
    <template v-else>
      <FeedCard
        v-for="item in state.items"
        :key="idOf(item)"
        :item="item"
        @open="open"
        @refresh="handleRefresh(true)"
      />

      <LoadingState v-if="state.loading" />

      <div ref="sentinel" class="sentinel"></div>

      <div v-if="state.error && state.items.length" class="inline-error">
        <span>{{ state.error.message }}</span>
        <button class="btn" type="button" @click="handleLoadMore">重试</button>
      </div>

      <button
        v-if="!state.end && !state.capped && !state.loading && state.items.length"
        class="btn load-more"
        type="button"
        @click="handleLoadMore"
      >
        加载更多
      </button>

      <div v-if="state.capped" class="end muted">
        已达单页上限（300 条），
        <button class="link-btn" type="button" @click="handleRefresh(true)">点击刷新</button>
        查看最新
      </div>
      <div v-else-if="state.end && state.items.length" class="end muted">没有更多了</div>
    </template>

    <button
      v-if="showBackTop"
      class="back-top"
      type="button"
      title="回到顶部"
      aria-label="回到顶部"
      @click="scrollToTop"
    >
      ↑
    </button>
  </div>
</template>

<style scoped>
.feed-list {
  padding: 12px 16px 24px;
}

.sentinel {
  height: 1px;
}

.inline-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 10px;
  color: var(--danger);
  font-size: 0.82em;
}

.load-more {
  display: block;
  margin: 8px auto 0;
}

.end {
  text-align: center;
  font-size: 0.78em;
  padding: 12px 0 4px;
}

.link-btn {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--accent);
}

.back-top {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  color: var(--text);
  box-shadow: var(--shadow);
  z-index: 15;
}

.back-top:hover {
  border-color: var(--accent);
  color: var(--accent);
}
</style>
