import plugin from '../../lib/plugins/plugin.js'
import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const pluginName = basename(dirname(fileURLToPath(import.meta.url)))

export class AppStoreRank extends plugin {
  constructor() {
    super({
      name: 'AppStore排行榜',
      dsc: '查询iOS App Store应用排行榜（Apple官方免费API）',
      event: 'message',
      priority: 5000,
      rule: [
        {
          reg: new RegExp('^#?(appstore|ios|苹果商店)(排行榜|排行|榜单|畅销榜|免费榜|付费榜|游戏榜|娱乐榜|社交榜|工具榜|音乐榜|摄影榜|教育榜|财务榜|新闻榜|体育榜|旅游榜|生活榜|效率榜|购物榜|天气榜|医疗榜|导航榜|参考榜|商务榜|健康榜)?(\s*top?\d+)?.*$', 'i'),
          fnc: 'appStoreRank'
        }
      ]
    })

    this.genreMap = {
      '游戏': 6014, '娱乐': 6016, '摄影': 6008, '社交': 6005,
      '商务': 6000, '教育': 6021, '财务': 6015, '健康': 6013,
      '生活': 6012, '医疗': 6020, '音乐': 6011, '导航': 6010,
      '新闻': 6009, '效率': 6007, '参考': 6006, '购物': 6024,
      '体育': 6004, '旅游': 6003, '工具': 6002, '天气': 6001,
    }

    this.countryMap = {
      '中国': 'cn', '美国': 'us', '日本': 'jp', '韩国': 'kr',
      '英国': 'gb', '香港': 'hk', '台湾': 'tw', '加拿大': 'ca',
      '澳大利亚': 'au', '德国': 'de', '法国': 'fr',
    }
  }

  async appStoreRank(e) {
    const msg = e.msg.trim()
    try {
      const parsed = this.parseCommand(msg)
      await this.reply(e, `正在获取 ${parsed.countryName} iPhone ${parsed.typeName}${parsed.genreName ? '『' + parsed.genreName + '』' : ''} ${parsed.limit}强…`)

      const data = await this.fetchRank(parsed)
      if (!data || data.length === 0) {
        return this.reply(e, '未获取到数据，请稍后重试')
      }

   
      await this.renderRank(e, data, parsed)
      return true
    } catch (err) {
      console.error('[AppStore排行榜] 错误:', err)
      return this.reply(e, `获取数据失败：${err.message}`)
    }
  }

  parseCommand(msg) {
    let type = 'topgrossing', typeName = '畅销榜'
    let genre = '', genreName = ''
    let country = 'cn', countryName = '中国'
    let limit = 100

    if (/免费/.test(msg)) { type = 'topfree'; typeName = '免费榜' }
    else if (/付费/.test(msg)) { type = 'toppaid'; typeName = '付费榜' }
    else if (/畅销/.test(msg)) { type = 'topgrossing'; typeName = '畅销榜' }

    for (const [name, id] of Object.entries(this.genreMap)) {
      if (msg.includes(name)) { genre = id; genreName = name; break }
    }
    for (const [name, code] of Object.entries(this.countryMap)) {
      if (msg.includes(name)) { country = code; countryName = name; break }
    }

    const numMatch = msg.match(/(?:top)?\s*(\d+)/i)
    if (numMatch) {
      const n = parseInt(numMatch[1])
      if (n < 1 || n > 100) throw new Error('榜单数量请填写 1～100，例如：#ios游戏榜 top20')
      limit = n
    }

    return { type, typeName, genre, genreName, country, countryName, limit }
  }

  async fetchRank({ type, genre, country, limit }) {
    let url = `https://itunes.apple.com/${country}/rss/${type}applications/limit=${limit}/json`
    if (genre) {
      url = `https://itunes.apple.com/${country}/rss/${type}applications/limit=${limit}/genre=${genre}/json`
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15000)

    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        signal: controller.signal
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)

      const data = await response.json()
      const rawEntries = data?.feed?.entry
      const entries = Array.isArray(rawEntries) ? rawEntries : (rawEntries ? [rawEntries] : [])

      return entries.map((entry, index) => {
        let price = entry['im:price']?.label || '免费'
        if (price === '获取' || price === 'Get') price = '免费'
        return {
          rank: index + 1,
          name: entry['im:name']?.label || '未知',
          artist: entry['im:artist']?.label || '未知开发商',
          category: entry.category?.attributes?.label || '未知分类',
          price: price,
          icon: entry['im:image']?.[2]?.label || entry['im:image']?.[0]?.label || '',
        }
      })
    } finally {
      clearTimeout(timeout)
    }
  }

  async renderRank(e, list, { typeName, genreName, countryName, limit }) {
    const now = new Date()
    const dateStr = now.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '-')
    const timeStr = now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    const title = `${countryName} iPhone/iOS ${genreName || '总'}${typeName}`

    // RSS 仅提供本次排名，不提供历史涨跌和独立类目排名。
    const processedList = list.map(app => ({
      ...app, subRank: '—', changeText: '暂无数据', changeClass: 'change-flat'
    }))

    const renderData = {
      title,
      limit: Math.min(list.length, limit),
      date: dateStr,
      time: timeStr,
      list: processedList,
      imgType: 'png'
    }

    if (!e.runtime?.render) throw new Error('未找到 Yunzai 图片渲染器，请使用支持 e.runtime.render 的 Yunzai 并启用 Puppeteer')
    // runtime.render 自动发送图片；目录名可随安装位置变化。
    await e.runtime.render(pluginName, 'rank.html', renderData, {
      pageGotoParams: { waitUntil: 'networkidle0' }
    })
  }

  async reply(e, msg) {
    if (e.reply) {
      await e.reply(msg)
    } else {
      await this.e.reply(msg)
    }
    return true
  }
}
