<script setup>
import { computed, nextTick, onActivated, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FeedList from '../components/FeedList.vue'
import { api } from '../api/client.js'
import { appState } from '../stores/app.js'
import { parseCoolapkTarget } from '../utils/links.js'
import { openTarget } from '../utils/navigation.js'
import { storageGet, storageSet } from '../utils/storage.js'

defineOptions({ name: 'SearchView' })

const route = useRoute()
const router = useRouter()
const inputRef = ref(null)

const types = [
  { key: 'feed', label: '动态' },
  { key: 'apk', label: '应用' },
  { key: 'game', label: '游戏' },
  { key: 'product', label: '数码' },
  { key: 'user', label: '用户' },
  { key: 'feedTopic', label: '话题' },
]

const type = ref('feed')
const sort = ref('')
const keyword = ref('')
const searchTick = ref(0)
const forceSearch = ref(false)
const storedHistory = storageGet('searchHistory.v1', [])
const history = ref(Array.isArray(storedHistory) ? storedHistory : [])

const query = computed(() => String(route.query.q || '').trim())

const fetcher = computed(() => {
  if (!query.value) return null
  return (params) => api.search({
    type: type.value,
    feedType: '',
    sort: type.value === 'feed' ? sort.value : '',
    keyword: query.value,
    pageType: null,
    pageParam: null,
    page: params.page,
    lastItem: params.lastItem,
    force: Boolean(params.force),
  })
})

function focusInput() {
  if (inputRef.value) {
    inputRef.value.focus()
    inputRef.value.select()
  }
}

watch(
  () => appState.searchFocusTick,
  async () => {
    if (!route.path.startsWith('/search')) return
    await nextTick()
    focusInput()
  },
)

onActivated(async () => {
  if (!query.value) {
    await nextTick()
    focusInput()
  }
})

function remember(value) {
  const q = String(value || '').trim()
  if (!q) return
  const next = [q, ...history.value.filter((entry) => entry !== q)].slice(0, 50)
  history.value = next
  storageSet('searchHistory.v1', next)
}

function submit() {
  const q = keyword.value.trim()
  if (!q) return
  const target = parseCoolapkTarget(q)
  if (target) {
    openTarget(target, router)
    return
  }
  if (q === query.value) {
    forceSearch.value = true
    searchTick.value += 1
  } else {
    forceSearch.value = false
    router.push({ path: '/search', query: { q } })
  }
  remember(q)
}

function useHistory(value) {
  keyword.value = value
  submit()
}

function switchType(key) {
  forceSearch.value = false
  type.value = key
  sort.value = ''
}

watch(
  () => route.query.q,
  (value) => {
    forceSearch.value = false
    keyword.value = String(value || '')
    if (value) remember(value)
  },
  { immediate: true },
)
</script>

<template>
  <section class="view-column">
    <div class="view-head search-head">
      <input
        ref="inputRef"
        v-model="keyword"
        class="input search-input"
        type="search"
        placeholder="输入关键词或酷安链接…"
        aria-label="搜索酷安内容"
        @keydown.enter.prevent="submit"
      />
      <button class="btn primary" type="button" @click="submit">搜索</button>
      <select v-if="type === 'feed'" v-model="sort" class="input sort-select" aria-label="排序方式" @change="forceSearch = false">
        <option value="">综合排序</option>
        <option value="dateline_desc">最新发布</option>
        <option value="popular">最多热度</option>
      </select>
    </div>

    <div class="type-tabs">
      <button
        v-for="item in types"
        :key="item.key"
        type="button"
        class="type-tab"
        :class="{ active: type === item.key }"
        @click="switchType(item.key)"
      >
        {{ item.label }}
      </button>
    </div>

    <div class="view-scroll">
      <div v-if="!query" class="search-empty">
        <h3>搜索酷安</h3>
        <p class="muted">输入关键词后回车；支持动态、应用、游戏、数码、用户与话题，也支持直接粘贴酷安链接打开。</p>
        <div v-if="history.length" class="history">
          <div class="history-head">
            <span class="muted">搜索历史</span>
            <button class="text-btn" type="button" @click="history = []; storageSet('searchHistory.v1', [])">清空</button>
          </div>
          <div class="chips">
            <button
              v-for="item in history"
              :key="item"
              type="button"
              class="chip clickable"
              @click="useHistory(item)"
            >
              {{ item }}
            </button>
          </div>
        </div>
      </div>

      <FeedList
        v-else
        :key="query + ':' + type + ':' + sort + ':' + searchTick"
        :fetcher="fetcher"
        :cache-key="'search:' + query + ':' + type + ':' + sort"
        :force-initial="forceSearch"
        empty-text="没有找到相关内容"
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
  flex: 0 0 54px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 16px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
}

.search-input {
  flex: 1;
  height: 34px;
}

.sort-select {
  padding: 5px 8px;
  font-size: 0.82em;
}

.type-tabs {
  flex: 0 0 42px;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 16px;
  overflow-x: auto;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
  scrollbar-width: none;
}

.type-tabs::-webkit-scrollbar {
  display: none;
}

.type-tab {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.82em;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
}

.type-tab.active {
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.view-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.search-empty {
  padding: 30px 20px;
  max-width: 620px;
}

.search-empty h3 {
  margin: 0 0 4px;
}

.search-empty p {
  margin: 0 0 18px;
  font-size: 0.86em;
}

.history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 0.82em;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.chip.clickable {
  border: 1px solid var(--border);
  background: var(--bg-elevated);
  cursor: pointer;
}

.chip.clickable:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.text-btn {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 0;
  font-size: 0.95em;
}
</style>
