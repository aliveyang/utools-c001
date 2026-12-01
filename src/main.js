import { createApp } from 'vue'
import App from './App.vue'
import router from './router.js'
import './styles/tokens.css'
import './styles/base.css'

async function bootstrap() {
  if (import.meta.env.DEV) {
    await import('./dev-bridge.js')
  }
  createApp(App).use(router).mount('#app')
}

bootstrap()
