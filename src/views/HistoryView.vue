<script setup>
import { computed } from 'vue'
import SavedItem from '../components/SavedItem.vue'
import EmptyState from '../components/EmptyState.vue'
import { clearHistory, getHistory, libraryVersion, removeHistory } from '../utils/library.js'
import { openDetail, confirmDialog, showToast } from '../stores/app.js'

const items = computed(() => {
  libraryVersion.history
  return getHistory()
})

function open(item) {
  openDetail({ type: 'feed', id: String(item.id) })
}

function remove(item) {
  removeHistory(item.id)
  showToast('已移除记录')
}

async function clearAll() {
  if (!items.value.length) return
  if (!(await confirmDialog('清空全部浏览历史？'))) return
  clearHistory()
  showToast('已清空历史')
}
</script>

<template>
  <section class="view-column">
    <div class="view-head">
      <div>
        <h2>浏览历史</h2>
        <span class="muted">共 {{ items.length }} 条，最多保留 300 条</span>
      </div>
      <button class="btn" type="button" :disabled="!items.length" @click="clearAll">清空</button>
    </div>
    <div class="view-scroll">
      <div v-if="!items.length" class="pad">
        <EmptyState text="还没有浏览记录" />
      </div>
      <div v-else class="pad">
        <SavedItem
          v-for="item in items"
          :key="item.id"
          :item="item"
          @open="open"
          @remove="remove"
        />
      </div>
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
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--border);
}

h2 {
  margin: 0;
  font-size: 1em;
}

.view-head .muted {
  font-size: 0.76em;
}

.view-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
}

.pad {
  padding: 14px 16px;
}
</style>
