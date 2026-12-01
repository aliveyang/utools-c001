<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import FeedCard from '../components/FeedCard.vue'
import ProxiedImage from '../components/ProxiedImage.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorState from '../components/ErrorState.vue'
import EmptyState from '../components/EmptyState.vue'
import { api } from '../api/client.js'
import { createPaginator } from '../utils/paginator.js'
import { setDetailTitle } from '../stores/app.js'
import { openTarget } from '../utils/navigation.js'
import { loadImage, releaseImage, retainImage } from '../utils/image-cache.js'

const props = defineProps({
  uid: { type: String, required: true },
  forceRefresh: { type: Boolean, default: false },
})

const router = useRouter()

const space = ref(null)
const loading = ref(false)
const error = ref('')
let loadSeq = 0
let coverSeq = 0
let unmounted = false
let heldCover = ''

const paginator = createPaginator({
  fetchPage: (params) => api.userFeeds({
    uid: props.uid,
    page: params.page,
    lastItem: params.lastItem,
    force: Boolean(params.force),
  }),
})
const { state, refresh, loadMore } = paginator

const cover = computed(() => space.value?.cover || '')
const coverData = ref('')

function releaseCover() {
  if (!heldCover) return
  releaseImage(heldCover)
  heldCover = ''
}

watch(cover, async (url) => {
  const current = ++coverSeq
  releaseCover()
  coverData.value = ''
  if (!url) return
  const blobUrl = await loadImage(url, false)
  if (unmounted || current !== coverSeq || !blobUrl) return
  retainImage(blobUrl)
  heldCover = blobUrl
  coverData.value = blobUrl
}, { immediate: true })

async function load(force = props.forceRefresh) {
  const current = ++loadSeq
  loading.value = true
  error.value = ''
  try {
    const res = await api.userSpace({ uid: props.uid, force: Boolean(force) })
    if (unmounted || current !== loadSeq) return
    if (res && res.message) throw new Error(res.message)
    if (!res || !res.data) throw new Error('用户不存在')
    space.value = res.data
    const name = res.data.displayUsername || res.data.username || ''
    if (name) setDetailTitle(name)
    refresh({ force: Boolean(force) })
  } catch (err) {
    if (!unmounted && current === loadSeq) {
      error.value = err.message || '加载用户失败'
    }
  } finally {
    if (!unmounted && current === loadSeq) {
      loading.value = false
    }
  }
}

function open(target) {
  openTarget(target, router)
}

watch(() => props.uid, () => load(props.forceRefresh))
onMounted(() => load(props.forceRefresh))
onBeforeUnmount(() => {
  unmounted = true
  loadSeq += 1
  coverSeq += 1
  releaseCover()
})
</script>

<template>
  <div class="user-detail">
    <LoadingState v-if="loading" text="加载用户…" />
    <ErrorState v-else-if="error" :message="error" @retry="load(true)" />

    <template v-else-if="space">
      <div
        class="cover"
        :style="coverData && coverData.startsWith('blob:') ? { backgroundImage: `url(&quot;${coverData}&quot;)` } : {}"
      ></div>

      <div class="profile">
        <ProxiedImage class="avatar" kind="avatar" :src="space.userAvatar" />
        <div class="profile-main">
          <div class="name-line">
            <h2>{{ space.displayUsername || space.username || '酷安用户' }}</h2>
            <span v-if="space.level" class="chip">Lv.{{ space.level }}</span>
          </div>
          <p class="muted bio">{{ space.bio || '这个人很懒，什么也没写。' }}</p>
          <div class="stats">
            <span>粉丝 {{ space.fans ?? 0 }}</span>
            <span>关注 {{ space.follow ?? 0 }}</span>
            <span>动态 {{ space.feed ?? 0 }}</span>
          </div>
        </div>
      </div>

      <h3 class="section-title">TA 的动态</h3>

      <FeedCard
        v-for="item in state.items"
        :key="item.id || item.entityId"
        :item="item"
        compact
        @open="open"
      />

      <LoadingState v-if="state.loading" text="加载动态…" />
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
      <div v-if="state.end && state.items.length" class="end muted">没有更多动态</div>
      <EmptyState v-if="state.end && !state.items.length" text="暂无动态" />
    </template>
  </div>
</template>

<style scoped>
.user-detail {
  min-height: 100%;
}

.cover {
  height: 96px;
  border-radius: var(--radius);
  background: linear-gradient(135deg, var(--accent-weak), var(--bg-muted));
  background-size: cover;
  background-position: center;
}

.profile {
  display: flex;
  gap: 12px;
  margin-top: -24px;
  padding: 0 4px;
}

.avatar {
  width: 64px;
  height: 64px;
  border-radius: 50%;
  border: 3px solid var(--bg-elevated);
  object-fit: cover;
  background: var(--bg-muted);
}

.profile-main {
  flex: 1;
  min-width: 0;
  padding-top: 26px;
}

.name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

h2 {
  margin: 0;
  font-size: 1.06em;
}

.bio {
  margin: 4px 0 6px;
  font-size: 0.84em;
}

.stats {
  display: flex;
  gap: 14px;
  color: var(--text-muted);
  font-size: 0.8em;
}

.section-title {
  margin: 16px 0 8px;
  font-size: 0.9em;
  color: var(--text-muted);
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
