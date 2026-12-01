<script setup>
import { computed } from 'vue'

const props = defineProps({
  vote: { type: Object, default: null },
})

const options = computed(() => (props.vote && Array.isArray(props.vote.options) ? props.vote.options : []))
const total = computed(() => {
  const declared = Number(props.vote && props.vote.total_vote_num)
  if (declared > 0) return declared
  return options.value.reduce((sum, option) => sum + Number(option.total_select_num || 0), 0) || 0
})

function percent(option) {
  if (!total.value) return 0
  return Math.round((Number(option.total_select_num || 0) / total.value) * 100)
}
</script>

<template>
  <section v-if="vote" class="vote-card panel">
    <div class="vote-head">
      <strong>{{ vote.message_title || '投票' }}</strong>
      <span class="muted">{{ vote.total_vote_num || total }} 人参与</span>
    </div>
    <div class="vote-options">
      <div v-for="option in options" :key="option.id" class="vote-option">
        <div class="option-line">
          <span>{{ option.title }}</span>
          <span class="muted">{{ percent(option) }}%</span>
        </div>
        <div class="bar"><span :style="{ width: percent(option) + '%' }"></span></div>
      </div>
    </div>
    <p class="vote-note muted">投票参与请前往原文</p>
  </section>
</template>

<style scoped>
.vote-card {
  padding: 12px;
  margin: 12px 0;
}

.vote-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  font-size: 0.94em;
}

.vote-options {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.option-line {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 0.88em;
  margin-bottom: 4px;
}

.bar {
  height: 6px;
  border-radius: 999px;
  background: var(--bg-muted);
  overflow: hidden;
}

.bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--accent), #7c3aed);
  border-radius: 999px;
}

.vote-note {
  margin: 10px 0 0;
  font-size: 0.78em;
}
</style>
