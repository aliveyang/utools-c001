<script setup>
import { useRoute } from 'vue-router'

const route = useRoute()

const items = [
  { to: '/home/top', label: '首页', prefix: '/home', icon: 'home' },
  { to: '/search', label: '搜索', prefix: '/search', icon: 'search' },
  { to: '/favorites', label: '收藏', prefix: '/favorites', icon: 'star' },
  { to: '/history', label: '历史', prefix: '/history', icon: 'clock' },
  { to: '/settings', label: '设置', prefix: '/settings', icon: 'settings' },
]

function isActive(item) {
  return route.path.startsWith(item.prefix)
}
</script>

<template>
  <aside class="nav-rail">
    <div class="brand">
      <div class="mark">C</div>
      <div class="brand-text">
        <strong>C001</strong>
        <span>酷安浏览</span>
      </div>
    </div>

    <nav class="nav-list" aria-label="主导航">
      <router-link
        v-for="item in items"
        :key="item.to"
        :to="item.to"
        class="nav-item"
        :class="{ active: isActive(item) }"
        :title="item.label"
        :aria-label="item.label"
      >
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <template v-if="item.icon === 'home'">
            <path d="M3 10.5 12 3l9 7.5" />
            <path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5" />
          </template>
          <template v-else-if="item.icon === 'search'">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </template>
          <template v-else-if="item.icon === 'star'">
            <path d="m12 3.5 2.7 5.5 6 .9-4.3 4.2 1 6-5.4-2.8-5.4 2.8 1-6L3.3 9.9l6-.9Z" />
          </template>
          <template v-else-if="item.icon === 'clock'">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7.5v5l3.2 2" />
          </template>
          <template v-else>
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.2a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.2a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3h.1a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.2a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8v.1a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.2a1.6 1.6 0 0 0-1.4 1Z" />
          </template>
        </svg>
        <span class="label">{{ item.label }}</span>
      </router-link>
    </nav>

    <div class="nav-foot">
      <span class="badge">非官方</span>
      <small>仅供学习</small>
    </div>
  </aside>
</template>

<style scoped>
.nav-rail {
  width: var(--nav-width);
  flex: 0 0 var(--nav-width);
  display: flex;
  flex-direction: column;
  gap: 18px;
  padding: 16px 12px;
  background: var(--bg-elevated);
  border-right: 1px solid var(--border);
  min-height: 0;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 6px;
}

.mark {
  width: 34px;
  height: 34px;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--accent), #7c3aed);
  color: #fff;
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 18px;
  flex-shrink: 0;
}

.brand-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
  min-width: 0;
}

.brand-text strong {
  font-size: 1em;
  letter-spacing: 0.04em;
}

.brand-text span {
  color: var(--text-muted);
  font-size: 0.76em;
  white-space: nowrap;
}

.nav-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
  text-decoration: none;
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-item:hover {
  background: var(--bg-muted);
  color: var(--text);
  text-decoration: none;
}

.nav-item.active {
  background: var(--accent-weak);
  color: var(--accent);
  font-weight: 600;
}

.nav-icon {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.nav-foot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 6px 2px;
  border-top: 1px solid var(--border);
  color: var(--text-muted);
}

.badge {
  align-self: flex-start;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--border);
  font-size: 0.72em;
}

.nav-foot small {
  font-size: 0.72em;
}

@media (max-width: 980px) {
  .nav-rail {
    padding: 12px 6px;
    align-items: center;
    gap: 12px;
  }

  .brand {
    padding: 2px 0;
  }

  .brand-text,
  .nav-foot small {
    display: none;
  }

  .nav-item {
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    width: 50px;
    padding: 7px 2px;
  }

  .label {
    font-size: 10px;
    line-height: 1.1;
  }

  .nav-foot {
    align-items: center;
    padding: 8px 0 0;
  }

  .badge {
    font-size: 10px;
    padding: 1px 5px;
  }
}
</style>
