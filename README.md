# Afterglow

一个干净的本地音乐播放器，Windows、Linux、Android 和 iPhone 都能用。不内置任何在线曲库，也不登录任何音乐平台：你可以导入自己电脑和手机里的歌，也可以接入你自己有权使用的音乐接口。

![纯享模式](docs/screenshots/v0.5.9/player-pure-desktop.png)

本项目源自飞猫音乐（feimao-music），在其基础上继续开发。

## 下载

最新安装包都在 [最新发布页](https://github.com/Afterglow1xia/afterglow-music/releases/latest)：

| 系统 | 文件 | 说明 |
| --- | --- | --- |
| Windows | `Afterglow-Setup-*.exe` | 安装版 |
| Linux | `Afterglow-*-amd64.deb` | Debian / Ubuntu 安装包 |
| Android | `Afterglow-*-android.apk` | 手机安装包 |
| iPhone / iPad | `Afterglow-*-ios-unsigned.ipa` | 未签名，需要用 AltStore、SideStore 或 Sideloadly 自行签名安装 |

历史版本在 [Releases](https://github.com/Afterglow1xia/afterglow-music/releases)。国内下载很慢或下不动时，把 VPN 切到全局模式，或者在链接前面加 `https://ghfast.top/`。

## 运行截图

以下截图都是在 **v0.5.11** 代码上真实运行应用后，在**桌面 Chrome 浏览器模拟环境**（Playwright Chromium）下截取的，**不是原生 Android APK / 真机截图**：桌面端视口 1440×900，手机端视口 390×844（2 倍像素密度，模拟手机浏览器）。浅色使用应用自带的「经典白」主题，深色使用「暗夜黑」主题。测试音乐是本地生成的纯音调测试音频（配同名 `.lrc` 歌词）和内置试听曲，没有使用任何私人音乐。点击任意缩略图可查看原图。

> 说明：手机上点底部迷你播放条会先打开常规播放页（含黑胶舞台、进度条与播放控制，右上角可一键进入纯享模式），桌面端点击底栏封面/歌名展开完整播放面板；歌词页截图为纯享模式（Pure Mode）的错落歌词舞台。播放舞台与纯享模式本身为深色电影感背景，所以浅色和深色主题下舞台区域视觉接近。

### 手机端改版前后对比

左边是改版前（v0.5.10，提交 `91a07bb`），右边是当前版本（v0.5.11），使用同一首歌（《凌晨三点的便利店》）、同一播放时间点（0:30）与同一视口宽度。

| 页面 | 改版前 | 当前版本 |
| --- | --- | --- |
| 手机首页（浅色） | <a href="docs/screenshots/latest/before/mobile-home-light-before.png"><img src="docs/screenshots/latest/before/mobile-home-light-before.png" width="240"></a> | <a href="docs/screenshots/latest/mobile-home-light.png"><img src="docs/screenshots/latest/mobile-home-light.png" width="240"></a> |
| 手机首页（深色） | <a href="docs/screenshots/latest/before/mobile-home-dark-before.png"><img src="docs/screenshots/latest/before/mobile-home-dark-before.png" width="240"></a> | <a href="docs/screenshots/latest/mobile-home-dark.png"><img src="docs/screenshots/latest/mobile-home-dark.png" width="240"></a> |
| 手机播放页（浅色） | <a href="docs/screenshots/latest/before/mobile-player-light-before.png"><img src="docs/screenshots/latest/before/mobile-player-light-before.png" width="240"></a> | <a href="docs/screenshots/latest/mobile-player-light.png"><img src="docs/screenshots/latest/mobile-player-light.png" width="240"></a> |
| 手机播放页（深色） | <a href="docs/screenshots/latest/before/mobile-player-dark-before.png"><img src="docs/screenshots/latest/before/mobile-player-dark-before.png" width="240"></a> | <a href="docs/screenshots/latest/mobile-player-dark.png"><img src="docs/screenshots/latest/mobile-player-dark.png" width="240"></a> |

更多改版前对照（v0.5.10）：手机歌单 [浅色](docs/screenshots/latest/before/mobile-playlist-light-before.png) / [深色](docs/screenshots/latest/before/mobile-playlist-dark-before.png) · 手机设置 [浅色](docs/screenshots/latest/before/mobile-settings-light-before.png) / [深色](docs/screenshots/latest/before/mobile-settings-dark-before.png) · 桌面首页 [浅色](docs/screenshots/latest/before/desktop-home-light-before.png) / [深色](docs/screenshots/latest/before/desktop-home-dark-before.png) · 桌面播放页 [浅色](docs/screenshots/latest/before/desktop-player-light-before.png) / [深色](docs/screenshots/latest/before/desktop-player-dark-before.png) · 桌面歌单 [浅色](docs/screenshots/latest/before/desktop-playlist-light-before.png) / [深色](docs/screenshots/latest/before/desktop-playlist-dark-before.png) · 桌面设置 [浅色](docs/screenshots/latest/before/desktop-settings-light-before.png) / [深色](docs/screenshots/latest/before/desktop-settings-dark-before.png)

### 各页面

| 页面 | 桌面 · 浅色 | 桌面 · 深色 | 手机 · 浅色 | 手机 · 深色 |
| --- | --- | --- | --- | --- |
| 首页 | <a href="docs/screenshots/latest/desktop-home-light.png"><img src="docs/screenshots/latest/desktop-home-light.png" width="360"></a> | <a href="docs/screenshots/latest/desktop-home-dark.png"><img src="docs/screenshots/latest/desktop-home-dark.png" width="360"></a> | <a href="docs/screenshots/latest/mobile-home-light.png"><img src="docs/screenshots/latest/mobile-home-light.png" width="180"></a> | <a href="docs/screenshots/latest/mobile-home-dark.png"><img src="docs/screenshots/latest/mobile-home-dark.png" width="180"></a> |
| 播放页 | <a href="docs/screenshots/latest/desktop-player-light.png"><img src="docs/screenshots/latest/desktop-player-light.png" width="360"></a> | <a href="docs/screenshots/latest/desktop-player-dark.png"><img src="docs/screenshots/latest/desktop-player-dark.png" width="360"></a> | <a href="docs/screenshots/latest/mobile-player-light.png"><img src="docs/screenshots/latest/mobile-player-light.png" width="180"></a> | <a href="docs/screenshots/latest/mobile-player-dark.png"><img src="docs/screenshots/latest/mobile-player-dark.png" width="180"></a> |
| 歌词页 | <a href="docs/screenshots/latest/desktop-lyrics-light.png"><img src="docs/screenshots/latest/desktop-lyrics-light.png" width="360"></a> | <a href="docs/screenshots/latest/desktop-lyrics-dark.png"><img src="docs/screenshots/latest/desktop-lyrics-dark.png" width="360"></a> | <a href="docs/screenshots/latest/mobile-lyrics-light.png"><img src="docs/screenshots/latest/mobile-lyrics-light.png" width="180"></a> | <a href="docs/screenshots/latest/mobile-lyrics-dark.png"><img src="docs/screenshots/latest/mobile-lyrics-dark.png" width="180"></a> |
| 搜索页 | <a href="docs/screenshots/latest/desktop-search-light.png"><img src="docs/screenshots/latest/desktop-search-light.png" width="360"></a> | <a href="docs/screenshots/latest/desktop-search-dark.png"><img src="docs/screenshots/latest/desktop-search-dark.png" width="360"></a> | <a href="docs/screenshots/latest/mobile-search-light.png"><img src="docs/screenshots/latest/mobile-search-light.png" width="180"></a> | <a href="docs/screenshots/latest/mobile-search-dark.png"><img src="docs/screenshots/latest/mobile-search-dark.png" width="180"></a> |
| 设置页 | <a href="docs/screenshots/latest/desktop-settings-light.png"><img src="docs/screenshots/latest/desktop-settings-light.png" width="360"></a> | <a href="docs/screenshots/latest/desktop-settings-dark.png"><img src="docs/screenshots/latest/desktop-settings-dark.png" width="360"></a> | <a href="docs/screenshots/latest/mobile-settings-light.png"><img src="docs/screenshots/latest/mobile-settings-light.png" width="180"></a> | <a href="docs/screenshots/latest/mobile-settings-dark.png"><img src="docs/screenshots/latest/mobile-settings-dark.png" width="180"></a> |
| 歌单页 | <a href="docs/screenshots/latest/desktop-playlist-light.png"><img src="docs/screenshots/latest/desktop-playlist-light.png" width="360"></a> | <a href="docs/screenshots/latest/desktop-playlist-dark.png"><img src="docs/screenshots/latest/desktop-playlist-dark.png" width="360"></a> | <a href="docs/screenshots/latest/mobile-playlist-light.png"><img src="docs/screenshots/latest/mobile-playlist-light.png" width="180"></a> | <a href="docs/screenshots/latest/mobile-playlist-dark.png"><img src="docs/screenshots/latest/mobile-playlist-dark.png" width="180"></a> |

### 其他状态

| 空资料库首页（桌面） | 空资料库首页（手机） | 搜索无结果（桌面） | 搜索无结果（手机） |
| --- | --- | --- | --- |
| <a href="docs/screenshots/latest/states/desktop-home-empty-light.png"><img src="docs/screenshots/latest/states/desktop-home-empty-light.png" width="300"></a> | <a href="docs/screenshots/latest/states/mobile-home-empty-light.png"><img src="docs/screenshots/latest/states/mobile-home-empty-light.png" width="160"></a> | <a href="docs/screenshots/latest/states/desktop-search-no-results-light.png"><img src="docs/screenshots/latest/states/desktop-search-no-results-light.png" width="300"></a> | <a href="docs/screenshots/latest/states/mobile-search-no-results-light.png"><img src="docs/screenshots/latest/states/mobile-search-no-results-light.png" width="160"></a> |

| 导入失败提示（手机） | 320px 窄屏首页（手机） | 长歌名 + 底部迷你播放条（手机） |
| --- | --- | --- |
| <a href="docs/screenshots/latest/states/mobile-import-failure-light.png"><img src="docs/screenshots/latest/states/mobile-import-failure-light.png" width="160"></a> | <a href="docs/screenshots/latest/states/mobile-narrow-320-light.png"><img src="docs/screenshots/latest/states/mobile-narrow-320-light.png" width="160"></a> | <a href="docs/screenshots/latest/states/mobile-long-title-bottom-light.png"><img src="docs/screenshots/latest/states/mobile-long-title-bottom-light.png" width="160"></a> |

原图目录：[docs/screenshots/latest/](docs/screenshots/latest/)，v0.5.11 存档：[docs/screenshots/v0.5.11/](docs/screenshots/v0.5.11/)（历史版本 [v0.5.10](docs/screenshots/v0.5.10/) 保留）。截图脚本：[`scripts/capture-screenshots.mjs`](scripts/capture-screenshots.mjs)。

## 能做什么

- **本地音乐**：桌面端选择文件夹，手机端选择音频文件，支持 mp3、flac、m4a、ogg、wav，自动读取歌名、歌手和内嵌封面。
- **黑胶播放页**：唱片中间显示这首歌的封面，播放时转动，暂停后停在当前角度。
- **纯享模式**：全屏模糊封面背景，当前歌词在正中放大；宽屏左边是封面、右边是歌词；按钮 3 秒后自动隐藏。
- **三行歌词**：原文、音译、翻译可以分别开关、调整顺序。同名 `歌曲.lrc` 是原文，`歌曲.tr.lrc` 是翻译，`歌曲.roma.lrc` 是音译；没有音译时，中文自动生成拼音，日文和韩文自动转成罗马字。
- **歌单**：新建、改名、删除，加入或移除歌曲。
- **自定义音源**：填写你自己有权使用的接口地址和字段位置，点「测试连接」即可，配置可以导入和导出 JSON。说明见 `docs/06-自定义音源.md`。
- **封面补全**：本地歌曲没有封面时，可以按歌名从 iTunes 公开接口补一张图（只取封面，可以在设置里关闭）。

| 手机纯享 | 手机首页 |
| --- | --- |
| <img src="docs/screenshots/v0.5.9/player-pure-mobile.png" width="260"> | <img src="docs/screenshots/v0.5.9/player-home-mobile.png" width="260"> |

## 版权说明

Afterglow 只是一个播放器，仅供个人学习和自用。它不提供任何音乐内容，不包含解锁或灰色音源，不破解会员和付费限制，不解密 DRM 或 ncm 文件。请只播放你有权使用的音乐，尊重音乐人的权利。

## 从源码运行

需要 Node.js 22.13 或更高版本。

```bash
npm install
npm run dev        # 开发模式，浏览器打开 http://127.0.0.1:5173
npm test           # 测试
npm run typecheck  # 类型检查
```

Windows 安装包用 Electron 打包，Android 安装包用 Capacitor 打包。设计文档在 `docs/` 目录。
