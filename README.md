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
