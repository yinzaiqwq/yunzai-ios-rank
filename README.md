# Yunzai iOS App Store 排行榜

为 Yunzai 提供 iPhone App Store 榜单查询，使用 Apple iTunes RSS 数据，不需要申请 API Key。附带完整 HTML 模板和猫猫主题配图，支持一至三栏图片排版。

## 安装

需要 Node.js 18 或更高版本、支持 `e.runtime.render` 的 Yunzai，以及可正常截图的 Puppeteer / Chromium。已按本仓库发布版本在 TRSS-Yunzai 环境检查；其他分支请先确认渲染接口兼容。

在 **Yunzai 根目录**执行：

```bash
git clone https://github.com/yinzaiqwq/yunzai-ios-rank.git plugins/ios-rank
```

然后重启 Yunzai。插件没有额外 npm 依赖，无须在插件目录执行安装命令。

也可点击 GitHub 的 **Code → Download ZIP**，将解压后的整个目录放到 `Yunzai/plugins/ios-rank/`。安装后的目录应为：

```text
Yunzai/
└── plugins/
    └── ios-rank/
        ├── index.js
        ├── package.json
        └── resources/
            ├── rank.html
            └── ios-rank/
                └── maomao.jpg
```

请保留完整目录。只下载 `index.js` 会缺少模板和图片。若以前已经安装 `plugins/example/app数据.js`，请先移走旧脚本，避免重复响应同一条指令。

## 使用

```text
#ios
#ios游戏榜 top20
#ios美国免费榜 top50
#appstore日本付费榜 top10
#苹果商店排行榜 中国 社交 top30
```

前缀支持 `ios`、`appstore`、`苹果商店`，`#` 可省略，英文大小写均可。

| 参数 | 可选值 | 默认值 |
| --- | --- | --- |
| 榜单 | 畅销榜、免费榜、付费榜 | 畅销榜 |
| 数量 | `top1` 至 `top100`，也可单独填写数字 | 100 |
| 地区 | 中国、美国、日本、韩国、英国、香港、台湾、加拿大、澳大利亚、德国、法国 | 中国 |
| 分类 | 游戏、娱乐、摄影、社交、商务、教育、财务、健康、生活、医疗、音乐、导航、新闻、效率、参考、购物、体育、旅游、工具、天气 | 全部分类 |

默认显示中国 iPhone 总畅销榜 Top100。25 条以内为单栏，26～60 条为两栏，超过 60 条为三栏。图片上的生成时间使用北京时间。

## 数据说明

- 排名、名称、开发商、分类和图标来自 Apple iTunes RSS。榜单以该接口实际返回的数据为准，接口更新可能有延迟。
- 接口未提供历史涨跌与独立类目排名，图片分别显示“暂无数据”和“—”，不会生成虚构排名。
- 某些地区、分类或榜单组合可能返回空数据，或由 Apple 返回 HTTP 错误；可以换用免费榜或其他地区重试。
- 请求超时为 15 秒。运行环境需要能访问 `itunes.apple.com` 及 Apple 图标 CDN。

## 更新与卸载

在 Yunzai 根目录更新后重启：

```bash
git -C plugins/ios-rank pull --ff-only
```

卸载时移走 `plugins/ios-rank` 目录，再重启 Yunzai 即可。

## 常见问题

- **没有回应**：确认目录层级正确，并查看 Yunzai 启动日志中是否加载了 `AppStore排行榜`。检查是否有其他插件抢先匹配了 `#ios`。
- **HTTP 错误或超时**：检查服务器能否访问 Apple 接口；这不需要 API Key。
- **图片生成失败**：先确认 Yunzai 自带的图片命令能正常工作，再检查 Puppeteer、Chromium 和中文字体。
- **配图丢失**：确保一起复制了 `resources/ios-rank/maomao.jpg`，且目录和文件可被 Yunzai 进程读取。

## 开发检查

在本仓库目录执行 `npm test`，会检查命令解析、RSS 数据处理、错误处理和渲染调用。测试使用临时的最小 Yunzai 环境，不会启动机器人或发送消息。

本项目依赖宿主 Yunzai，不能作为独立 Node.js 程序直接启动。

## 配图

猫猫主题配图是随原插件提供的展示素材，未附带独立的作者或授权来源信息；素材的权利属于各自权利人。本仓库不对其声明额外授权。可替换 `resources/ios-rank/maomao.jpg` 为自己的图片。
