<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import FeedCard from '../components/FeedCard.vue'
import FeedList from '../components/FeedList.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorState from '../components/ErrorState.vue'
import EmptyState from '../components/EmptyState.vue'
import { api } from '../api/client.js'
import { businessError } from '../utils/errors.js'
import { createPaginator } from '../utils/paginator.js'
import { setDetailTitle } from '../stores/app.js'
import { openTarget } from '../utils/navigation.js'

const props = defineProps({
  pageKey: { type: String, required: true },
  title: { type: String, default: '' },
  forceRefresh: { type: Boolean, default: false },
})

const router = useRouter()
const loading = ref(false)
const error = ref('')
const subTabs = ref([])
const activeSubKey = ref('')
const initialFeedForce = ref(props.forceRefresh)
let loadSeq = 0
let unmounted = false

const paginator = createPaginator({
  fetchPage: (params) => api.pageByKey({
    key: props.pageKey,
    page: params.page,
    lastItem: params.lastItem,
    force: Boolean(params.force),
  }),
})
const { state, refresh, loadMore, restore } = paginator

const subFetcher = computed(() => {
  if (!activeSubKey.value) return null
  return (params) => api.pageByKey({
    key: activeSubKey.value,
    page: params.page,
    lastItem: params.lastItem,
    force: Boolean(params.force),
  })
})

function extractSubTabs(list) {
  const tabs = []
  const seen = new Set()
  for (const item of list || []) {
    if (!item || item.entityType !== 'card') continue
    if (item.entityTemplate !== 'iconTabLinkGridCard' && item.entityTemplate !== 'selectorLinkCard') continue
    for (const entity of item.entities || []) {
      if (!entity || !entity._pageKey || seen.has(entity._pageKey)) continue
      seen.add(entity._pageKey)
      tabs.push({ key: entity._pageKey, title: entity.title || '推荐' })
    }
  }
  return tabs
}

function open(target) {
  openTarget(target, router)
}

async function load(force = props.forceRefresh) {
  const current = ++loadSeq
  loading.value = true
  error.value = ''
  subTabs.value = []
  activeSubKey.value = ''
  initialFeedForce.value = Boolean(force)
  if (props.title) setDetailTitle(props.title)
  try {
    const res = await api.pageByKey({ key: props.pageKey, page: 1, force: Boolean(force) })
    if (unmounted || current !== loadSeq) return
    if (res && res.message) throw businessError(res)
    const list = Array.isArray(res && res.data) ? res.data : []

    const tabs = extractSubTabs(list)
    if (tabs.length) {
      subTabs.value = tabs
      activeSubKey.value = tabs[0].key
      if (!props.title) setDetailTitle(tabs[0].title)
      return
    }

    let lastItem = null
    for (let i = list.length - 1; i >= 0; i--) {
      const id = list[i] && (list[i].id ?? list[i].entityId ?? list[i].uid)
      if (id !== undefined && id !== null) {
        lastItem = id
        break
      }
    }
    restore({
      items: list,
      page: 2,
      lastItem,
      firstItem: null,
      firstLaunch: 0,
      end: list.length === 0,
      capped: false,
    })
  } catch (err) {
    if (!unmounted && current === loadSeq) {
      error.value = err.message || '加载页面失败'
    }
  } finally {
    if (!unmounted && current === loadSeq) {
      loading.value = false
    }
  }
}

watch(() => props.pageKey, () => load(props.forceRefresh))
onMounted(() => load(props.forceRefresh))
onBeforeUnmount(() => {
  unmounted = true
  loadSeq += 1
})
</script>

<template>
  <div class="page-detail">
    <LoadingState v-if="loading" text="加载专题…" />
    <ErrorState v-else-if="error" :message="error" @retry="load(true)" />

    <template v-else-if="subTabs.length">
      <div class="sub-tabs">
        <button
          v-for="tab in subTabs"
          :key="tab.key"
          type="button"
          class="sub-tab"
          :class="{ active: activeSubKey === tab.key }"
          @click="initialFeedForce = false; activeSubKey = tab.key"
        >
          {{ tab.title }}
        </button>
      </div>
      <FeedList
        v-if="subFetcher"
        :key="activeSubKey"
        :fetcher="subFetcher"
        :cache-key="'page-sub:' + activeSubKey"
        :force-initial="initialFeedForce"
        :listen-global-refresh="false"
        empty-text="该分类暂无内容"
      />
    </template>

    <template v-else>
      <FeedCard
        v-for="(item, idx) in state.items"
        :key="(item.id || item.entityId || item.uid || 'row') + '-' + idx"
        :item="item"
        compact
        @open="open"
        @refresh="load(true)"
      />
      <LoadingState v-if="state.loading" />
      <ErrorState
        v-if="state.error && !state.items.length"
        :message="state.error.message"
        @retry="refresh({ force: true })"
      />
      <div v-if="state.error && state.items.length" class="inline-error">
        <span>{{ state.error.message }}</span>
        <button class="btn" type="button" @click="loadMore">重试</button>
      </div>
      <button
        v-if="!state.end && !state.capped && state.items.length && !state.loading"
        class="btn load-more"
        type="button"
        @click="loadMore"
      >
        加载更多
      </button>
      <div v-if="state.end && state.items.length" class="end muted">没有更多了</div>
      <EmptyState v-if="!state.loading && !state.error && state.end && !state.items.length" text="暂无内容" />
    </template>
  </div>
</template>

<style scoped>
.page-detail {
  min-height: 100%;
}

.sub-tabs {
  display: flex;
  gap: 4px;
  margin-bottom: 10px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
  scrollbar-width: none;
}

.sub-tabs::-webkit-scrollbar {
  display: none;
}

.sub-tab {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.82em;
  white-space: nowrap;
}

.sub-tab.active {
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.inline-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 10px 0;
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
  padding: 10px 0;
}
</style>
