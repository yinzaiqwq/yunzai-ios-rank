import plugin from '../../lib/plugins/plugin.js'
import { basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Resolve the installed folder and asset URLs, including spaces and Windows paths.
const pluginName = basename(dirname(fileURLToPath(import.meta.url)))
const resourcePath = new URL('./resources/', import.meta.url).href

const MAX_RANK = 200
const CACHE_TTL = 5 * 60 * 1000
const cache = new Map()
const pending = new Map()
const storefronts = {
  cn: 143465, us: 143441, jp: 143462, kr: 143466, gb: 143444,
  hk: 143463, tw: 143470, ca: 143455, au: 143460, de: 143443, fr: 143442
}
const chartIds = { topgrossing: '38', toppaid: '30' }
const nativeUserAgent = 'iTunes/12.12.9 (Windows; Microsoft Windows 10 x64 Professional Edition (Build 19045); x64) AppleWebKit/7609.1024.1.1.1 Version/15.6.1 Safari/7609.1024.1.1.1'

export class AppStoreRank extends plugin {
  constructor() {
    super({
      name: 'AppStore排行榜',
      dsc: '查询iOS榜单及单应用排名（Apple同源接口）',
      event: 'message',
      // Run before gcLog (300), which also registers ios帮助.
      priority: 299,
      rule: [
        { reg: /^#?查?(?:ios|appstore|苹果商店)\s*(?:帮助|菜单|help)$/i, fnc: 'appStoreHelp' },
        { reg: /^#?查(?:ios|appstore|苹果商店)(?:\s.*)?$/i, fnc: 'appStoreApp' },
        { reg: /^#?(?:appstore|ios|苹果商店).*$/i, fnc: 'appStoreRank' }
      ]
    })
    this.genreMap = {
      '游戏': 6014, '娱乐': 6016, '摄影': 6008, '社交': 6005,
      '商务': 6000, '教育': 6017, '财务': 6015, '健康': 6013,
      '生活': 6012, '医疗': 6020, '音乐': 6011, '导航': 6010,
      '新闻': 6009, '效率': 6007, '参考': 6006, '购物': 6024,
      '体育': 6004, '旅游': 6003, '工具': 6002, '天气': 6001
    }
    this.countryMap = {
      '中国': 'cn', '美国': 'us', '日本': 'jp', '韩国': 'kr',
      '英国': 'gb', '香港': 'hk', '台湾': 'tw', '加拿大': 'ca',
      '澳大利亚': 'au', '德国': 'de', '法国': 'fr'
    }
  }

  async appStoreHelp(e) {
    const data = {
      title: 'iOS 查询帮助', subtitle: '查一个应用，或查看整张榜单', saveId: 'help',
      sections: [
        {
          title: '单应用查询', items: [
            { command: 'ios鸣潮', description: '按名称查询，图片展示总榜与分类榜排名' },
            { command: 'ios6450693428', description: '按 AppID 精确查询，适合重名应用' },
            { command: 'ios "游戏"', description: '名称含空格或与参数重名时，加英文双引号' }
          ]
        },
        {
          title: '整张榜单', items: [
            { command: 'ios', description: '中国 iPhone 总畅销榜，默认 TOP 100' },
            { command: 'ios畅销榜 top200', description: '查看畅销榜前 200 名' },
            { command: 'ios付费榜 top50', description: '查看付费榜前 50 名' },
            { command: 'ios免费榜 top100', description: '查看免费榜，以接口实际返回数量为准' }
          ]
        },
        {
          title: '地区与分类组合', items: [
            { command: 'ios游戏榜 日本 top200', description: '日本商店 · 游戏分类 · 畅销榜前 200 名' },
            { command: 'ios 6450693428 中国 游戏 畅销榜', description: '指定单应用的地区、分类与榜型' }
          ]
        }
      ],
      countries: Object.keys(this.countryMap), genres: Object.keys(this.genreMap),
      tips: [
        '# 号可加可不加，ios 大小写均可；发送 ios帮助 可查看本菜单。',
        '单应用选项放在名称或 AppID 后，用空格分隔。默认：中国 · iPhone · 畅销榜。',
        `畅销榜、付费榜支持 1～${MAX_RANK} 名；免费榜通常最多 100 条，以实际返回为准。`,
        '未收录仅表示未出现在接口返回范围内，无法确认更深名次。',
        '数据缓存最长 5 分钟；Apple 未提供流水金额。'
      ]
    }
    try {
      return await this.renderApp(e, data, 'app-help.html')
    } catch (err) {
      console.warn('[AppStore帮助] 图片不可用，回退文字:', err.message)
      const lines = [data.title, data.subtitle, '']
      for (const section of data.sections) {
        lines.push(section.title, ...section.items.map(item => `${item.command}\n  ${item.description}`), '')
      }
      lines.push(`支持地区：${data.countries.join('、')}`, `支持分类：${data.genres.join('、')}`, '', ...data.tips)
      return this.reply(e, lines.join('\n'))
    }
  }

  parseCommand(msg, single = false) {
    const parsed = {
      type: 'topgrossing', typeName: '畅销榜', genre: '', genreName: '',
      country: 'cn', countryName: '中国', limit: single ? MAX_RANK : 100
    }
    const applyOption = token => {
      const country = Object.entries(this.countryMap).find(([name, code]) => token === name || token.toLowerCase() === code)
      if (country) {
        [parsed.countryName, parsed.country] = country
        return true
      }
      const types = { '免费': ['topfree', '免费榜'], '付费': ['toppaid', '付费榜'], '畅销': ['topgrossing', '畅销榜'] }
      const name = token.replace(/榜$/, '')
      if (types[name]) {
        [parsed.type, parsed.typeName] = types[name]
        return true
      }
      if (this.genreMap[name]) {
        parsed.genre = this.genreMap[name]
        parsed.genreName = name
        return true
      }
      return false
    }

    if (single) {
      const parts = msg.replace(/^#?查?(?:ios|appstore|苹果商店)\s*/i, '').trim().match(/"[^"]*"|'[^']*'|\S+/g) || []
      // Only complete trailing options are consumed. Names containing 日本/游戏/数字 stay intact.
      while (parts.length > 1 && applyOption(parts[parts.length - 1])) parts.pop()
      parsed.query = parts.join(' ').replace(/^(["'])(.*)\1$/, '$2').trim()
      return parsed
    }

    if (/免费/.test(msg)) applyOption('免费')
    else if (/付费/.test(msg)) applyOption('付费')
    for (const name of Object.keys(this.genreMap)) {
      if (msg.includes(name)) { applyOption(name); break }
    }
    for (const name of Object.keys(this.countryMap)) {
      if (msg.includes(name)) { applyOption(name); break }
    }
    const number = msg.match(/(?:top|t)\s*(\d+)/i) || msg.match(/(\d+)\s*$/)
    if (number) {
      parsed.limit = Number(number[1])
      if (!Number.isSafeInteger(parsed.limit) || parsed.limit < 1 || parsed.limit > MAX_RANK) {
        throw new Error(`榜单数量须在 1～${MAX_RANK} 之间，例如 #ios畅销榜 top200`)
      }
    }
    return parsed
  }

  async requestJSON(url, headers = {}) {
    const key = `${headers['X-Apple-Store-Front'] || ''}:${url}`
    const hit = cache.get(key)
    if (hit && hit.expires > Date.now()) return hit.data
    if (pending.has(key)) return pending.get(key)
    const request = (async () => {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), 15000)
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0', ...headers },
          signal: controller.signal
        })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        // Keep the timeout active until the response body is fully read.
        const data = await response.json()
        cache.set(key, { data, expires: Date.now() + CACHE_TTL })
        if (cache.size > 100) cache.delete(cache.keys().next().value)
        return data
      } finally {
        clearTimeout(timeout)
      }
    })()
    pending.set(key, request)
    try { return await request } finally { pending.delete(key) }
  }

  async fetchRSS({ type, genre, country, limit }) {
    const url = `https://itunes.apple.com/${country}/rss/${type}applications/limit=${limit}${genre ? `/genre=${genre}` : ''}/json`
    const data = await this.requestJSON(url)
    if (!data?.feed) throw new Error('Apple RSS 返回格式异常')
    const entries = data.feed.entry || []
    const list = (Array.isArray(entries) ? entries : [entries]).map((entry, index) => ({
      rank: index + 1,
      id: String(entry.id?.attributes?.['im:id'] || ''),
      name: entry['im:name']?.label || '未知',
      artist: entry['im:artist']?.label || '未知开发商',
      category: entry.category?.attributes?.label || '未知分类',
      price: /^(获取|Get)$/.test(entry['im:price']?.label) ? '免费' : (entry['im:price']?.label || '未提供'),
      icon: entry['im:image']?.[2]?.label || entry['im:image']?.[0]?.label || ''
    }))
    return { ids: list.map(app => app.id), list, source: 'Apple iTunes RSS', note: '' }
  }

  async fetchChart(parsed) {
    const popId = chartIds[parsed.type]
    if (popId && storefronts[parsed.country]) {
      try {
        const url = new URL('https://itunes.apple.com/WebObjects/MZStore.woa/wa/viewTop')
        url.search = new URLSearchParams({ genreId: String(parsed.genre || 36), popId, cc: parsed.country, dataOnly: 'true', num: String(MAX_RANK) })
        const data = await this.requestJSON(url.href, {
          'User-Agent': nativeUserAgent,
          'X-Apple-Store-Front': `${storefronts[parsed.country]},32`
        })
        const chart = data?.selectedChart
        if (String(chart?.id) !== popId || !Array.isArray(chart.adamIds) || !chart.adamIds.length) {
          throw new Error('Apple 完整榜单返回格式或榜型异常')
        }
        const ids = chart.adamIds.map(String).slice(0, parsed.limit)
        if (ids.some(id => !/^\d+$/.test(id)) || new Set(ids).size !== ids.length) {
          throw new Error('Apple 完整榜单 AppID 异常')
        }
        return { ids, source: 'Apple iTunes viewTop', note: '' }
      } catch (err) {
        console.warn('[AppStore排行榜] 完整榜单失败，回退 RSS:', err.message)
        const fallback = await this.fetchRSS(parsed)
        fallback.note = '完整榜单接口暂不可用，已回退 RSS；仅能确认本次实际返回范围内的排名。'
        return fallback
      }
    }
    // The native free chart has a different ordering from RSS. Keep the existing RSS ranking convention.
    return this.fetchRSS(parsed)
  }

  appInfo(app) {
    return {
      id: String(app.trackId), name: app.trackName || '未知',
      artist: app.artistName || app.sellerName || '未知开发商',
      category: Object.keys(this.genreMap).find(name => this.genreMap[name] === Number(app.primaryGenreId)) || app.primaryGenreName || '未知分类',
      genre: app.primaryGenreId,
      price: app.price === 0 ? '免费' : (app.formattedPrice || (app.price != null ? `${app.price} ${app.currency || ''}`.trim() : '未提供')),
      icon: app.artworkUrl100 || app.artworkUrl60 || ''
    }
  }

  async lookupApps(ids, country) {
    const url = new URL('https://itunes.apple.com/lookup')
    url.search = new URLSearchParams({ id: ids.join(','), country, entity: 'software' })
    const data = await this.requestJSON(url.href)
    if (!Array.isArray(data?.results)) throw new Error('Apple 详情接口返回格式异常')
    return data.results.filter(app => app.trackId && app.kind === 'software').map(app => this.appInfo(app))
  }

  async fetchRank(parsed) {
    const chart = await this.fetchChart(parsed)
    if (chart.list || !chart.ids.length) return { ...chart, list: chart.list || [] }
    const batches = []
    for (let i = 0; i < chart.ids.length; i += 100) batches.push(this.lookupApps(chart.ids.slice(i, i + 100), parsed.country))
    const details = await Promise.allSettled(batches)
    const apps = new Map(details.filter(result => result.status === 'fulfilled').flatMap(result => result.value).map(app => [app.id, app]))
    const list = chart.ids.map((id, index) => ({
      rank: index + 1, id, name: `AppID ${id}（详情暂不可用）`,
      artist: '未知开发商', category: '未知分类', price: '未提供', icon: '', ...apps.get(id)
    }))
    // Lookup order and missing records must never change chart positions.
    if (chart.ids.some(id => !apps.has(id))) chart.note += ' 部分应用详情暂不可用，已保留原排名和 AppID。'
    return { ...chart, list }
  }

  async appStoreRank(e) {
    const suffix = e.msg.trim().replace(/^#?(?:appstore|ios|苹果商店)/i, '').trim()
    const rankOptions = [
      '排行榜', '排行', '榜单', '畅销榜?', '免费榜?', '付费榜?',
      ...Object.keys(this.genreMap).map(name => `${name}榜?`),
      ...Object.keys(this.countryMap), '(?:top|t)\\s*\\d+', '\\d{1,3}(?!\\d)'
    ]
    // Preserve existing chart commands; an app name or AppID selects a single app.
    if (!new RegExp(`^(?:\\s*(?:${rankOptions.join('|')}))*\\s*$`, 'i').test(suffix)) {
      return this.appStoreApp(e)
    }
    try {
      const parsed = this.parseCommand(e.msg.trim())
      await this.reply(e, `正在获取 ${parsed.countryName} iPhone ${parsed.genreName || '总'}${parsed.typeName} TOP ${parsed.limit}…`)
      const result = await this.fetchRank(parsed)
      if (!result.list.length) return this.reply(e, '未获取到榜单数据，请稍后重试')
      if (result.list.length < parsed.limit) result.note += ` 请求 TOP ${parsed.limit}，该接口本次仅返回 ${result.list.length} 条，无法继续翻页确认更深名次。`
      if (result.note.trim()) await this.reply(e, result.note.trim())
      await this.renderRank(e, result.list, { ...parsed, source: result.source })
      return true
    } catch (err) {
      console.error('[AppStore排行榜] 错误:', err)
      return this.reply(e, `获取数据失败：${err.message}`)
    }
  }

  async resolveApp(query, country) {
    const id = query.match(/^(?:(?:id|appid[:：=]?)\s*(\d+)|(\d{6,}))$/i)
    if (id) return this.lookupApps([id[1] || id[2]], country)
    const url = new URL('https://itunes.apple.com/search')
    url.search = new URLSearchParams({ term: query, country, entity: 'software', limit: '20' })
    const data = await this.requestJSON(url.href)
    if (!Array.isArray(data?.results)) throw new Error('Apple 搜索接口返回格式异常')
    const apps = data.results.filter(app => app.trackId && app.kind === 'software').map(app => this.appInfo(app))
    const normalize = name => name.normalize('NFKC').toLowerCase().replace(/[\p{P}\p{Z}\s]/gu, '')
    const exact = apps.filter(app => normalize(app.name) === normalize(query))
    return exact.length ? exact : apps
  }

  async appStoreApp(e) {
    try {
      const parsed = this.parseCommand(e.msg.trim(), true)
      if (!parsed.query) return this.appStoreHelp(e)
      const apps = await this.resolveApp(parsed.query, parsed.country)
      if (!apps.length) return this.reply(e, `在${parsed.countryName}商店未找到该应用，请核对名称、AppID 或地区。`)
      if (apps.length > 1) {
        return this.reply(e, `找到多个应用，请使用 AppID 精确查询：\n${apps.slice(0, 5).map(app => `${app.name}｜${app.artist}\n#ios ${app.id} ${parsed.countryName}${parsed.genreName ? ` ${parsed.genreName}` : ''} ${parsed.typeName}`).join('\n')}`)
      }
      const app = apps[0]
      const genre = parsed.genre || app.genre
      const genreName = parsed.genreName || Object.keys(this.genreMap).find(name => this.genreMap[name] === Number(genre)) || app.category
      const targets = [{ ...parsed, genre: '', label: `总${parsed.typeName}` }]
      if (genre && Number(genre) !== 36) targets.push({ ...parsed, genre, label: `${genreName}${parsed.typeName}` })
      const results = await Promise.allSettled(targets.map(target => this.fetchChart(target)))
      const lines = [`${app.name}`, `AppID：${app.id}`, `开发商：${app.artist}`, `地区：${parsed.countryName} · iPhone`]
      const sources = new Set()
      const charts = []
      const notes = new Set()
      results.forEach((result, index) => {
        const label = targets[index].label
        if (result.status !== 'fulfilled') {
          const message = `查询失败（${result.reason.message}）`
          lines.push(`${label}：${message}`)
          charts.push({ label, rank: null, status: 'error', coverage: 0, message })
          return
        }
        const chart = result.value
        sources.add(chart.source)
        const position = chart.ids.indexOf(app.id)
        const rank = position >= 0 ? position + 1 : null
        const message = rank !== null ? `已核对该数据源返回的前 ${chart.ids.length} 名` : (chart.ids.length ? `未出现在该接口返回的前 ${chart.ids.length} 名，无法确认更深名次` : '暂无榜单数据')
        charts.push({ label, rank, status: rank !== null ? 'ranked' : (chart.ids.length ? 'unlisted' : 'empty'), coverage: chart.ids.length, message })
        lines.push(`${label}：${rank !== null ? `第 ${rank} 名` : message}`)
        if (chart.note) { lines.push(chart.note); notes.add(chart.note) }
      })
      const source = [...sources].join(' / ') || 'Apple iTunes'
      lines.push(`应用售价：${app.price}`, '流水：Apple 公开榜单/详情接口不提供流水金额。',
        `商店：https://apps.apple.com/${parsed.country}/app/id${app.id}`,
        `数据源：${source}（缓存最长 5 分钟）`)
      try {
        return await this.renderApp(e, {
          app, charts, notes: [...notes], source,
          countryName: parsed.countryName, typeName: parsed.typeName,
          time: new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }),
          saveId: `app-${app.id}-${parsed.country}-${parsed.type}-${genre || 'all'}`
        })
      } catch (err) {
        console.warn('[AppStore单应用] 图片不可用，回退文字:', err.message)
        return this.reply(e, lines.join('\n'))
      }
    } catch (err) {
      console.error('[AppStore单应用] 错误:', err)
      return this.reply(e, `查询失败：${err.message}`)
    }
  }

  async renderApp(e, data, template = 'app-rank.html') {
    if (!e.runtime?.render) throw new Error('当前环境没有图片渲染器')
    const image = await e.runtime.render(pluginName, template, {
      ...data, resourcePath, imgType: 'png',
      pageGotoParams: { waitUntil: 'networkidle0', timeout: 20000 }
    }, { retType: 'base64' })
    if (!image) throw new Error('图片渲染未返回结果')
    return this.reply(e, image)
  }

  async renderRank(e, list, { typeName, genreName, countryName, source }) {
    const now = new Date()
    const renderData = {
      title: `${countryName} iPhone/iOS ${genreName || '总'}${typeName}`,
      rankLabel: genreName ? '分类榜' : '总榜',
      limit: list.length,
      date: now.toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '-'),
      time: now.toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
      // RSS/viewTop provide neither rank movements nor a separate category rank.
      list: list.map(app => ({ ...app, subRank: '—', changeText: '暂无', changeClass: 'change-flat' })),
      source, resourcePath, imgType: 'png'
    }
    await e.runtime.render(pluginName, 'rank.html', renderData, {
      pageGotoParams: { waitUntil: 'networkidle0' }
    })
  }

  async reply(e, msg) {
    await (e.reply ? e.reply(msg) : this.e.reply(msg))
    return true
  }
}
