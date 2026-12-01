<script setup>
import { nextTick, ref, watch } from 'vue'
import { appState, resolveConfirm } from '../stores/app.js'

const confirmBtn = ref(null)

watch(
  () => appState.confirm,
  async (value) => {
    if (!value) return
    await nextTick()
    if (confirmBtn.value) confirmBtn.value.focus()
  },
)
</script>

<template>
  <div
    v-if="appState.confirm"
    class="overlay"
    role="dialog"
    aria-modal="true"
    @click.self="resolveConfirm(false)"
  >
    <div class="dialog panel">
      <p class="message">{{ appState.confirm.message }}</p>
      <div class="actions">
        <button class="btn" type="button" @click="resolveConfirm(false)">取消</button>
        <button ref="confirmBtn" class="btn primary" type="button" @click="resolveConfirm(true)">确定</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.overlay {
  position: fixed;
  inset: 0;
  background: rgba(8, 12, 20, 0.45);
  display: grid;
  place-items: center;
  z-index: 90;
  padding: 20px;
}

.dialog {
  width: min(420px, 100%);
  padding: 18px;
  box-shadow: var(--shadow);
}

.message {
  margin: 0 0 16px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
