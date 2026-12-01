# C001 — uTools 酷安浏览插件（个人自用）

个人自用的 **非官方** uTools 酷安只读浏览客户端，以「唤起即看」为核心，支持首页信息流（头条 / 热榜 / 话题 / 数码 / 酷图）、动态详情与楼中楼评论、全局搜索、用户主页、应用详情、话题与数码讨论、本地收藏与浏览历史、链接解析直达。

> **免责声明**：本插件与酷安网无任何隶属或授权关系，接口行为来自酷安 Android 客户端公开协议，可能随时失效；仅限个人学习与自用，请勿用于商业分发、批量抓取或自动化刷互动。

## 目录结构

```text
c001/
├─ public/          # uTools 清单（plugin.json）、preload.js 桥接层、logo.png
├─ shared/          # Node 侧核心模块（签名、HTTP、数盟 DUID、API、两级图片缓存、本地存储）
├─ src/             # Vue 3 + Vite 渲染层界面、路由、组件、视图与工具
├─ scripts/         # dev-api.cjs 本机联调代理（仅监听 127.0.0.1:8787）
├─ tests/           # Vitest 单元测试
├─ docs/            # 接口文档与设计记录
└─ dist/            # 构建产物目录（uTools 开发者工具直接加载 dist/plugin.json）
```

## 常用命令

```bash
# 1. 安装依赖
npm install

# 2. 运行单元测试
npm test

# 3. 浏览器联调预览（可选启动真实接口代理）
node scripts/dev-api.cjs
npm run dev

# 4. 构建 uTools 插件包到 dist/
npm run build
```

## uTools 本地使用

1. 执行 `npm run build` 生成 `dist/` 目录（或开发期保持 `npm run dev` 运行后加载 `public/plugin.json`）。
2. 在 uTools 开发者工具中新建/导入本地项目，指向 `dist/plugin.json`。
3. 默认触发指令：`酷安`、`c001`、`酷安搜索`，以及直接识别 `coolapk.com` / `coolmarket://` 链接。

## 数据存储位置

- **收藏 / 浏览历史 / 搜索历史 / 外观偏好**：存储在 `utools.dbStorage`（可随 uTools 账号云同步）。
- **虚拟设备参数与数盟 DUID**：存储在插件本机数据目录（`utools.getPluginLocalDataPath()/device.json`）。
- **图片二级缓存**：内存 LRU（32 MB）+ 插件临时目录磁盘 LRU（`utools.getPluginTempPath()/cache/images`，上限 100 MB、有效期 7 天），可在插件「设置 → 清理临时缓存」中一键清空。
