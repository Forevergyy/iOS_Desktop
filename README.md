# iOS 桌面整理器

把桌面上散落的图标收进 iOS 风格的半透明圆角卡片：热键呼出全屏主屏，自动分组，点开文件夹才展开。

## 功能

- 全局热键呼出 / 收起，默认 `Ctrl+Alt+Space`。
- 背景直接使用当前 Windows 壁纸（不做模糊或压暗）。
- 自动把「个人桌面 + 公共桌面」的项目分为八类：网盘、游戏、数学、学业、项目、工具、文档、杂物。
- 每类一张玻璃卡片，内部 3×3 缩略图标，缩略图下方直接显示项目名称；图标使用 Windows 原生的文件夹/应用图标。
- 支持自定义分组：右键空白处或分组卡片即可新建、重命名、删除分组；右键项目可“移到”任意分组。
- 点击卡片放大展开，点图标用系统默认方式打开；打开后启动器留在应用窗口下方，继续作为桌面背景。
- 桌面变化后台自动刷新（防抖 300ms），呼出时直接使用内存快照。
- 全程只读，不移动、不重命名、不删除任何文件。

## 日常使用

推荐双击 `dist\win-unpacked\iOS桌面.exe`（解压后的文件夹版，启动最快）。
便携单文件 `iOS桌面 1.0.0.exe` 每次启动都要先把程序解压到临时目录，冷启动会慢几秒；它适合拷贝分发，不适合日常快速启动。

- 按热键呼出；`Esc` 从展开视图回到主屏，再按一次退出到原生桌面。
- 点击任意项目后，启动器留在应用窗口下方，继续作为桌面背景；按热键可再次把桌面唤到最前。
- 托盘菜单：显示 / 重新分组 / 退出。

## 开发

```bash
npm install
npm start        # 源码运行
npm test         # 单元测试（node --test）
npm run dist     # 打包免安装 exe 到 dist/
```

如果本机 `HTTP(S)_PROXY` 指向未运行的代理，安装依赖时需临时去掉代理并使用国内镜像：

```bash
env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
  ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm install
```

调试辅助环境变量：

- `ORG_DEV=1`：启动时打开 DevTools。
- `ORG_AUTOSHOW=1`：启动 1.5s 后自动呼出。
- `ORG_SCREENSHOT=<前缀>`：自动截图主屏 / 展开 / 收起，并打印帧耗时与覆盖探针后退出。

## 右键菜单

- **空白处右键**：新建分组、重新扫描桌面、退出。
- **分组卡片右键**：自定义分组可重命名/删除；也可新建分组。
- **展开后的项目右键**：打开、打开所在位置、移到其他分组、新建分组并移入。

## 配置

配置文件：`%APPDATA%\ios-desktop-organizer\config.json`

```json
{
  "hotkey": "Control+Alt+Space",
  "overrides": {
    "微积分作业": "学业"
  },
  "customGroups": [
    { "name": "我的常用", "items": ["微信.lnk", "Visual Studio Code.lnk"] }
  ]
}
```

- `hotkey` 使用 Electron accelerator 写法。
- `overrides` 的键是文件名（含扩展名），值是八类之一；优先级低于自定义分组。
- `customGroups` 是自定义分组，界面里的右键操作会自动维护；自定义分组永远显示（空组也显示），项目离开自定义分组后回到自动分类。
- 启动时先显示上一次的快照，桌面扫描和图标更新在后台完成。

## 不会动你的文件

程序只读桌面目录；写操作只有两处：上面的配置文件和 `%APPDATA%\ios-desktop-organizer\icon-cache` 图标缓存。

## 卸载

退出托盘程序，删除 exe（或项目目录）和 `%APPDATA%\ios-desktop-organizer` 即可。
