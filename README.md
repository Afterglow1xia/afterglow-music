# Afterglow

Afterglow 是一款本地音乐播放器。导入自己的音乐，整理歌单，听歌时可以切换到黑胶或歌词界面。

[下载安装包](https://github.com/Afterglow1xia/afterglow-music/releases/latest) · [反馈问题](https://github.com/Afterglow1xia/afterglow-music/issues)

本项目基于飞猫音乐（feimao-music）继续开发，不内置在线曲库。

<p align="center">
  <img src="docs/showcase/desktop-home.jpg" alt="桌面端资料库" width="620">
  <img src="docs/showcase/mobile-player.jpg" alt="手机端黑胶播放界面" width="200">
</p>

## 下载

| 系统 | 文件 |
| --- | --- |
| Windows | `Afterglow-Setup-*.exe` |
| Linux | `Afterglow-*-amd64.deb` |
| Android | `Afterglow-*-android.apk` |
| iPhone / iPad | `Afterglow-*-ios-unsigned.ipa` |

历史版本见 [Releases](https://github.com/Afterglow1xia/afterglow-music/releases)。

## 核心功能

- **本地音乐**：桌面端选择文件夹，手机端选择音频文件，支持 MP3、FLAC、M4A、OGG、WAV，自动读取歌名、歌手和内嵌封面。
- **歌单管理**：新建、改名、删除歌单，加入或移除歌曲。
- **黑胶播放**：唱片中间显示歌曲封面，播放时转动，暂停后停止。
- **同步歌词**：支持同名 LRC 歌词，可分别显示原文、音译和翻译，也可以切换到纯享模式。
- **自定义音源**：连接自己有权使用的音乐接口，支持 JSON 导入和导出。参见[自定义音源说明](docs/06-自定义音源.md)。

## 运行方法

需要 Node.js 22.13 或更高版本。

```bash
npm install
npm run dev
```

浏览器打开 http://127.0.0.1:5173 。构建和启动生产版本：

```bash
npm run build
npm run start
```

## 上游致谢

Afterglow 基于飞猫音乐（feimao-music）继续开发，感谢原项目作者及贡献者。

请只播放你有权使用的音乐，尊重音乐人的权利。
