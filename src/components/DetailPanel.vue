<script setup>
import { computed } from 'vue'
import { appState, backDetail, bumpDetailRefresh, closeDetail } from '../stores/app.js'
import { openExternalUrl } from '../utils/navigation.js'
import FeedDetailView from '../views/FeedDetailView.vue'
import UserDetailView from '../views/UserDetailView.vue'
import AppDetailView from '../views/AppDetailView.vue'
import TopicDetailView from '../views/TopicDetailView.vue'
import ProductDetailView from '../views/ProductDetailView.vue'
import PageDetailView from '../views/PageDetailView.vue'

const detail = computed(() => appState.detail)
const typeLabel = {
  feed: '动态',
  user: '用户',
  app: '应用',
  topic: '话题',
  product: '数码',
  page: '专题',
}

const headerText = computed(() => {
  if (!detail.value) return ''
  return appState.detailTitle || detail.value.id
})

const originalUrl = computed(() => {
  const value = detail.value
  if (!value) return ''
  if (value.type === 'feed') return 'https://www.coolapk.com/feed/' + encodeURIComponent(value.id)
  if (value.type === 'user') return 'https://www.coolapk.com/u/' + encodeURIComponent(value.id)
  if (value.type === 'app') return 'https://www.coolapk.com/apk/' + encodeURIComponent(value.id)
  if (value.type === 'topic') return 'https://www.coolapk.com/t/' + encodeURIComponent(value.id)
  // 数码等类型没有稳定的网页版直达地址，不提供误导性的「原文」入口。
  return ''
})

async function openOriginal() {
  if (!originalUrl.value) return
  await openExternalUrl(originalUrl.value, '在浏览器打开酷安原网页？')
}
</script>

<template>
  <aside v-if="detail" class="detail-panel" aria-label="详情面板">
    <header class="detail-head">
      <div class="head-title">
        <button
          v-if="appState.detailStack.length"
          type="button"
          class="btn ghost back-btn"
          title="返回上一详情"
          aria-label="返回上一详情"
          @click="backDetail"
        >
          ←
        </button>
        <span class="type-chip">{{ typeLabel[detail.type] || '详情' }}</span>
        <span class="head-id" :title="headerText">{{ headerText }}</span>
      </div>
      <div class="head-actions">
        <button type="button" class="btn ghost" title="刷新详情" aria-label="刷新详情" @click="bumpDetailRefresh">刷新</button>
        <button v-if="originalUrl" type="button" class="btn ghost" @click="openOriginal">原文</button>
        <button type="button" class="btn ghost" title="关闭详情 (Esc)" aria-label="关闭详情" @click="closeDetail">关闭</button>
      </div>
    </header>

    <div :key="'body:' + detail.type + ':' + detail.id + ':' + appState.detailRefreshTick" class="detail-body">
      <FeedDetailView v-if="detail.type === 'feed'" :key="'feed:' + detail.id" :id="detail.id" :rid="detail.rid" :force-refresh="appState.detailForceRefresh" />
      <UserDetailView v-else-if="detail.type === 'user'" :key="'user:' + detail.id" :uid="detail.id" :force-refresh="appState.detailForceRefresh" />
      <AppDetailView v-else-if="detail.type === 'app'" :key="'app:' + detail.id" :id="detail.id" :force-refresh="appState.detailForceRefresh" />
      <TopicDetailView v-else-if="detail.type === 'topic'" :key="'topic:' + detail.id" :tag="detail.id" :force-refresh="appState.detailForceRefresh" />
      <ProductDetailView v-else-if="detail.type === 'product'" :key="'product:' + detail.id" :id="detail.id" :force-refresh="appState.detailForceRefresh" />
      <PageDetailView v-else-if="detail.type === 'page'" :key="'page:' + detail.id" :page-key="detail.id" :title="detail.title || ''" :force-refresh="appState.detailForceRefresh" />
    </div>
  </aside>
</template>

<style scoped>
.detail-panel {
  width: var(--detail-width);
  flex: 0 0 var(--detail-width);
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-elevated);
  border-left: 1px solid var(--border);
  min-height: 0;
}

.detail-head {
  flex: 0 0 46px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 12px;
  border-bottom: 1px solid var(--border);
}

.head-title {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex: 1;
}

.back-btn {
  padding: 4px 6px;
  flex-shrink: 0;
}

.type-chip {
  padding: 1px 8px;
  border-radius: 999px;
  background: var(--accent-weak);
  color: var(--accent);
  font-size: 0.78em;
  flex-shrink: 0;
}

.head-id {
  color: var(--text-muted);
  font-size: 0.8em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.head-actions {
  display: flex;
  gap: 2px;
  flex-shrink: 0;
}

.head-actions .btn {
  padding: 4px 7px;
  font-size: 0.84em;
}

.detail-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 14px;
}

@media (max-width: 760px) {
  .detail-panel {
    position: absolute;
    inset: 0;
    width: 100%;
    z-index: 20;
    border-left: 0;
  }
}
</style>
