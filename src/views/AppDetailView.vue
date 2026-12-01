<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import RichText from '../components/RichText.vue'
import FeedCard from '../components/FeedCard.vue'
import ProxiedImage from '../components/ProxiedImage.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorState from '../components/ErrorState.vue'
import EmptyState from '../components/EmptyState.vue'
import { api } from '../api/client.js'
import { businessError } from '../utils/errors.js'
import { createPaginator } from '../utils/paginator.js'
import { normalizeImageUrl } from '../utils/links.js'
import { openImage, setDetailTitle } from '../stores/app.js'
import { openTarget } from '../utils/navigation.js'
import { relativeTime } from '../utils/time.js'

const props = defineProps({
  id: { type: String, required: true },
  forceRefresh: { type: Boolean, default: false },
})

const router = useRouter()

const detail = ref(null)
const loading = ref(false)
const error = ref('')
const commentSort = ref('')
let loadSeq = 0
let unmounted = false

const paginator = createPaginator({
  fetchPage: (params) => api.pageDataList({
    preset: 'apkComments',
    id: detail.value?.id || props.id,
    sort: commentSort.value,
    page: params.page,
    lastItem: params.lastItem,
    force: Boolean(params.force),
  }),
})
const { state, refresh, loadMore } = paginator

const screenshots = computed(() => {
  const raw = detail.value?.screenList
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(',')
      : []
  return list.map(normalizeImageUrl).filter(Boolean)
})

const introHtml = computed(() => detail.value?.introduce || detail.value?.description || '')
const changelogHtml = computed(() => detail.value?.changelog || '')

function formatDownloads(num) {
  const n = Number(num)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n >= 100000000) return (n / 100000000).toFixed(1) + ' 亿次下载'
  if (n >= 10000) return Math.round(n / 10000) + ' 万次下载'
  return n + ' 次下载'
}

async function load(force = props.forceRefresh) {
  const current = ++loadSeq
  loading.value = true
  error.value = ''
  try {
    const res = await api.apkDetail({ id: props.id, force: Boolean(force) })
    if (unmounted || current !== loadSeq) return
    if (res && res.message) throw businessError(res)
    if (!res || !res.data) throw new Error('应用不存在')
    detail.value = res.data
    if (res.data.title) setDetailTitle(res.data.title)
    refresh({ force: Boolean(force) })
  } catch (err) {
    if (!unmounted && current === loadSeq) {
      error.value = err.message || '加载应用失败'
    }
  } finally {
    if (!unmounted && current === loadSeq) {
      loading.value = false
    }
  }
}

function changeSort() {
  refresh()
}

function open(target) {
  openTarget(target, router)
}

watch(() => props.id, () => load(props.forceRefresh))
onMounted(() => load(props.forceRefresh))
onBeforeUnmount(() => {
  unmounted = true
  loadSeq += 1
})
</script>

<template>
  <div class="app-detail">
    <LoadingState v-if="loading" text="加载应用…" />
    <ErrorState v-else-if="error" :message="error" @retry="load(true)" />

    <template v-else-if="detail">
      <header class="app-head">
        <ProxiedImage class="logo" :src="detail.logo" />
        <div class="app-main">
          <h2>{{ detail.title || '应用' }}</h2>
          <div class="muted meta">
            <span v-if="detail.score && Number(detail.score) > 0" class="score-chip">★ {{ detail.score }}</span>
            <span v-if="detail.apkversionname">v{{ detail.apkversionname }}</span>
            <span v-if="detail.apksize">{{ detail.apksize }}</span>
            <span v-if="formatDownloads(detail.downnum)">{{ formatDownloads(detail.downnum) }}</span>
            <span v-if="detail.lastupdate">{{ relativeTime(detail.lastupdate) }}更新</span>
          </div>
          <div class="muted small">
            <span>{{ detail.apkname }}</span>
            <span v-if="detail.developername"> · {{ detail.developername }}</span>
          </div>
        </div>
      </header>

      <div v-if="screenshots.length" class="screens">
        <button
          v-for="(src, idx) in screenshots"
          :key="src + idx"
          type="button"
          class="screen-btn"
          @click="openImage(screenshots, idx)"
        >
          <ProxiedImage class="screen-img" :src="src" thumb />
        </button>
      </div>

      <section v-if="changelogHtml" class="app-section">
        <h3>更新日志</h3>
        <RichText :html="changelogHtml" />
      </section>

      <section v-if="introHtml" class="app-section">
        <h3>应用简介</h3>
        <RichText :html="introHtml" />
      </section>

      <p class="note muted">下载与安装包请在酷安网页版获取；本插件不提供静默下载。</p>

      <section class="comments">
        <div class="comments-head">
          <strong>应用评论</strong>
          <select v-model="commentSort" class="input sort-select" aria-label="评论排序" @change="changeSort">
            <option value="">最近回复</option>
            <option value="dateline_desc">最新发布</option>
            <option value="popular">热度排序</option>
          </select>
        </div>

        <FeedCard
          v-for="(item, idx) in state.items"
          :key="(item.id || item.entityId || 'row') + '-' + idx"
          :item="item"
          compact
          @open="open"
        />

        <LoadingState v-if="state.loading" text="加载评论…" />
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
        <div v-if="state.end && state.items.length" class="end muted">没有更多评论</div>
        <EmptyState v-if="!state.loading && !state.error && state.end && !state.items.length" text="暂无评论" />
      </section>
    </template>
  </div>
</template>

<style scoped>
.app-detail {
  min-height: 100%;
}

.app-head {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.logo {
  width: 60px;
  height: 60px;
  border-radius: 14px;
  object-fit: cover;
  background: var(--bg-muted);
  flex-shrink: 0;
}

.app-main {
  min-width: 0;
}

h2 {
  margin: 0 0 2px;
  font-size: 1.06em;
}

.meta {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  align-items: center;
  font-size: 0.8em;
}

.score-chip {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.small {
  font-size: 0.76em;
  margin-top: 3px;
  overflow-wrap: anywhere;
}

.screens {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  margin: 12px 0;
  padding-bottom: 4px;
}

.screen-btn {
  flex: 0 0 auto;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-muted);
}

.screen-img {
  height: 170px;
  width: auto;
  max-width: 240px;
  object-fit: cover;
  display: block;
}

.app-section {
  margin: 12px 0;
}

.app-section h3 {
  margin: 0 0 6px;
  font-size: 0.88em;
  color: var(--text-muted);
}

.note {
  font-size: 0.78em;
  padding: 8px 10px;
  background: var(--bg-muted);
  border-radius: var(--radius-sm);
  margin: 12px 0;
}

.comments-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 14px 0 8px;
}

.sort-select {
  padding: 3px 6px;
  font-size: 0.78em;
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
