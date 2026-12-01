<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import RichText from '../components/RichText.vue'
import MediaGrid from '../components/MediaGrid.vue'
import VoteCard from '../components/VoteCard.vue'
import ReplyItem from '../components/ReplyItem.vue'
import ProxiedImage from '../components/ProxiedImage.vue'
import LoadingState from '../components/LoadingState.vue'
import ErrorState from '../components/ErrorState.vue'
import EmptyState from '../components/EmptyState.vue'
import { api } from '../api/client.js'
import { businessError, isCaptchaError } from '../utils/errors.js'
import { classifyLink, normalizeImageUrl, parseCoolapkTarget } from '../utils/links.js'
import { plainText } from '../utils/rich-text.js'
import { createPaginator } from '../utils/paginator.js'
import { addHistory, isFavorite, libraryVersion, toggleFavorite } from '../utils/library.js'
import { confirmDialog, openDetail, openImage, setDetailTitle, showToast } from '../stores/app.js'
import { relativeTime } from '../utils/time.js'

const props = defineProps({
  id: { type: [String, Number], required: true },
  rid: { type: [String, Number], default: null },
})

const router = useRouter()
const detail = ref(null)
const loading = ref(false)
const error = ref('')
const commentSort = ref('lastupdate_desc')
const onlyAuthor = ref(false)
const replySentinel = ref(null)
const acquiringDuid = ref(false)

let loadSeq = 0
let unmounted = false
let replyObserver = null
const nestedState = reactive({})
const nestedLoadingIds = reactive(new Set())

const favorited = computed(() => {
  libraryVersion.favorites
  return detail.value ? isFavorite(detail.value.id) : false
})

const replyPaginator = createPaginator({
  captureFirstItem: true,
  fetchPage: (params) => api.feedReplies({
    id: String(props.id),
    listType: commentSort.value,
    page: params.page,
    firstItem: params.firstItem,
    lastItem: params.lastItem,
    discussMode: 1,
    feedType: detail.value?.feedType || 'feed',
    blockStatus: 0,
    fromFeedAuthor: onlyAuthor.value ? 1 : 0,
  }),
})

const { state: replyState, refresh: refreshReplies, loadMore: loadMoreReplies } = replyPaginator

const pics = computed(() => {
  const item = detail.value
  if (!item) return []
  if (Array.isArray(item.picArr) && item.picArr.length) return item.picArr
  if (item.pic) return [item.pic]
  return []
})

const articleBlocks = computed(() => {
  const raw = detail.value?.message_raw_output
  if (!raw || typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((block) => block && typeof block === 'object')
  } catch {
    return []
  }
})

const articleImages = computed(() => {
  return articleBlocks.value
    .filter((block) => block.type === 'image' && block.url)
    .map((block) => normalizeImageUrl(block.url))
    .filter(Boolean)
})

const relations = computed(() => (Array.isArray(detail.value?.relationRows) ? detail.value.relationRows.filter(Boolean) : []))
const quoteFeed = computed(() => detail.value?.sourceFeed || detail.value?.forwardSourceFeed || null)
const quoteThumb = computed(() => {
  const q = quoteFeed.value
  if (!q) return ''
  if (Array.isArray(q.picArr) && q.picArr.length) return q.picArr[0]
  return q.pic || q.coverPic || ''
})
const hasExtraLink = computed(() => Boolean(detail.value?.extra_title || detail.value?.extra_url))

const previewReplies = computed(() => {
  const item = detail.value
  if (!item) return []
  if (Array.isArray(item.topReplyRows) && item.topReplyRows.length) return item.topReplyRows
  if (Array.isArray(item.replyRows) && item.replyRows.length) return item.replyRows
  return []
})

const commentNotice = computed(() => {
  const current = replyState.error
  if (!current) return ''
  if (isCaptchaError(current.raw)) {
    return '酷安评论接口当前触发人机验证，可尝试刷新设备标识后重试，或在浏览器查看原文评论。'
  }
  if (/升级到新版|评论接口异常/.test(current.message || '')) {
    return '酷安服务端对当前评论接口启用了新版客户端限制，可尝试刷新设备标识后重试，或在浏览器查看原文评论。'
  }
  return ''
})
const shownReplies = computed(() => (replyState.items.length ? replyState.items : previewReplies.value))
const usingPreview = computed(() => replyState.items.length === 0 && previewReplies.value.length > 0)
const noticeTitle = computed(() => (usingPreview.value ? '完整评论列表受限' : '后续评论加载受限'))

function disconnectReplyObserver() {
  if (replyObserver) {
    replyObserver.disconnect()
    replyObserver = null
  }
}

watch(
  replySentinel,
  (el) => {
    disconnectReplyObserver()
    if (!el || typeof IntersectionObserver === 'undefined') return
    replyObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !commentNotice.value && replyState.items.length) {
        loadMoreReplies()
      }
    }, { rootMargin: '180px 0px' })
    replyObserver.observe(el)
  },
  { flush: 'post' },
)

function clearNestedState() {
  for (const key of Object.keys(nestedState)) {
    delete nestedState[key]
  }
  nestedLoadingIds.clear()
}

function resetAndRefreshReplies() {
  clearNestedState()
  refreshReplies()
}

async function load() {
  const current = ++loadSeq
  loading.value = true
  error.value = ''
  detail.value = null
  clearNestedState()
  try {
    const res = await api.feedDetail({ id: props.id, rid: props.rid || null })
    if (unmounted || current !== loadSeq) return
    if (res && res.message) throw businessError(res)
    if (!res || !res.data) throw new Error('动态不存在或已被删除')
    detail.value = res.data
    const title = res.data.message_title || res.data.username || res.data.userInfo?.username || ''
    if (title) setDetailTitle(title)
    addHistory(detail.value)
    resetAndRefreshReplies()
  } catch (err) {
    if (!unmounted && current === loadSeq) {
      error.value = err.message || '加载动态失败'
    }
  } finally {
    if (!unmounted && current === loadSeq) {
      loading.value = false
    }
  }
}

function toggleAuthorOnly() {
  onlyAuthor.value = !onlyAuthor.value
  resetAndRefreshReplies()
}

function openTarget(target) {
  if (!target) return
  if (target.type === 'search') {
    router.push({ path: '/search', query: { q: target.keyword } })
    return
  }
  openDetail(target)
}

function openUser() {
  const uid = detail.value?.uid
  if (uid) openTarget({ type: 'user', id: String(uid) })
}

function openArticleImage(rawUrl) {
  const normalized = normalizeImageUrl(rawUrl)
  if (!normalized) return
  const index = articleImages.value.indexOf(normalized)
  openImage(articleImages.value, index >= 0 ? index : 0)
}

function goRelation(row) {
  if (!row) return
  if (row.url) {
    const parsed = parseCoolapkTarget(row.url)
    if (parsed) {
      openTarget(parsed)
      return
    }
  }
  if (row._pageKey) {
    openTarget({ type: 'page', id: row._pageKey, title: row.title || '' })
    return
  }
  showToast('该标签暂不支持跳转')
}

function openQuote() {
  const q = quoteFeed.value
  if (!q) return
  if (q.url) {
    const parsed = parseCoolapkTarget(q.url)
    if (parsed) {
      openTarget(parsed)
      return
    }
  }
  if (q.id) openTarget({ type: 'feed', id: String(q.id) })
}

async function openShareUrl(rawUrl) {
  const url = String(rawUrl || '').trim()
  if (!url) return
  const info = classifyLink(url)
  if (info.kind === 'internal') {
    openTarget(info.target)
    return
  }
  if (info.kind === 'external') {
    if (!(await confirmDialog('在浏览器打开该链接？\n' + info.url))) return
    try {
      await api.openExternal(info.url)
    } catch (err) {
      showToast(err.message || '打开失败', 'error')
    }
    return
  }
  showToast('不支持的链接')
}

async function openOriginalFeed() {
  const url = 'https://www.coolapk.com/feed/' + encodeURIComponent(props.id)
  if (!(await confirmDialog('在浏览器打开酷安原网页查看完整内容与评论？'))) return
  try {
    await api.openExternal(url)
  } catch (err) {
    showToast(err.message || '打开失败', 'error')
  }
}

async function refreshDeviceAndReplies() {
  if (acquiringDuid.value) return
  acquiringDuid.value = true
  try {
    await api.acquireDuid()
    showToast('已更新设备标识，正在重新加载评论')
    refreshReplies()
  } catch (err) {
    showToast(err.message || '更新设备标识失败', 'error')
  } finally {
    acquiringDuid.value = false
  }
}

async function copyLink() {
  try {
    await api.copyText('https://www.coolapk.com/feed/' + encodeURIComponent(props.id))
    showToast('已复制动态链接')
  } catch (err) {
    showToast(err.message || '复制失败', 'error')
  }
}

function toggleFav() {
  if (!detail.value) return
  const added = toggleFavorite(detail.value)
  showToast(added ? '已加入本地收藏' : '已取消收藏')
}

async function loadMoreNested(reply) {
  if (!reply || !reply.id) return
  const replyId = String(reply.id)
  if (nestedLoadingIds.has(replyId)) return
  nestedLoadingIds.add(replyId)

  const state = nestedState[replyId]
  const page = state ? state.page : 1
  const firstItem = page > 1 && state ? state.firstItem : null
  const lastItem = page > 1 && state ? state.lastItem : null
  const existing = state ? state.rows : (Array.isArray(reply.replyRows) ? reply.replyRows : [])
  const currentSeq = loadSeq

  try {
    const res = await api.reply2Reply({ id: replyId, page, firstItem, lastItem })
    if (unmounted || currentSeq !== loadSeq) return
    if (res && res.message) throw businessError(res)
    const list = Array.isArray(res?.data) ? res.data : []

    let merged
    let addedCount = 0
    if (page === 1 && list.length) {
      const seen = new Set()
      merged = []
      for (const item of list) {
        if (item && item.id !== undefined && item.id !== null) {
          const key = String(item.id)
          if (seen.has(key)) continue
          seen.add(key)
        }
        merged.push(item)
      }
      for (const item of existing) {
        if (item && item.id !== undefined && item.id !== null) {
          const key = String(item.id)
          if (seen.has(key)) continue
          seen.add(key)
        }
        merged.push(item)
      }
      addedCount = merged.length - existing.length
    } else {
      const seen = new Set(existing.map((item) => String(item.id)))
      const appended = []
      for (const item of list) {
        if (item && item.id !== undefined && item.id !== null) {
          const key = String(item.id)
          if (seen.has(key)) continue
          seen.add(key)
        }
        appended.push(item)
      }
      addedCount = appended.length
      merged = existing.concat(appended)
    }

    const firstId = list.length && list[0] && list[0].id !== undefined && list[0].id !== null
      ? String(list[0].id)
      : null
    const lastId = list.length && list[list.length - 1] && list[list.length - 1].id !== undefined && list[list.length - 1].id !== null
      ? String(list[list.length - 1].id)
      : null
    const nextFirstItem = page === 1 ? firstId : (state ? state.firstItem : firstId)
    const nextLastItem = lastId || (state ? state.lastItem : null)

    let nextMore
    if (!list.length || (page > 1 && addedCount === 0)) {
      nextMore = 0
    } else if (Number(reply.replynum) > 0) {
      nextMore = Math.max(0, Number(reply.replynum) - merged.length)
    } else {
      const prevMore = Number(state ? state.more : (reply.replyRowsMore || 0))
      nextMore = Math.max(0, prevMore - Math.max(0, addedCount))
    }

    nestedState[replyId] = {
      rows: merged,
      more: nextMore,
      page: page + 1,
      firstItem: nextFirstItem,
      lastItem: nextLastItem,
    }
    if (!list.length && page === 1) showToast('没有更多回复')
  } catch (err) {
    if (!unmounted && currentSeq === loadSeq) {
      showToast(err.message || '加载回复失败', 'error')
    }
  } finally {
    nestedLoadingIds.delete(replyId)
  }
}

watch(() => props.id, load)
onMounted(load)
onBeforeUnmount(() => {
  unmounted = true
  loadSeq += 1
  disconnectReplyObserver()
})
</script>

<template>
  <div class="feed-detail">
    <LoadingState v-if="loading" text="加载动态…" />
    <ErrorState v-else-if="error" :message="error" @retry="load" />

    <template v-else-if="detail">
      <header class="author">
        <ProxiedImage
          class="avatar"
          kind="avatar"
          :src="detail.userAvatar || detail.userInfo?.userAvatar"
          @click="openUser"
        />
        <div class="author-main">
          <button class="name" type="button" @click="openUser">
            {{ detail.username || detail.userInfo?.username || '酷安用户' }}
          </button>
          <div class="muted meta">
            {{ relativeTime(detail.dateline) }}
            <span v-if="detail.deviceTitle"> · {{ detail.deviceTitle }}</span>
            <span v-if="detail.feedType === 'feedArticle'" class="chip">文章</span>
            <span v-else-if="detail.feedType === 'video'" class="chip">视频</span>
          </div>
        </div>
        <button class="btn ghost" type="button" @click="toggleFav">
          {{ favorited ? '已收藏' : '收藏' }}
        </button>
      </header>

      <h2 v-if="detail.message_title" class="title">{{ detail.message_title }}</h2>

      <div v-if="detail.feedType === 'video'" class="video-notice">
        <span class="muted">该动态包含视频，暂不支持内嵌播放</span>
        <button class="btn" type="button" @click="openOriginalFeed">打开原文观看</button>
      </div>

      <!-- 长文图文混排（message_raw_output） -->
      <div v-if="articleBlocks.length" class="article-blocks">
        <template v-for="(block, idx) in articleBlocks" :key="idx">
          <RichText v-if="block.type === 'text' && block.message" :html="block.message" />
          <figure v-else-if="block.type === 'image' && block.url" class="article-figure">
            <ProxiedImage
              class="article-img"
              :src="block.url"
              thumb
              @click="openArticleImage(block.url)"
            />
            <figcaption v-if="block.description" class="muted caption">{{ block.description }}</figcaption>
          </figure>
          <button
            v-else-if="block.type === 'shareUrl' && block.url"
            type="button"
            class="extra-link-card"
            @click="openShareUrl(block.url)"
          >
            <ProxiedImage v-if="block.logo" class="extra-pic" :src="block.logo" thumb />
            <div class="extra-main">
              <strong>{{ block.title || block.url }}</strong>
              <span class="muted">{{ block.url }}</span>
            </div>
          </button>
          <RichText v-else-if="block.message" :html="block.message" />
        </template>
      </div>

      <template v-else>
        <RichText :html="detail.message" />
        <MediaGrid v-if="pics.length" :urls="pics" />
      </template>

      <div v-if="quoteFeed" class="quote-box" @click="openQuote">
        <div class="quote-main">
          <span class="quote-author">@{{ quoteFeed.username || quoteFeed.userInfo?.username || '酷安用户' }}</span>
          <p class="quote-text">{{ quoteFeed.message_title || plainText(quoteFeed.message, 140) || '查看原动态' }}</p>
        </div>
        <ProxiedImage v-if="quoteThumb" class="quote-thumb" :src="quoteThumb" thumb />
      </div>

      <button v-if="hasExtraLink" type="button" class="extra-link-card" @click="openShareUrl(detail.extra_url)">
        <ProxiedImage v-if="detail.extra_pic" class="extra-pic" :src="detail.extra_pic" thumb />
        <div class="extra-main">
          <strong>{{ detail.extra_title || detail.extra_url }}</strong>
          <span v-if="detail.extra_info" class="muted">{{ detail.extra_info }}</span>
        </div>
      </button>

      <VoteCard v-if="detail.vote" :vote="detail.vote" />

      <div v-if="relations.length" class="relations">
        <button
          v-for="row in relations"
          :key="(row.id || row.title) + '-rel'"
          type="button"
          class="relation-chip"
          @click="goRelation(row)"
        >
          {{ row.title }}
        </button>
      </div>

      <div class="stats">
        <span>赞 {{ detail.likenum || 0 }}</span>
        <span>评论 {{ detail.replynum || detail.commentnum || 0 }}</span>
        <span v-if="detail.forwardnum">转发 {{ detail.forwardnum }}</span>
        <span v-if="detail.favnum">收藏 {{ detail.favnum }}</span>
        <span class="spacer"></span>
        <button class="text-btn" type="button" @click="copyLink">复制链接</button>
      </div>

      <section class="comments">
        <div class="comments-head">
          <strong>评论 {{ detail.replynum || detail.commentnum || '' }}</strong>
          <div class="comment-filters">
            <button
              type="button"
              class="filter-btn"
              :class="{ active: onlyAuthor }"
              @click="toggleAuthorOnly"
            >
              只看楼主
            </button>
            <select v-model="commentSort" class="input sort-select" aria-label="评论排序" @change="resetAndRefreshReplies">
              <option value="lastupdate_desc">最新</option>
              <option value="popular">热门</option>
            </select>
          </div>
        </div>

        <div v-if="commentNotice" class="captcha-notice">
          <strong>{{ noticeTitle }}</strong>
          <p class="muted">{{ commentNotice }}</p>
          <p v-if="usingPreview" class="muted">以下为动态详情自带的热门回复预览。</p>
          <div class="notice-actions">
            <button
              class="btn primary notice-btn"
              type="button"
              :disabled="acquiringDuid"
              @click="refreshDeviceAndReplies"
            >
              {{ acquiringDuid ? '正在更新…' : '刷新设备标识并重试' }}
            </button>
            <button class="btn notice-btn" type="button" @click="openOriginalFeed">在浏览器查看原文评论</button>
          </div>
        </div>

        <ErrorState
          v-else-if="replyState.error && !shownReplies.length"
          :message="replyState.error.message"
          @retry="refreshReplies"
        />

        <ReplyItem
          v-for="reply in shownReplies"
          :key="reply.id"
          :reply="reply"
          :rows="nestedState[String(reply.id)]?.rows ?? null"
          :more="nestedState[String(reply.id)]?.more ?? null"
          :loading-more="nestedLoadingIds.has(String(reply.id))"
          @more="loadMoreNested"
        />
        <LoadingState v-if="replyState.loading" text="加载评论…" />
        <div ref="replySentinel" class="sentinel"></div>
        <div v-if="replyState.error && shownReplies.length && !commentNotice" class="inline-error">
          <span>{{ replyState.error.message }}</span>
          <button class="btn" type="button" @click="loadMoreReplies">重试</button>
        </div>
        <button
          v-if="!commentNotice && !replyState.end && !replyState.loading && replyState.items.length"
          class="btn load-more"
          type="button"
          @click="loadMoreReplies"
        >
          加载更多评论
        </button>
        <div v-if="!commentNotice && replyState.end && replyState.items.length" class="muted end">没有更多评论</div>
        <EmptyState
          v-if="!commentNotice && !replyState.error && replyState.end && !shownReplies.length"
          text="暂无评论"
        />
      </section>
    </template>
  </div>
</template>

<style scoped>
.feed-detail {
  min-height: 100%;
}

.author {
  display: flex;
  align-items: center;
  gap: 9px;
}

.avatar {
  width: 38px;
  height: 38px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--bg-muted);
  cursor: pointer;
}

.author-main {
  flex: 1;
  min-width: 0;
}

.name {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--text);
  font-weight: 600;
}

.name:hover {
  color: var(--accent);
}

.meta {
  font-size: 0.78em;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.title {
  margin: 12px 0 8px;
  font-size: 1.08em;
  line-height: 1.45;
}

.video-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 10px 0;
  padding: 9px 11px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  font-size: 0.82em;
}

.article-blocks {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.article-figure {
  margin: 0;
}

.article-img {
  width: 100%;
  max-height: 460px;
  object-fit: contain;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  cursor: zoom-in;
  display: block;
}

.caption {
  margin-top: 4px;
  font-size: 0.78em;
  text-align: center;
}

.quote-box {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  border-left: 3px solid var(--accent);
  cursor: pointer;
}

.quote-main {
  flex: 1;
  min-width: 0;
}

.quote-author {
  font-size: 0.82em;
  font-weight: 600;
  color: var(--accent);
}

.quote-text {
  margin: 3px 0 0;
  font-size: 0.84em;
  color: var(--text-muted);
}

.quote-thumb {
  width: 58px;
  height: 58px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.extra-link-card {
  width: 100%;
  margin-top: 10px;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  display: flex;
  align-items: center;
  gap: 10px;
  text-align: left;
}

.extra-link-card:hover {
  border-color: var(--accent);
}

.extra-pic {
  width: 42px;
  height: 42px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.extra-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.extra-main strong {
  font-size: 0.86em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.extra-main span {
  font-size: 0.76em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.relations {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.relation-chip {
  border: 1px solid var(--border);
  background: var(--bg-muted);
  color: var(--text-muted);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 0.78em;
}

.relation-chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.stats {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 0;
  padding: 8px 0;
  border-top: 1px solid var(--border);
  border-bottom: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 0.8em;
}

.spacer {
  flex: 1;
}

.text-btn {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  padding: 0;
  font-size: 0.95em;
}

.text-btn:hover {
  color: var(--accent);
}

.comments {
  margin-top: 4px;
}

.comments-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.comment-filters {
  display: flex;
  align-items: center;
  gap: 6px;
}

.filter-btn {
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  border-radius: var(--radius-sm);
  padding: 3px 8px;
  font-size: 0.78em;
}

.filter-btn.active {
  border-color: var(--accent);
  background: var(--accent-weak);
  color: var(--accent);
}

.sort-select {
  padding: 3px 6px;
  font-size: 0.78em;
}

.sentinel {
  height: 1px;
}

.captcha-notice {
  padding: 12px;
  border-radius: var(--radius-sm);
  background: var(--danger-weak);
  border: 1px solid color-mix(in srgb, var(--danger) 30%, var(--border));
  margin: 10px 0;
}

.captcha-notice strong {
  color: var(--danger);
  font-size: 0.9em;
}

.captcha-notice p {
  margin: 4px 0 0;
  font-size: 0.82em;
}

.notice-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.notice-btn {
  margin-top: 9px;
  font-size: 0.82em;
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
