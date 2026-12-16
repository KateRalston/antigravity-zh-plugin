# Antigravity 中文插件

把 Google Antigravity 桌面版的界面全部显示为简体中文，并把界面字体换成更好看的中文字体（默认思源黑体）。

> 非官方社区插件，与 Google 无关。适用于 Windows 版 Antigravity 2.41.1。
>
> 作者：KateRalston。由 Claude（Anthropic 的 AI 助手）协助开发。

## 下载安装

到 [Releases](../../releases) 下载 `Antigravity-zh-plugin-x.y.z.msi`，双击安装：

- 不需要管理员权限，也不需要另装 Node.js。
- Antigravity 正在运行时会弹窗询问是否关闭，装完自动重新打开。
- 在 Windows“设置 → 应用 → 已安装的应用”里卸载，Antigravity 会还原为原版。
- Antigravity 自动更新后界面会变回英文：在“开始”菜单运行“重新应用 Antigravity 中文插件”即可。

MSI 只支持装在默认位置（`%LOCALAPPDATA%\Programs\Antigravity`）的 Antigravity。装在其他位置时，下载源码，运行 `Antigravity中文插件\安装中文插件.cmd`。

详细说明见 [Antigravity中文插件/使用说明.md](Antigravity中文插件/使用说明.md)。

## 翻译了什么

- 主界面全部页面：补齐了官方中文语言包漏掉的 500 多条，以及写死在程序里、没有走语言包的文字。
- 菜单、右键菜单、托盘菜单，系统对话框和通知。
- 加载页、断线页、SSH 提示、安装向导等内置页面。

不翻译：对话内容、代码、终端输出、文件名、智能体浏览器里的网页、模型名和品牌名。

## 工作原理

安装程序借用 Antigravity.exe 自带的 Node 运行环境，修改 `resources\app.asar`：

- 在主进程入口加一行代码，载入 `agzh/main-hook.js`：强制中文界面语言，翻译原生菜单、对话框和通知。
- 在预加载脚本末尾加一段代码：给界面页面注入翻译引擎（`core.js` + `page.js`），合并补充翻译、替换残留英文，并设置字体。
- 原文件备份为 `app.asar.agzh-backup`。卸载时去掉注入的代码，结果与原版逐字节一致。

## 目录

| 路径 | 内容 |
| --- | --- |
| `Antigravity中文插件/` | 插件本体：安装/卸载脚本、设置、插件程序和生成好的词典 |
| `build/dict-src.js` | 手工维护的词典：菜单、界面固定文字、句式、术语修正 |
| `build/supplement-zh.js` | 官方语言包里漏翻的条目的译文（与 `build/ref/untranslated.json` 一一对应） |
| `build/build.js` | 生成 `Antigravity中文插件/plugin/agzh/data.json` |
| `build/msi/make-msi.ps1` | 用 Windows 自带的 Windows Installer 接口生成 MSI（无需 WiX） |
| `build/test/` | 测试脚本 |

## 开发

```powershell
node build/build.js                                   # 生成词典
powershell -ExecutionPolicy Bypass -File build/msi/make-msi.ps1 -Version 1.0.0   # 生成 dist/*.msi
node build/test/asar-test.js <app.asar 路径> <临时目录>   # 打补丁 / 去补丁的往返测试
```

`build/test/catalog-test.js` 需要 Antigravity 自带的完整语言包 `build/ref/i18n-en.json` 和 `i18n-zh-CN.json`。仓库里不附带，可以在 Antigravity 运行时从 `http://127.0.0.1:<端口>/i18n/en.json` 和 `/i18n/zh-CN.json` 导出（端口见 `%APPDATA%\Antigravity\logs\main.log` 里的 `Local:` 一行）。

## 字体

默认字体列表为 Anthropic Sans、Styrene B、思源黑体（Noto Sans SC）……微软雅黑。Anthropic 的字体是商业授权字体，本插件不附带，电脑上装了才会用到。可以在 `设置.json` 里改。

## 许可证

[MIT](LICENSE)。Antigravity 是 Google 的产品，本插件只包含翻译和补丁代码，不包含 Antigravity 本身的任何文件。
