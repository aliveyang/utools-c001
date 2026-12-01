<script setup>
import { appState } from '../stores/app.js'
</script>

<template>
  <Transition name="toast">
    <div v-if="appState.toast" class="toast" :class="appState.toast.type">
      {{ appState.toast.message }}
    </div>
  </Transition>
</template>

<style scoped>
.toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  max-width: min(560px, calc(100vw - 40px));
  padding: 9px 16px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--text) 88%, transparent);
  color: var(--bg-elevated);
  box-shadow: var(--shadow);
  font-size: 0.88em;
  z-index: 80;
}

.toast.error {
  background: var(--danger);
  color: #fff;
}

.toast-enter-active,
.toast-leave-active {
  transition: opacity 0.18s ease, transform 0.18s ease;
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, 8px);
}
</style>
