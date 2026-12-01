<script setup>
import { computed } from 'vue'
import RichText from './RichText.vue'
import ProxiedImage from './ProxiedImage.vue'
import { relativeTime } from '../utils/time.js'
import { openDetail, openImage } from '../stores/app.js'

const props = defineProps({
  reply: { type: Object, required: true },
  depth: { type: Number, default: 0 },
  rows: { type: Array, default: null },
  more: { type: Number, default: null },
  loadingMore: { type: Boolean, default: false },
})

defineEmits(['more'])

const childRows = computed(() => (
  props.rows !== null
    ? props.rows
    : (Array.isArray(props.reply.replyRows) ? props.reply.replyRows : [])
))

const moreCount = computed(() => Number(
  props.more !== null ? props.more : (props.reply.replyRowsMore || 0),
))

function openUser(uid = props.reply && props.reply.uid) {
  if (uid) openDetail({ type: 'user', id: String(uid) })
}
</script>

<template>
  <div class="reply-item" :class="{ nested: depth > 0 }">
    <ProxiedImage
      class="avatar"
      kind="avatar"
      :src="reply.userAvatar"
      @click.stop="openUser()"
    />
    <div class="reply-main">
      <div class="reply-meta">
        <button class="name" type="button" @click.stop="openUser()">{{ reply.username || '匿名用户' }}</button>
        <span v-if="Number(reply.isFeedAuthor) === 1" class="author-badge">楼主</span>
        <template v-if="depth > 0 && reply.rusername">
          <span class="muted">回复</span>
          <button
            v-if="reply.ruid"
            class="name target-name"
            type="button"
            @click.stop="openUser(reply.ruid)"
          >
            @{{ reply.rusername }}
          </button>
          <span v-else class="target-name">@{{ reply.rusername }}</span>
        </template>
        <span class="muted">{{ relativeTime(reply.dateline) }}</span>
        <span v-if="reply.likenum" class="muted">赞 {{ reply.likenum }}</span>
      </div>
      <RichText :html="reply.message" />
      <ProxiedImage
        v-if="reply.pic"
        class="reply-pic"
        :src="reply.pic"
        thumb
        @click.stop="openImage([reply.pic], 0)"
      />
      <div v-if="childRows.length" class="children">
        <ReplyItem
          v-for="child in childRows"
          :key="child.id"
          :reply="child"
          :depth="depth + 1"
          @more="$emit('more', $event)"
        />
      </div>
      <button
        v-if="moreCount > 0"
        class="more-btn"
        type="button"
        :disabled="loadingMore"
        @click.stop="$emit('more', reply)"
      >
        {{ loadingMore ? '加载回复中…' : `查看更多回复（${moreCount}）` }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.reply-item {
  display: flex;
  gap: 9px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}

.reply-item:last-child {
  border-bottom: 0;
}

.reply-item.nested {
  padding-left: 10px;
  border-left: 2px solid var(--border);
  border-bottom: 0;
  margin-top: 6px;
}

.avatar {
  width: 30px;
  height: 30px;
  border-radius: 50%;
  object-fit: cover;
  flex: 0 0 30px;
  background: var(--bg-muted);
  cursor: pointer;
}

.reply-main {
  flex: 1;
  min-width: 0;
}

.reply-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8em;
  margin-bottom: 2px;
}

.name {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--accent);
  font-weight: 600;
}

.target-name {
  font-weight: 500;
}

.author-badge {
  padding: 0 5px;
  border-radius: 4px;
  font-size: 0.85em;
  line-height: 1.5;
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.reply-pic {
  margin-top: 6px;
  max-width: 180px;
  max-height: 180px;
  border-radius: 6px;
  object-fit: cover;
  background: var(--bg-muted);
  cursor: zoom-in;
  display: block;
}

.children {
  margin-top: 4px;
}

.more-btn {
  border: 0;
  background: transparent;
  color: var(--accent);
  padding: 4px 0 0;
  font-size: 0.8em;
}
</style>
