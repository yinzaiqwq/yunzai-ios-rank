# Yunzai iOS App Store 排行榜

为 Yunzai 提供 iPhone App Store 整榜与单应用排名查询，无须 API Key。支持名称／AppID 查询、畅销／付费榜 Top 200、单应用图片卡片及图片帮助菜单，附完整模板和猫猫配图。

## 安装

需要 Node.js 18 或以上、支持 `e.runtime.render` 的 Yunzai，以及可正常截图的 Puppeteer／Chromium。服务器使用 TRSS-Yunzai；其他分支需提供兼容的渲染接口。

在 **Yunzai 根目录**执行：

```bash
git clone https://github.com/yinzaiqwq/yunzai-ios-rank.git plugins/ios-rank
```

然后重启 Yunzai。插件没有额外 npm 依赖，无须在插件目录执行安装命令。

也可在 GitHub 点击 **Code → Download ZIP**，将整个目录解压到 `Yunzai/plugins/ios-rank/`。目录结构：

```text
plugins/ios-rank/
├── index.js
├── package.json
└── resources/
    ├── rank.html
    ├── app-rank.html
    ├── app-help.html
    └── ios-rank/
        └── maomao.jpg
```

请保留完整目录，单独下载 `index.js` 会缺少模板和图片。若已有 `plugins/example/app数据.js`，先将旧脚本移出 `plugins` 目录，避免重复响应；不要同时加载两个版本。安装文件夹可以改名，插件会自动识别资源目录。

## 使用

### 单应用查询

```text
ios鸣潮
#ios鸣潮
ios6450693428
#查ios 鸣潮
ios 鸣潮 日本 游戏 畅销榜
ios "游戏"
```

按名称搜索，或按 AppID 精确查找。图片卡片展示应用图标、总榜与分类榜排名；名称含空格或与参数重名时使用英文双引号。重名时给出候选列表，不会随意挑选一项。图片不可用时回退为文字。

### 整张榜单

```text
ios
#ios畅销榜 top200
#ios游戏榜 top200
#ios美国免费榜 top50
#appstore日本付费榜 top10
#苹果商店排行榜 中国 社交 top30
```

### 帮助菜单

```text
ios帮助
#ios帮助
ios菜单
ios help
```

群里配置了机器人别名时，也可发送 `音仔ios帮助`、`音仔#ios帮助`（将“音仔”替换成你的机器人别名）。别名由 Yunzai 宿主处理，不是插件固定前缀。

图片帮助中包含单应用查询、Top 200 榜单、地区与分类参数及数据限制。插件优先级设为 299，以优先于原神抽卡插件的 `ios帮助`。

### 参数

| 参数 | 可选值 | 默认值 |
| --- | --- | --- |
| 榜单 | 畅销榜、免费榜、付费榜 | 畅销榜 |
| 整榜数量 | `top1` 至 `top200`（不用于单应用查询） | 100 |
| 地区 | 中国、美国、日本、韩国、英国、香港、台湾、加拿大、澳大利亚、德国、法国 | 中国 |
| 分类 | 游戏、娱乐、摄影、社交、商务、教育、财务、健康、生活、医疗、音乐、导航、新闻、效率、参考、购物、体育、旅游、工具、天气 | 全部分类 |

前缀支持 `ios`、`appstore`、`苹果商店`，`#` 可省略，英文大小写均可。默认整榜为中国 iPhone 总畅销榜 Top 100；默认单应用查询检查最多 200 名。图片时间使用北京时间。

## 数据来源与限制

- 畅销榜、付费榜优先使用 Apple 同源 `viewTop` 数据，最多检查 200 名；失败时回退 Apple iTunes RSS，并提示实际返回范围。
- 免费榜继续使用 Apple RSS，通常最多返回 100 条。输入 `top200` 不代表数据源一定能提供 200 条。
- 名称搜索与 AppID 详情来自 Apple iTunes Search／Lookup。应用信息与榜单可能存在更新延迟；地区、分类、榜型不同，排名也不同。
- “未收录”仅表示未出现在接口返回范围内，不能据此推断更深名次。数据源失败与未上榜会分别提示。
- **Apple 这些接口不提供流水金额**，插件不估算收入，也不生成虚假涨跌或分类排名。
- 请求超时 15 秒，成功结果缓存最长 5 分钟。服务器需能访问 `itunes.apple.com` 及 Apple 图标 CDN。
- Apple 端点可用性可能变化；接口回退时以图片或文字中的实际范围为准。

## 更新与卸载

在 Yunzai 根目录更新后重启：

```bash
git -C plugins/ios-rank pull --ff-only
```

卸载时移走 `plugins/ios-rank` 目录，再重启 Yunzai。

## 常见问题

- **没有回应**：检查启动日志是否加载 `AppStore排行榜`，确认没有保留旧脚本；检查群命令前缀、机器人别名和其他插件的指令冲突。
- **帮助出现抽卡记录菜单**：更新到此版本并重启；如设置了机器人别名，可用“别名 + ios帮助”。
- **HTTP 错误／超时**：检查 Apple 接口连通性；不需要 API Key。
- **图片不可用**：确认 Yunzai 自带图片命令可用、Chromium 与中文字体正常；单应用卡片和帮助支持文字回退。
- **配图缺失**：保留 `resources/ios-rank/maomao.jpg`，并确保进程可读取。

## 开发检查

在仓库目录执行：

```bash
npm run check
npm test
```

离线测试使用最小 Yunzai 环境和可控接口响应，不启动机器人、不向 QQ 发消息。本项目依赖宿主 Yunzai，不能作为独立 Node.js 程序直接启动。真实 Apple 接口、宿主跨插件分发与 Chromium 截图需在部署环境另行验证。

## 配图

猫猫配图随原插件提供，未附独立作者或授权来源信息；素材权利属于各自权利人，本仓库不声明额外授权。可以替换 `resources/ios-rank/maomao.jpg` 为自己的图片。
