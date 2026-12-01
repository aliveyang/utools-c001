import { createRouter, createWebHashHistory } from 'vue-router'
import { prefs } from './stores/prefs.js'
import { safeDecodeURIComponent } from './utils/links.js'
import HomeView from './views/HomeView.vue'
import SearchView from './views/SearchView.vue'
import FavoritesView from './views/FavoritesView.vue'
import HistoryView from './views/HistoryView.vue'
import SettingsView from './views/SettingsView.vue'
import AboutView from './views/AboutView.vue'

const routes = [
  { path: '/', redirect: () => '/home/' + (prefs.defaultTab || 'top') },
  { path: '/home/:tab?', name: 'home', component: HomeView },
  { path: '/search', name: 'search', component: SearchView },
  { path: '/favorites', name: 'favorites', component: FavoritesView },
  { path: '/history', name: 'history', component: HistoryView },
  { path: '/settings', name: 'settings', component: SettingsView },
  { path: '/about', name: 'about', component: AboutView },
]

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

const DETAIL_PATTERNS = [
  [/^\/feed\/([^/]+)$/, 'feed'],
  [/^\/user\/([^/]+)$/, 'user'],
  [/^\/app\/([^/]+)$/, 'app'],
  [/^\/topic\/([^/]+)$/, 'topic'],
  [/^\/product\/([^/]+)$/, 'product'],
]

router.beforeEach((to) => {
  for (const [pattern, type] of DETAIL_PATTERNS) {
    const match = pattern.exec(to.path)
    if (match) {
      const id = safeDecodeURIComponent(match[1])
      return {
        path: '/home/top',
        query: { ...to.query, detail: type + ':' + encodeURIComponent(id) },
        replace: true,
      }
    }
  }
  return true
})

export default router
