<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import RichText from '../components/RichText.vue'
import FeedList from '../components/FeedList.vue'
import ProxiedImage from '../components/ProxiedImage.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorState from '../components/ErrorState.vue'
import { api } from '../api/client.js'
import { setDetailTitle } from '../stores/app.js'

const props = defineProps({
  tag: { type: String, required: true },
  forceRefresh: { type: Boolean, default: false },
})

const detail = ref(null)
const loading = ref(false)
const error = ref('')
const activeKey = ref('topic:0')
const initialFeedForce = ref(props.forceRefresh)
let loadSeq = 0
let unmounted = false

const tabs = computed(() => (Array.isArray(detail.value?.tabList) ? detail.value.tabList.filter((tab) => tab && tab.url) : []))

const fetcher = computed(() => {
  if (!tabs.value.length) return null
  return (params) => api.topicDiscussions({
    tag: props.tag,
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
    const res = await api.topicDetail({ tag: props.tag, force: Boolean(force) })
    if (unmounted || current !== loadSeq) return
    if (res && res.message) throw new Error(res.message)
    if (!res || !res.data) throw new Error('话题不存在')
    detail.value = res.data
    setDetailTitle(res.data.title || props.tag)
    // 服务端用 selectedTab 指定默认 Tab（如“最近回复”）；首个 Tab 可能是品种等非动态列表。
    const list = Array.isArray(res.data.tabList) ? res.data.tabList.filter((tab) => tab && tab.url) : []
    const selected = String(res.data.selectedTab || '').trim()
    // selectedTab 为空时不能参与匹配，否则缺少 page_name 的 Tab 会被误判为默认项。
    const bySelected = selected
      ? list.findIndex((tab) => String(tab.page_name || tab.pageName || '') === selected)
      : -1
    const byTitle = list.findIndex((tab) => /回复|动态|讨论/.test(String(tab.title || '')))
    activeKey.value = 'topic:' + (bySelected >= 0 ? bySelected : byTitle >= 0 ? byTitle : 0)
  } catch (err) {
    if (!unmounted && current === loadSeq) {
      error.value = err.message || '加载话题失败'
    }
  } finally {
    if (!unmounted && current === loadSeq) {
      loading.value = false
    }
  }
}

watch(() => props.tag, () => load(props.forceRefresh))
onMounted(() => load(props.forceRefresh))
onBeforeUnmount(() => {
  unmounted = true
  loadSeq += 1
})
</script>

<template>
  <div class="topic-detail">
    <LoadingState v-if="loading" text="加载话题…" />
    <ErrorState v-else-if="error" :message="error" @retry="load(true)" />

    <template v-else-if="detail">
      <header class="topic-head">
        <ProxiedImage class="logo" :src="detail.logo || detail.tpic" />
        <div>
          <h2>{{ detail.title || props.tag }}</h2>
          <div class="muted meta">
            <span v-if="detail.follownum">关注 {{ detail.follownum }}</span>
            <span v-if="detail.commentnum">讨论 {{ detail.commentnum }}</span>
          </div>
        </div>
      </header>

      <RichText v-if="detail.description || detail.message" :html="detail.description || detail.message" />

      <div v-if="tabs.length" class="topic-tabs">
        <button
          v-for="(tab, index) in tabs"
          :key="tab.title + index"
          type="button"
          class="topic-tab"
          :class="{ active: activeKey === 'topic:' + index }"
          @click="initialFeedForce = false; activeKey = 'topic:' + index"
        >
          {{ tab.title }}
        </button>
      </div>

      <FeedList
        v-if="fetcher"
        :key="props.tag + ':' + activeKey"
        :fetcher="fetcher"
        :cache-key="'topic-disc:' + props.tag + ':' + activeKey"
        :force-initial="initialFeedForce"
        :listen-global-refresh="false"
        empty-text="该话题暂无讨论"
      />
      <p v-else class="note muted">该话题没有可用的讨论 Tab，请点击右上角「原文」查看。</p>
    </template>
  </div>
</template>

<style scoped>
.topic-detail {
  min-height: 100%;
}

.topic-head {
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
  font-size: 0.8em;
}

.topic-tabs {
  display: flex;
  gap: 4px;
  margin: 12px 0 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.topic-tabs::-webkit-scrollbar {
  display: none;
}

.topic-tab {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 0.82em;
  white-space: nowrap;
}

.topic-tab.active {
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
