import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = dirname(fileURLToPath(import.meta.url))

// 构建后处理：复制 preload 运行时、剥离 development、改写 HTML 兼容 file:// 与 CSP
function copyRuntime() {
  return {
    name: 'c001-copy-runtime',
    apply: 'build',
    closeBundle() {
      const sharedDir = resolve(ROOT, 'shared')
      const outShared = resolve(ROOT, 'dist', 'shared')
      mkdirSync(outShared, { recursive: true })
      for (const name of readdirSync(sharedDir)) {
        if (name.endsWith('.cjs')) {
          copyFileSync(resolve(sharedDir, name), resolve(outShared, name))
        }
      }

      // bcryptjs 为纯 JS 运行时依赖；只随包提交运行时必需文件与许可证
      const bcryptSrc = resolve(ROOT, 'node_modules', 'bcryptjs')
      const bcryptOut = resolve(ROOT, 'dist', 'node_modules', 'bcryptjs')
      for (const rel of ['package.json', 'LICENSE', 'README.md', 'umd/index.js', 'umd/package.json']) {
        const dest = resolve(bcryptOut, rel)
        mkdirSync(dirname(dest), { recursive: true })
        copyFileSync(resolve(bcryptSrc, rel), dest)
      }

      const pluginPath = resolve(ROOT, 'dist', 'plugin.json')
      try {
        const plugin = JSON.parse(readFileSync(pluginPath, 'utf8'))
        if (plugin.development) {
          delete plugin.development
          writeFileSync(pluginPath, JSON.stringify(plugin, null, 2) + '\n')
        }
      } catch {
        // 构建期文件异常时保留原样，由自检发现
      }

      const htmlPath = resolve(ROOT, 'dist', 'index.html')
      let html = readFileSync(htmlPath, 'utf8')

      const jsMatch = /<script[^>]*src="([^"]+\.js)"[^>]*><\/script>/.exec(html)
      if (jsMatch) {
        const src = jsMatch[1]
        html = html.replace(jsMatch[0], '')
        html = html.replace('</body>', () => `  <script src="${src}"></script>\n  </body>`)
      }

      const cssMatch = /<link[^>]*href="([^"]+\.css)"[^>]*>/.exec(html)
      if (cssMatch) {
        const href = cssMatch[1]
        html = html.replace(cssMatch[0], () => `<link rel="stylesheet" href="${href}">`)
      }

      const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob: https:; media-src \'self\' https:; font-src \'self\' data:; connect-src \'self\'; object-src \'none\'; base-uri \'none\';">'
      if (!html.includes('Content-Security-Policy')) {
        html = html.replace('</head>', () => `  ${csp}\n  </head>`)
      }

      writeFileSync(htmlPath, html)
    },
  }
}

export default defineConfig({
  plugins: [vue(), copyRuntime()],
  base: './',
  build: {
    modulePreload: false,
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    rolldownOptions: {
      output: {
        format: 'iife',
      },
    },
  },
})
