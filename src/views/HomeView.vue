<script setup>
import { computed, nextTick, onActivated, onDeactivated, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FeedList from '../components/FeedList.vue'
import LoadingState from '../components/LoadingState.vue'
import EmptyState from '../components/EmptyState.vue'
import ErrorState from '../components/ErrorState.vue'
import { api } from '../api/client.js'

defineOptions({ name: 'HomeView' })

const channelCache = {
  topic: null,
  product: null,
}
const savedSecondary = {
  topic: '',
  product: '',
}

const route = useRoute()
const router = useRouter()
const scrollRef = ref(null)
let savedScrollTop = 0

const tabs = [
  { key: 'top', label: '头条' },
  { key: 'rank', label: '热榜' },
  { key: 'topic', label: '话题' },
  { key: 'product', label: '数码' },
  { key: 'coolPic', label: '酷图' },
]

const activeTab = computed(() => {
  const key = String(route.params.tab || 'top')
  return tabs.some((tab) => tab.key === key) ? key : 'top'
})

const secondary = ref([])
const activeSecondary = ref('')
const secondaryLoading = ref(false)
const secondaryError = ref('')
let secondaryRequest = 0

const fetcher = computed(() => {
  const tab = activeTab.value
  if (tab === 'topic' || tab === 'product') {
    if (!activeSecondary.value) return null
    return (params) => api.topicFeed({
      preset: tab,
      key: activeSecondary.value,
      page: params.page,
      lastItem: params.lastItem,
      force: Boolean(params.force),
    })
  }
  return (params) => api.homeFeed({
    tab,
    page: params.page,
    firstItem: params.firstItem,
    lastItem: params.lastItem,
    firstLaunch: params.firstLaunch,
    force: Boolean(params.force),
  })
})

function pickSecondary(key) {
  activeSecondary.value = key
  if (activeTab.value === 'topic' || activeTab.value === 'product') {
    savedSecondary[activeTab.value] = key
  }
}

async function loadSecondary(force = false) {
  const current = ++secondaryRequest
  const tab = activeTab.value
  secondary.value = []
  activeSecondary.value = ''
  secondaryError.value = ''
  if (tab !== 'topic' && tab !== 'product') {
    secondaryLoading.value = false
    return
  }

  if (!force && Array.isArray(channelCache[tab]) && channelCache[tab].length) {
    secondary.value = channelCache[tab]
    const remembered = savedSecondary[tab]
    const match = secondary.value.find((item) => item.key === remembered)
    activeSecondary.value = match ? match.key : secondary.value[0].key
    secondaryLoading.value = false
    return
  }

  secondaryLoading.value = true
  try {
    const list = tab === 'topic'
      ? await api.topicTabs({ force })
      : await api.productCategories({ force })
    if (current !== secondaryRequest) return
    const normalized = Array.isArray(list) ? list : []
    channelCache[tab] = normalized
    secondary.value = normalized
    const remembered = savedSecondary[tab]
    const match = normalized.find((item) => item.key === remembered)
    if (match) activeSecondary.value = match.key
    else if (normalized[0]) activeSecondary.value = normalized[0].key
  } catch (error) {
    if (current === secondaryRequest) secondaryError.value = error.message || '加载频道失败'
  } finally {
    if (current === secondaryRequest) secondaryLoading.value = false
  }
}

function switchTab(key) {
  if (key === activeTab.value) return
  // 保留当前详情参数，避免切换频道时右侧详情被关闭。
  router.push({ path: '/home/' + key, query: route.query })
}

watch(
  () => activeTab.value,
  (tab) => {
    if (String(route.params.tab || '') !== tab && route.params.tab) {
      router.replace({ path: '/home/' + tab, query: route.query })
    }
    loadSecondary()
  },
  { immediate: true },
)

onDeactivated(() => {
  if (scrollRef.value) savedScrollTop = scrollRef.value.scrollTop
})

onActivated(async () => {
  if (savedScrollTop > 0 && scrollRef.value) {
    await nextTick()
    scrollRef.value.scrollTop = savedScrollTop
  }
})
</script>

<template>
  <section class="view-column">
    <div class="view-head">
      <div class="tabs">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          class="tab"
          :class="{ active: activeTab === tab.key }"
          @click="switchTab(tab.key)"
        >
          {{ tab.label }}
        </button>
      </div>
    </div>

    <div v-if="secondaryLoading" class="sub-loading">
      <span class="spin"></span>
    </div>
    <div v-else-if="secondary.length" class="sub-tabs">
      <button
        v-for="item in secondary"
        :key="item.key"
        type="button"
        class="sub-tab"
        :class="{ active: activeSecondary === item.key }"
        @click="pickSecondary(item.key)"
      >
        {{ item.title }}
      </button>
    </div>

    <div ref="scrollRef" class="view-scroll">
      <ErrorState
        v-if="secondaryError"
        :message="secondaryError"
        @retry="loadSecondary(true)"
      />
      <EmptyState
        v-else-if="!fetcher && !secondaryLoading && (activeTab === 'topic' || activeTab === 'product')"
        text="该频道暂无内容"
      />
      <LoadingState v-else-if="!fetcher" text="加载频道…" />
      <FeedList
        v-else
        :key="activeTab + ':' + activeSecondary"
        :fetcher="fetcher"
        :cache-key="'home:' + activeTab + ':' + activeSecondary"
        :empty-text="activeTab === 'top' ? '头条暂时没有内容' : '该频道暂时没有内容'"
      />
    </div>
  </section>
</template>

<style scoped>
.view-column {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.view-head {
  flex: 0 0 48px;
  display: flex;
  align-items: center;
  padding: 0 16px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
}

.tabs {
  display: flex;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.tabs::-webkit-scrollbar {
  display: none;
}

.tab {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 6px 11px;
  border-radius: 999px;
  font-size: 0.88em;
  white-space: nowrap;
}

.tab:hover {
  background: var(--bg-muted);
  color: var(--text);
}

.tab.active {
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.sub-tabs {
  flex: 0 0 42px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 16px;
  overflow-x: auto;
  border-bottom: 1px solid var(--border);
  background: var(--bg-elevated);
  scrollbar-width: none;
}

.sub-tabs::-webkit-scrollbar {
  display: none;
}

.sub-tab {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.82em;
  padding: 4px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.sub-tab.active {
  background: var(--bg-muted);
  color: var(--text);
  font-weight: 600;
}

.sub-loading {
  flex: 0 0 42px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.view-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}
</style>
