# 知云 · ZhiCloud

Windows 版 0.1.0 ｜ 开源项目、技术资讯与模型费用比较

第一次打开，试着搜索 `topic:rag`。在「全部语言」中选 Python，按最近更新排序。选中仓库后点击「收藏到本机」，下次启动可从「收藏与历史」继续阅读。按 Ctrl+K 快速搜索，窄窗口下按 Esc 回到列表。

## 安装

在 Windows x64 下运行 `ZhiCloud-Setup-0.1.0-x64.exe`。安装包已包含运行时，安装到当前用户，无需 Node.js。此版本未签名。运行前请核对交付的 SHA-256 值。卸载可从 Windows 应用列表中选择「知云」，卸载会保留个人数据。

## 功能

- **探索**　[GitHub](https://docs.github.com/en/rest/search/search#search-repositories) 公开仓库搜索，支持限定词、语言、翻页和排序。新项目榜按创建日期过滤，活跃项目榜按最近推送日期过滤，都按累计 Star 排序。每页最多 20 条，可浏览前 50 页。若同一网络访问过于频繁，按提示稍后重试。
- **资讯**　可在 [IT之家](https://www.ithome.com/rss/)、[Solidot](https://www.solidot.org/index.rss) 和 [Hacker News](https://github.com/HackerNews/API) 之间切换。点击标题在系统浏览器中阅读原文。
- **模型费用**　从 [OpenRouter](https://openrouter.ai/docs/api/api-reference/models/get-models) 读取模型目录，按名称或 ID 搜索，最多对比三个模型。每百万 Token 单价按美元展示。费用按输入和输出分别计算后相加，缺价标注「暂无报价」。不发起付费推理，估算未包含缓存、图像、工具调用和账户折扣。
- **本机数据**　资料库使用 SQLite，位于应用用户数据目录下的 `library.sqlite`。保留最近 100 个浏览项目。可关闭记录或清空历史。收藏只在本机保存，不会更改 GitHub Star。

## 网络和隐私

应用沿用系统代理。搜索条件发往 GitHub，资讯和报价分别访问相应网站，外链交给系统浏览器。无需注册账号、填写密钥或配置云端服务。请避免在搜索框输入敏感信息。关键词可能随搜索缓存保留在本机。用量输入仅用于当前窗口的估算。

相同搜索缓存 5 分钟，资讯 15 分钟，模型目录 1 小时。点击刷新可提前更新。网络失败时会尝试使用同一条件下的缓存，并标明原获取时间。首次获取需联网。设置内可清空缓存，保留收藏和浏览记录。

## 从源码构建

使用 Windows x64、Node.js 24 x64 和 npm。首次构建需联网获取锁定的依赖及打包工具。在源码根目录依次运行以下命令。

```powershell
npm ci
npm test
npm start
```

退出应用后，可按需执行以下命令。联网测试使用临时用户目录，实际数据随时间与接口可用性变化。

```powershell
npm run test:live
npm run test:desktop
npm run dist -- --publish never
```

安装程序生成在 `release/` 中。项目不包含签名证书或发布凭据。完整性核对可运行 `Get-FileHash -Algorithm SHA256 .\release\ZhiCloud-Setup-0.1.0-x64.exe`。

## 维护

- `src/main.ts` 管理桌面窗口和受限 IPC 接口，`src/preload.ts` 提供类型化桥接。
- `src/feeds.ts` 负责数据规范化，`src/data.ts` 管理 SQLite、本地收藏和请求缓存。
- `src/renderer.mts`、`ui/` 与 `assets/` 构成界面，`src/cost.mts` 负责用量校验与费用计算。
- `test/` 包含离线单元测试和实际桌面端检查。见[实测记录](docs/verification.md)。
- 第三方组件见 [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt) 以及安装目录内的 Electron 和 Chromium 声明。项目当前按私有项目交付，未指定公开开源许可。

