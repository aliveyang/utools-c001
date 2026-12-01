<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import FeedList from '../components/FeedList.vue'
import ProxiedImage from '../components/ProxiedImage.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorState from '../components/ErrorState.vue'
import { api } from '../api/client.js'
import { setDetailTitle } from '../stores/app.js'

const props = defineProps({
  id: { type: String, required: true },
  forceRefresh: { type: Boolean, default: false },
})

const detail = ref(null)
const loading = ref(false)
const error = ref('')
const activeKey = ref('product:1')
const initialFeedForce = ref(props.forceRefresh)
let loadSeq = 0
let unmounted = false

const tabs = computed(() => (Array.isArray(detail.value?.tabList) ? detail.value.tabList.filter((tab) => tab && tab.url) : []))

const fetcher = computed(() => {
  if (!tabs.value.length) return null
  return (params) => api.productDiscussions({
    id: props.id,
    tabKey: activeKey.value,
    page: params.page,
    lastItem: params.lastItem,
    force: Boolean(params.force),
  })
})

async function load(force = props.forceRefresh) {
  const current = ++loadSeq
  loading.value = true
  error.value = ''
  initialFeedForce.value = Boolean(force)
  try {
    const res = await api.productDetail({ id: props.id, force: Boolean(force) })
    if (unmounted || current !== loadSeq) return
    if (res && res.message) throw new Error(res.message)
    if (!res || !res.data) throw new Error('数码吧不存在')
    detail.value = res.data
    if (res.data.title) setDetailTitle(res.data.title)
    // 优先使用服务端 selectedTab（如 feed 对应“讨论”），标题兜底，最后回退首个 Tab。
    const list = tabs.value
    const selected = String(res.data.selectedTab || '').trim()
    // selectedTab 为空时不能参与匹配，否则缺少 page_name 的 Tab 会被误判为默认项。
    const bySelected = selected
      ? list.findIndex((tab) => String(tab.page_name || tab.pageName || '') === selected)
      : -1
    const byTitle = list.findIndex((tab) => String(tab.title || '').includes('讨论'))
    activeKey.value = 'product:' + (bySelected >= 0 ? bySelected : byTitle >= 0 ? byTitle : 0)
  } catch (err) {
    if (!unmounted && current === loadSeq) {
      error.value = err.message || '加载数码吧失败'
    }
  } finally {
    if (!unmounted && current === loadSeq) {
      loading.value = false
    }
  }
}

watch(() => props.id, () => load(props.forceRefresh))
onMounted(() => load(props.forceRefresh))
onBeforeUnmount(() => {
  unmounted = true
  loadSeq += 1
})
</script>

<template>
  <div class="product-detail">
    <LoadingState v-if="loading" text="加载数码吧…" />
    <ErrorState v-else-if="error" :message="error" @retry="load(true)" />

    <template v-else-if="detail">
      <header class="product-head">
        <ProxiedImage class="logo" :src="detail.logo || detail.tpic" />
        <div>
          <h2>{{ detail.title || '数码吧' }}</h2>
          <div class="muted meta">
            <span v-if="detail.alias_title">{{ detail.alias_title }}</span>
            <span v-if="detail.follow_num">关注 {{ detail.follow_num }}</span>
            <span v-if="detail.feed_comment_num">讨论 {{ detail.feed_comment_num }}</span>
            <span v-if="detail.star_average_score">评分 {{ detail.star_average_score }}</span>
          </div>
        </div>
      </header>

      <div v-if="tabs.length" class="product-tabs">
        <button
          v-for="(tab, index) in tabs"
          :key="tab.title + index"
          type="button"
          class="product-tab"
          :class="{ active: activeKey === 'product:' + index }"
          @click="initialFeedForce = false; activeKey = 'product:' + index"
        >
          {{ tab.title }}
        </button>
      </div>

      <FeedList
        v-if="fetcher"
        :key="props.id + ':' + activeKey"
        :fetcher="fetcher"
        :cache-key="'product-disc:' + props.id + ':' + activeKey"
        :force-initial="initialFeedForce"
        :listen-global-refresh="false"
        empty-text="该分类暂无内容"
      />
      <p v-else class="note muted">该数码条目暂无可用的讨论分类。</p>
    </template>
  </div>
</template>

<style scoped>
.product-detail {
  min-height: 100%;
}

.product-head {
  display: flex;
  gap: 12px;
  align-items: center;
  margin-bottom: 12px;
}

.logo {
  width: 58px;
  height: 58px;
  border-radius: 14px;
  object-fit: cover;
  background: var(--bg-muted);
}

h2 {
  margin: 0 0 2px;
  font-size: 1.06em;
}

.meta {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 0.8em;
}

.product-tabs {
  display: flex;
  gap: 4px;
  margin: 12px 0 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.product-tabs::-webkit-scrollbar {
  display: none;
}

.product-tab {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.82em;
  white-space: nowrap;
}

.product-tab.active {
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.note {
  font-size: 0.78em;
  padding: 8px 10px;
  background: var(--bg-muted);
  border-radius: var(--radius-sm);
  margin: 12px 0;
}
</style>
