<script setup>
import RichText from './RichText.vue'
import ProxiedImage from './ProxiedImage.vue'
import { relativeTime } from '../utils/time.js'
import { openDetail } from '../stores/app.js'

const props = defineProps({
  reply: { type: Object, required: true },
  depth: { type: Number, default: 0 },
})

defineEmits(['more'])

function openUser() {
  if (props.reply && props.reply.uid) openDetail({ type: 'user', id: String(props.reply.uid) })
}
</script>

<template>
  <div class="reply-item" :class="{ nested: depth > 0 }">
    <ProxiedImage
      class="avatar"
      kind="avatar"
      :src="reply.userAvatar"
      @click.stop="openUser"
    />
    <div class="reply-main">
      <div class="reply-meta">
        <button class="name" type="button" @click.stop="openUser">{{ reply.username || '匿名用户' }}</button>
        <span class="muted">{{ relativeTime(reply.dateline) }}</span>
        <span v-if="reply.likenum" class="muted">赞 {{ reply.likenum }}</span>
      </div>
      <RichText :html="reply.message" />
      <div v-if="reply.replyRows && reply.replyRows.length" class="children">
        <ReplyItem
          v-for="child in reply.replyRows"
          :key="child.id"
          :reply="child"
          :depth="depth + 1"
          @more="$emit('more', $event)"
        />
      </div>
      <button
        v-if="Number(reply.replyRowsMore) > 0"
        class="more-btn"
        type="button"
        @click.stop="$emit('more', reply)"
      >
        查看更多回复（{{ reply.replyRowsMore }}）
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
