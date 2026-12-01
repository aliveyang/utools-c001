<script setup>
import { computed } from 'vue'
import RichText from './RichText.vue'
import MediaGrid from './MediaGrid.vue'
import ProxiedImage from './ProxiedImage.vue'
import { parseCoolapkTarget } from '../utils/links.js'
import { openLink } from '../utils/navigation.js'
import { plainText } from '../utils/rich-text.js'
import { relativeTime } from '../utils/time.js'
import { showToast } from '../stores/app.js'
import { api } from '../api/client.js'
import { isFavorite, libraryVersion, toggleFavorite } from '../utils/library.js'
import { useRouter } from 'vue-router'

const router = useRouter()

const props = defineProps({
  item: { type: Object, required: true },
  compact: { type: Boolean, default: false },
  depth: { type: Number, default: 0 },
})

const emit = defineEmits(['open', 'refresh'])

const HIDDEN_TEMPLATES = new Set(['configCard', 'sponsorCard', 'loginCard'])

const isFeed = computed(() => {
  const item = props.item || {}
  if (item.entityType === 'feed' || item.entityType === 'feedCover') return true
  return Boolean(item.message && (item.username || item.userInfo) && item.entityType !== 'card')
})

const pics = computed(() => {
  const item = props.item || {}
  if (Array.isArray(item.picArr) && item.picArr.length) return item.picArr
  if (item.pic) return [item.pic]
  if (item.coverPic) return [item.coverPic]
  return []
})

const entities = computed(() => (Array.isArray(props.item.entities) ? props.item.entities : []))
const cardFeeds = computed(() => entities.value.filter((entry) => entry && (entry.entityType === 'feed' || entry.entityType === 'feedCover')))
const cardLinks = computed(() => entities.value.filter((entry) => {
  if (!entry || entry.entityType === 'configCard') return false
  if (entry.entityType === 'feed' || entry.entityType === 'feedCover') return false
  return Boolean(entry.title || entry.pic || entry.logo || entry.url || entry._pageKey)
}))

const isHiddenCard = computed(() => {
  const item = props.item
  if (!item || item.entityType !== 'card') return false
  if (HIDDEN_TEMPLATES.has(item.entityTemplate)) return true
  if (item.entityTemplate === 'refreshCard') return false
  return !cardLinks.value.length && !cardFeeds.value.length
})

const relations = computed(() => (Array.isArray(props.item.relationRows) ? props.item.relationRows.filter(Boolean).slice(0, 3) : []))
const quoteFeed = computed(() => props.item.sourceFeed || props.item.forwardSourceFeed || null)
const quoteThumb = computed(() => {
  const q = quoteFeed.value
  if (!q) return ''
  if (Array.isArray(q.picArr) && q.picArr.length) return q.picArr[0]
  return q.pic || q.coverPic || ''
})
const hasExtraLink = computed(() => Boolean(props.item.extra_title || props.item.extra_url))

const itemId = computed(() => props.item.id ?? props.item.entityId)

const favorited = computed(() => {
  libraryVersion.favorites
  return itemId.value !== undefined && itemId.value !== null ? isFavorite(itemId.value) : false
})

const replyCount = computed(() => props.item.replynum || props.item.commentnum || props.item.commentNum || 0)
const likeCount = computed(() => props.item.likenum || props.item.beLikeNum || 0)
const forwardCount = computed(() => props.item.forwardnum || 0)

function targetFor(source) {
  if (!source) return null
  if (source.url) {
    const parsed = parseCoolapkTarget(source.url)
    if (parsed) return parsed
  }
  if (source._pageKey) {
    return { type: 'page', id: source._pageKey, title: source.title || '' }
  }
  const type = source.entityType
  if (type === 'feed' || type === 'feedCover') return source.id ? { type: 'feed', id: String(source.id) } : null
  if (type === 'user') return source.uid || source.id ? { type: 'user', id: String(source.uid || source.id) } : null
  if (type === 'apk' || type === 'game') return source.id ? { type: 'app', id: String(source.id) } : null
  if (type === 'topic') return { type: 'topic', id: String(source.id || source.title || '') }
  if (type === 'product') return source.id ? { type: 'product', id: String(source.id) } : null
  return null
}

function openSelf() {
  const target = targetFor(props.item)
  if (target) emit('open', target)
}

function goEntity(entity) {
  const target = targetFor(entity)
  if (target) emit('open', target)
  else showToast('该入口暂不支持')
}

function openUser() {
  if (props.item.uid) emit('open', { type: 'user', id: String(props.item.uid) })
}

async function openExtraLink() {
  const rawUrl = props.item.extra_url || ''
  if (!rawUrl) return
  await openLink(rawUrl, router, { confirmText: '在浏览器打开该分享链接？\n' + rawUrl })
}

async function copyLink() {
  if (itemId.value === undefined || itemId.value === null) return
  const url = 'https://www.coolapk.com/feed/' + encodeURIComponent(itemId.value)
  try {
    await api.copyText(url)
    showToast('已复制动态链接')
  } catch (error) {
    showToast(error.message || '复制失败', 'error')
  }
}

function toggleFav() {
  const res = toggleFavorite(props.item)
  if (!res.ok) {
    showToast(res.error || '收藏保存失败', 'error')
    return
  }
  showToast(res.favorited ? '已加入本地收藏' : '已取消收藏')
}
</script>

<template>
  <article
    v-if="!isHiddenCard"
    class="feed-card"
    :class="{ compact, nested: depth > 0, 'is-card': item.entityType === 'card' }"
    @click="openSelf"
  >
    <template v-if="isFeed">
      <header class="feed-head">
        <ProxiedImage
          class="avatar"
          kind="avatar"
          :src="item.userAvatar || item.userInfo?.userAvatar"
          @click.stop="openUser"
        />
        <div class="head-main">
          <button class="username" type="button" @click.stop="openUser">
            {{ item.username || item.userInfo?.username || '酷安用户' }}
          </button>
          <div class="meta muted">
            {{ relativeTime(item.dateline) }}
            <span v-if="item.deviceTitle"> · {{ item.deviceTitle }}</span>
            <span v-if="item.feedType === 'feedArticle'" class="type-badge">文章</span>
            <span v-else-if="item.feedType === 'video'" class="type-badge">视频</span>
          </div>
        </div>
      </header>

      <h3 v-if="item.message_title" class="feed-title">{{ item.message_title }}</h3>

      <RichText class="feed-message" :html="item.message" :max-lines="compact ? 5 : 12" />

      <MediaGrid v-if="pics.length" :urls="pics" />

      <div v-if="quoteFeed" class="quote-box" @click.stop="goEntity(quoteFeed)">
        <div class="quote-main">
          <span class="quote-author">@{{ quoteFeed.username || quoteFeed.userInfo?.username || '酷安用户' }}</span>
          <p class="quote-text">{{ quoteFeed.message_title || plainText(quoteFeed.message, 120) || '查看原动态' }}</p>
        </div>
        <ProxiedImage v-if="quoteThumb" class="quote-thumb" :src="quoteThumb" thumb />
      </div>

      <button v-if="hasExtraLink" type="button" class="extra-link-card" @click.stop="openExtraLink">
        <ProxiedImage v-if="item.extra_pic" class="extra-pic" :src="item.extra_pic" thumb />
        <div class="extra-main">
          <strong>{{ item.extra_title || item.extra_url }}</strong>
          <span v-if="item.extra_info" class="muted">{{ item.extra_info }}</span>
        </div>
      </button>

      <div v-if="relations.length" class="relations" @click.stop>
        <button
          v-for="row in relations"
          :key="(row.id || row.title) + '-rel'"
          type="button"
          class="relation-chip"
          @click="goEntity(row)"
        >
          {{ row.title }}
        </button>
      </div>

      <footer class="feed-foot" @click.stop>
        <span>赞 {{ likeCount }}</span>
        <span>评论 {{ replyCount }}</span>
        <span v-if="forwardCount">转发 {{ forwardCount }}</span>
        <span class="spacer"></span>
        <button type="button" class="text-btn" @click="copyLink">复制链接</button>
        <button type="button" class="text-btn" :class="{ active: favorited }" @click="toggleFav">
          {{ favorited ? '已收藏' : '收藏' }}
        </button>
      </footer>
    </template>

    <template v-else-if="item.entityType === 'card'">
      <div v-if="item.entityTemplate === 'refreshCard'" class="refresh-card" @click.stop="$emit('refresh')">
        <strong>{{ item.title || '有新内容' }}</strong>
        <span class="muted">点击刷新查看</span>
      </div>

      <!-- 1. 首页金刚位正方形图标网格 -->
      <div v-else-if="item.entityTemplate === 'iconLinkGridCard'" class="card-body">
        <div v-if="item.title" class="card-title">{{ item.title }}</div>
        <div class="icon-grid">
          <button
            v-for="entity in cardLinks"
            :key="(entity.entityId || entity.title) + '-icon'"
            type="button"
            class="icon-tile"
            @click.stop="goEntity(entity)"
          >
            <ProxiedImage
              v-if="entity.pic || entity.logo"
              class="icon-img"
              :src="entity.pic || entity.logo"
              thumb
            />
            <span>{{ entity.title }}</span>
          </button>
        </div>
      </div>

      <!-- 2. 广场 / 横向小图标滚动栏 -->
      <div v-else-if="item.entityTemplate === 'iconMiniScrollCard'" class="card-body">
        <div class="card-head">
          <span class="card-title">{{ item.title || '推荐' }}</span>
          <button v-if="targetFor(item)" type="button" class="more-link" @click.stop="openSelf">更多 ›</button>
        </div>
        <div class="mini-scroll">
          <button
            v-for="entity in cardLinks"
            :key="(entity.entityId || entity.title) + '-mini'"
            type="button"
            class="mini-tile"
            @click.stop="goEntity(entity)"
          >
            <ProxiedImage
              v-if="entity.pic || entity.logo"
              class="mini-logo"
              :src="entity.pic || entity.logo"
              thumb
            />
            <span>{{ entity.title }}</span>
          </button>
        </div>
      </div>

      <!-- 3. 顶部轮播横幅 -->
      <div v-else-if="item.entityTemplate === 'imageCarouselCard_1'" class="banner-scroll">
        <button
          v-for="entity in cardLinks"
          :key="(entity.entityId || entity.title || entity.pic) + '-banner'"
          type="button"
          class="banner-item"
          :class="{ single: cardLinks.length === 1 }"
          @click.stop="goEntity(entity)"
        >
          <ProxiedImage
            v-if="entity.pic || entity.logo"
            class="banner-img"
            :src="entity.pic || entity.logo"
          />
          <span v-if="entity.title" class="banner-caption">{{ entity.title }}</span>
        </button>
      </div>

      <!-- 4. 热搜胶囊 -->
      <div v-else-if="item.entityTemplate === 'capsuleListCard'" class="card-body">
        <div class="card-head">
          <span class="card-title">{{ item.title || '大家都在搜' }}</span>
          <button v-if="targetFor(item)" type="button" class="more-link" @click.stop="openSelf">更多 ›</button>
        </div>
        <div class="capsule-row">
          <button
            v-for="entity in cardLinks"
            :key="(entity.entityId || entity.title) + '-cap'"
            type="button"
            class="capsule-btn"
            @click.stop="goEntity(entity)"
          >
            {{ entity.title }}
          </button>
        </div>
      </div>

      <!-- 5. 分类筛选链接 / 二级频道条 -->
      <div v-else-if="item.entityTemplate === 'selectorLinkCard' || item.entityTemplate === 'iconTabLinkGridCard'" class="selector-row">
        <button
          v-for="entity in cardLinks"
          :key="(entity.entityId || entity.title) + '-sel'"
          type="button"
          class="selector-pill"
          @click.stop="goEntity(entity)"
        >
          {{ entity.title }}
        </button>
      </div>

      <!-- 6. 优质图文横滑 -->
      <div v-else-if="item.entityTemplate === 'imageTextScrollCard'" class="card-body">
        <div class="card-head">
          <span class="card-title">{{ item.title || '精选图文' }}</span>
          <button v-if="targetFor(item)" type="button" class="more-link" @click.stop="openSelf">更多 ›</button>
        </div>
        <div class="digest-scroll">
          <button
            v-for="entity in cardFeeds"
            :key="(entity.id || entity.entityId) + '-digest'"
            type="button"
            class="digest-tile"
            @click.stop="goEntity(entity)"
          >
            <ProxiedImage
              v-if="entity.pic || entity.coverPic"
              class="digest-img"
              :src="entity.pic || entity.coverPic"
              thumb
            />
            <span>{{ entity.title || entity.message_title || '查看详情' }}</span>
          </button>
        </div>
      </div>

      <!-- 7. 默认卡片（如推荐动态组等） -->
      <div v-else class="card-body">
        <div v-if="item.title" class="card-head">
          <span class="card-title">{{ item.title }}</span>
          <button v-if="targetFor(item)" type="button" class="more-link" @click.stop="openSelf">更多 ›</button>
        </div>

        <div v-if="cardLinks.length" class="entity-grid">
          <button
            v-for="entity in cardLinks"
            :key="(entity.entityId || entity.title) + '-link'"
            type="button"
            class="entity-tile"
            @click.stop="goEntity(entity)"
          >
            <ProxiedImage
              v-if="entity.pic || entity.logo"
              :src="entity.pic || entity.logo"
              thumb
            />
            <span>{{ entity.title }}</span>
          </button>
        </div>

        <div v-if="cardFeeds.length && depth < 2" class="card-feeds">
          <FeedCard
            v-for="entity in cardFeeds"
            :key="entity.id || entity.entityId"
            :item="entity"
            compact
            :depth="depth + 1"
            @open="$emit('open', $event)"
          />
        </div>
      </div>
    </template>

    <template v-else>
      <div class="entity-card" @click.stop="openSelf">
        <ProxiedImage
          class="entity-logo"
          :src="item.logo || item.userAvatar || item.tpic"
          :kind="item.entityType === 'user' ? 'avatar' : 'image'"
        />
        <div class="entity-main">
          <strong>{{ item.title || item.username || '酷安内容' }}</strong>
          <p v-if="item.bio || item.message || item.subTitle" class="muted">
            {{ item.bio || item.subTitle || '查看详情' }}
          </p>
          <div v-if="item.fans || item.follow" class="muted small">
            <span v-if="item.fans">粉丝 {{ item.fans }}</span>
            <span v-if="item.follow">关注 {{ item.follow }}</span>
          </div>
        </div>
      </div>
    </template>
  </article>
</template>

<style scoped>
.feed-card {
  background: var(--bg-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 13px 14px;
  margin-bottom: 10px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
  cursor: pointer;
  content-visibility: auto;
  contain-intrinsic-size: auto 200px;
}

.feed-card:hover {
  border-color: color-mix(in srgb, var(--accent) 26%, var(--border));
  box-shadow: 0 6px 20px rgba(15, 23, 42, 0.06);
}

.feed-card.compact {
  padding: 10px 12px;
  margin-bottom: 8px;
}

.feed-card.nested {
  background: var(--bg-muted);
}

.feed-card.is-card {
  cursor: default;
}

.feed-head {
  display: flex;
  align-items: center;
  gap: 9px;
}

.avatar {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  object-fit: cover;
  background: var(--bg-muted);
  cursor: pointer;
}

.head-main {
  flex: 1;
  min-width: 0;
}

.username {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--text);
  font-weight: 600;
  font-size: 0.9em;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.username:hover {
  color: var(--accent);
}

.meta {
  font-size: 0.76em;
  display: flex;
  align-items: center;
  gap: 6px;
}

.type-badge {
  padding: 0 5px;
  border-radius: 4px;
  background: var(--accent-weak);
  color: var(--accent);
  font-size: 0.92em;
}

.feed-title {
  margin: 9px 0 4px;
  font-size: 1em;
  line-height: 1.45;
}

.feed-message {
  margin-top: 5px;
  font-size: 0.92em;
}

.quote-box {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
  padding: 9px 11px;
  border-radius: var(--radius-sm);
  background: var(--bg-muted);
  border-left: 3px solid var(--accent);
}

.quote-main {
  flex: 1;
  min-width: 0;
}

.quote-author {
  font-size: 0.8em;
  font-weight: 600;
  color: var(--accent);
}

.quote-text {
  margin: 2px 0 0;
  font-size: 0.82em;
  color: var(--text-muted);
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

.quote-thumb {
  width: 54px;
  height: 54px;
  border-radius: 6px;
  object-fit: cover;
  flex-shrink: 0;
}

.extra-link-card {
  width: 100%;
  margin-top: 8px;
  padding: 8px 10px;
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
  width: 40px;
  height: 40px;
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
  font-size: 0.84em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.extra-main span {
  font-size: 0.75em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.relations {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
}

.relation-chip {
  border: 1px solid var(--border);
  background: var(--bg-muted);
  color: var(--text-muted);
  border-radius: 999px;
  padding: 2px 9px;
  font-size: 0.76em;
}

.relation-chip:hover {
  border-color: var(--accent);
  color: var(--accent);
}

.feed-foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 9px;
  padding-top: 8px;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
  font-size: 0.78em;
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

.text-btn:hover,
.text-btn.active {
  color: var(--accent);
}

.refresh-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  color: var(--text-muted);
  cursor: pointer;
}

.card-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.card-title {
  font-weight: 600;
  font-size: 0.92em;
}

.more-link {
  border: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 0.8em;
  padding: 0;
}

.more-link:hover {
  color: var(--accent);
}

/* 1. 金刚位正方形图标网格 */
.icon-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px 4px;
}

.icon-tile {
  border: 0;
  background: transparent;
  padding: 6px 4px;
  border-radius: var(--radius-sm);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  text-align: center;
}

.icon-tile:hover {
  background: var(--bg-muted);
}

.icon-img {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  object-fit: contain;
  background: var(--bg-muted);
}

.icon-tile span {
  font-size: 0.76em;
  color: var(--text);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 2. 广场横向小图标滚动栏 */
.mini-scroll {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.mini-tile {
  flex: 0 0 74px;
  border: 0;
  background: transparent;
  padding: 4px 2px;
  border-radius: var(--radius-sm);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  text-align: center;
}

.mini-tile:hover {
  background: var(--bg-muted);
}

.mini-logo {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  object-fit: cover;
  background: var(--bg-muted);
}

.mini-tile span {
  font-size: 0.75em;
  line-height: 1.3;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

/* 3. 顶部轮播横幅 */
.banner-scroll {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.banner-item {
  position: relative;
  flex: 0 0 88%;
  aspect-ratio: 3 / 1;
  border: 0;
  padding: 0;
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--bg-muted);
}

.banner-item.single {
  flex: 1 0 100%;
}

.banner-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.banner-caption {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 12px 10px 6px;
  background: linear-gradient(transparent, rgba(0, 0, 0, 0.58));
  color: #fff;
  font-size: 0.78em;
  text-align: left;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 4. 热搜胶囊 */
.capsule-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.capsule-btn {
  border: 1px solid var(--border);
  background: var(--bg-muted);
  border-radius: 999px;
  padding: 3px 10px;
  font-size: 0.78em;
}

.capsule-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}

/* 5. 分类筛选链接 */
.selector-row {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.selector-pill {
  border: 1px solid var(--border);
  background: var(--bg-muted);
  border-radius: 999px;
  padding: 4px 12px;
  font-size: 0.8em;
  white-space: nowrap;
}

.selector-pill:hover {
  border-color: var(--accent);
  color: var(--accent);
}

/* 6. 优质图文横滑 */
.digest-scroll {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.digest-tile {
  flex: 0 0 176px;
  border: 1px solid var(--border);
  background: var(--bg-muted);
  border-radius: var(--radius-sm);
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
  text-align: left;
}

.digest-tile:hover {
  border-color: var(--accent);
}

.digest-img {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  display: block;
}

.digest-tile span {
  padding: 6px 8px;
  font-size: 0.78em;
  line-height: 1.35;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

/* 7. 默认卡片网格 */
.entity-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.entity-tile {
  border: 1px solid var(--border);
  background: var(--bg-muted);
  border-radius: var(--radius-sm);
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
  text-align: left;
}

.entity-tile img {
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  display: block;
}

.entity-tile span {
  padding: 4px 6px;
  font-size: 0.76em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.card-feeds {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.entity-card {
  display: flex;
  gap: 10px;
  align-items: center;
  cursor: pointer;
}

.entity-logo {
  width: 46px;
  height: 46px;
  border-radius: 10px;
  object-fit: cover;
  background: var(--bg-muted);
}

.entity-main {
  min-width: 0;
}

.entity-main strong {
  display: block;
  font-size: 0.94em;
}

.entity-main p {
  margin: 2px 0 0;
  font-size: 0.82em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.small {
  font-size: 0.76em;
  display: flex;
  gap: 10px;
  margin-top: 2px;
}

@media (max-width: 560px) {
  .icon-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}
</style>
