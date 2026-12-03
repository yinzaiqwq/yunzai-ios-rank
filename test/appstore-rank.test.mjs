import assert from 'node:assert/strict'
import test from 'node:test'
import { harness, pluginName, resourcePath } from './support/harness.mjs'

function software(id, name = `应用${id}`, genre = 6014) {
  return { kind: 'software', trackId: Number(id), trackName: name, artistName: '测试开发商',
    primaryGenreId: genre, primaryGenreName: '游戏', price: 0, artworkUrl100: 'https://example.test/icon.png' }
}

function native(ids, chartId = '38') {
  return { selectedChart: { id: chartId, adamIds: ids.map(String) } }
}

function rss(ids) {
  return { feed: { entry: ids.map(id => ({
    id: { attributes: { 'im:id': String(id) } },
    'im:name': { label: `应用${id}` }, 'im:artist': { label: '测试开发商' },
    category: { attributes: { label: '游戏' } }, 'im:price': { label: 'Get' }
  })) } }
}

function event(msg) {
  const replies = [], renders = []
  const image = { type: 'image', file: 'mock-app-rank.png' }
  return { msg, replies, renders, image, reply: async text => replies.push(text),
    runtime: { render: async (...args) => {
      renders.push(args)
      return args[3]?.retType === 'base64' ? image : true
    } } }
}

test('single-app parsing preserves embedded country, category, spaces and numbers', async () => {
  const { plugin } = await harness()
  for (const query of ['日本旅行2048', '游戏王2048', '2048', 'United States Travel']) {
    const parsed = plugin.parseCommand(`#查ios ${query}`, true)
    assert.equal(parsed.query, query)
    assert.equal(parsed.country, 'cn')
    assert.equal(parsed.genre, '')
    assert.equal(parsed.limit, 200)
  }
  const parsed = plugin.parseCommand('#查ios 日本旅行2048 游戏 日本 免费榜', true)
  assert.equal(parsed.query, '日本旅行2048')
  assert.equal(parsed.genre, 6014)
  assert.equal(parsed.country, 'jp')
  assert.equal(parsed.type, 'topfree')
  assert.equal(plugin.parseCommand('#查ios "日本 游戏" 日本', true).query, '日本 游戏')
})

test('rules accept the new command and existing iOS variants; count validates 200', async () => {
  const { plugin } = await harness()
  assert.ok(plugin.rule.some(rule => rule.fnc === 'appStoreApp' && rule.reg.test('#查iOS 鸣潮')))
  for (const msg of ['#ios畅销榜 top200', '#appstore排行榜 游戏 日本 TOP200', '#苹果商店免费榜 200']) {
    assert.equal(plugin.parseCommand(msg).limit, 200)
  }
  for (const count of [0, 201, 500, '999999999999999999999']) {
    assert.throws(() => plugin.parseCommand(`#ios畅销榜 top${count}`), /1～200/)
  }
  assert.equal(plugin.parseCommand('#ios畅销榜').limit, 100)
})

test('help aliases render the command menu without querying Apple and fall back to text', async () => {
  const { plugin, calls } = await harness()
  for (const msg of ['ios帮助', '#ios帮助', 'ios菜单', '#IOS help', 'appstore帮助', '#苹果商店菜单', '#查ios']) {
    const e = event(msg)
    const rule = plugin.rule.find(rule => rule.reg.test(msg))
    assert.ok(rule, msg)
    await plugin[rule.fnc](e)
    assert.deepEqual(e.replies, [e.image], msg)
    assert.equal(e.renders[0][1], 'app-help.html')
    const data = e.renders[0][2]
    assert.equal(data.title, 'iOS 查询帮助')
    assert.equal(data.resourcePath, resourcePath)
    assert.equal(data.countries.length, 11)
    assert.equal(data.genres.length, 20)
    assert.ok(data.sections.flatMap(section => section.items).some(item => item.command === 'ios鸣潮'))
    assert.match(data.tips.join('\n'), /200/)
  }
  const fallback = event('ios帮助')
  fallback.runtime.render = async () => false
  await plugin.appStoreHelp(fallback)
  assert.equal(fallback.replies.length, 1)
  assert.match(fallback.replies[0], /ios畅销榜 top200/)
  assert.match(fallback.replies[0], /支持地区：.*日本/)
  assert.match(fallback.replies[0], /未提供流水/)
  let queried
  plugin.resolveApp = async query => { queried = query; return [] }
  const quoted = event('ios"帮助"')
  await plugin[plugin.rule.find(rule => rule.reg.test(quoted.msg)).fnc](quoted)
  assert.equal(queried, '帮助')
  assert.equal(quoted.renders.length, 0)
  assert.equal(calls.length, 0)
})

test('AppID lookup bypasses search and exact names win over unrelated search results', async () => {
  const { plugin, calls } = await harness(url => {
    if (url.pathname === '/lookup') return { results: [software(url.searchParams.get('id'), '鸣潮')] }
    if (url.pathname === '/search') return { results: [software(1000001, '鸣潮攻略'), software(6450693428, '鸣潮')] }
    throw new Error(`Unexpected URL ${url}`)
  })
  for (const query of ['6450693428', 'id6450693428', 'AppID:6450693428']) {
    const apps = await plugin.resolveApp(query, 'cn')
    assert.equal(apps.length, 1)
    assert.equal(apps[0].id, '6450693428')
  }
  assert.ok(calls.every(call => call.url.pathname === '/lookup'))
  const apps = await plugin.resolveApp('鸣潮', 'cn')
  assert.equal(apps.length, 1)
  assert.equal(apps[0].id, '6450693428')
  assert.equal(calls.at(-1).url.searchParams.get('term'), '鸣潮')
})

test('ambiguous and absent search results never become an arbitrary ranked app', async () => {
  const { plugin, calls } = await harness(url => {
    assert.equal(url.pathname, '/search')
    return { results: url.searchParams.get('term') === '不存在' ? [] : [software(1000001, '鸣潮甲'), software(1000002, '鸣潮乙')] }
  })
  const ambiguous = event('#查ios 鸣潮')
  await plugin.appStoreApp(ambiguous)
  assert.match(ambiguous.replies.at(-1), /多个应用/)
  assert.match(ambiguous.replies.at(-1), /#ios 1000001/)
  assert.equal(ambiguous.renders.length, 0)
  const absent = event('#查ios 不存在')
  await plugin.appStoreApp(absent)
  assert.match(absent.replies.at(-1), /未找到/)
  assert.ok(calls.every(call => call.url.pathname === '/search'))
})

test('lookup ordering, missing metadata and a failed batch preserve all chart positions', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => String(1000001 + i))
  const { plugin } = await harness(url => {
    if (url.pathname.endsWith('/viewTop')) return native(ids)
    const requested = url.searchParams.get('id').split(',')
    if (requested[0] === ids[100]) return { status: 503, body: {} }
    return { results: requested.slice(1).reverse().map(id => software(id)) }
  })
  const result = await plugin.fetchRank(plugin.parseCommand('#ios畅销榜 top200'))
  assert.equal(result.list.length, 200)
  assert.equal(result.list[0].id, ids[0])
  assert.match(result.list[0].name, /详情暂不可用/)
  assert.equal(result.list[1].id, ids[1])
  assert.equal(result.list[1].rank, 2)
  assert.equal(result.list[183].id, ids[183])
  assert.equal(result.list[183].rank, 184)
  assert.equal(result.list[199].rank, 200)
  assert.match(result.note, /保留原排名/)
})

test('a single app at position 184 renders one dedicated image across all command aliases', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => String(1000001 + i))
  const { plugin, calls } = await harness(url => {
    if (url.pathname === '/lookup') return { results: [software(ids[183], '鸣潮')] }
    if (url.pathname === '/search') return { results: [software(ids[183], '鸣潮')] }
    if (url.pathname.endsWith('/viewTop')) return native(ids)
    throw new Error(`Unexpected URL ${url}`)
  })
  for (const msg of [`#查ios ${ids[183]}`, `#ios${ids[183]}`, `ios ${ids[183]}`, '#ios鸣潮', 'ios鸣潮', 'ios 鸣潮', '#iOS 鸣潮']) {
    const e = event(msg)
    const rule = plugin.rule.find(rule => rule.reg.test(msg))
    assert.ok(rule, msg)
    await plugin[rule.fnc](e)
    assert.deepEqual(e.replies, [e.image])
    assert.equal(e.renders.length, 1)
    const [name, template, data, options] = e.renders[0]
    assert.equal(name, pluginName)
    assert.equal(data.resourcePath, resourcePath)
    assert.equal(template, 'app-rank.html')
    assert.equal(options.retType, 'base64')
    assert.equal(data.pageGotoParams.waitUntil, 'networkidle0')
    assert.equal(data.pageGotoParams.timeout, 20000)
    assert.equal(data.app.id, ids[183])
    assert.equal(data.app.name, '鸣潮')
    assert.equal(data.app.price, '免费')
    assert.equal(data.countryName, '中国')
    assert.equal(data.list, undefined)
    assert.equal(data.charts.length, 2)
    for (const chart of data.charts) {
      assert.equal(chart.status, 'ranked')
      assert.equal(chart.rank, 184)
      assert.equal(chart.coverage, 200)
    }
    assert.equal(data.charts[0].label, '总畅销榜')
    assert.equal(data.charts[1].label, '游戏畅销榜')
  }
  assert.equal(calls.filter(call => call.url.pathname === '/lookup').length, 1)
  for (const call of calls.filter(call => call.url.pathname.endsWith('/viewTop'))) {
    assert.equal(call.url.searchParams.get('num'), '200')
    assert.equal(call.options.headers['X-Apple-Store-Front'], '143465,32')
  }
})

test('the short iOS alias preserves chart commands and numeric app names', async () => {
  const { plugin } = await harness()
  let query
  plugin.appStoreApp = async e => { query = plugin.parseCommand(e.msg, true).query }
  plugin.fetchRank = async parsed => ({ list: [{ rank: 1, name: '测试应用' }], source: '测试', note: '' })
  for (const msg of ['#ios', '#ios 100', '#ios游戏榜top200', '#ios排行榜 日本 游戏 TOP200']) {
    const e = event(msg)
    await plugin.appStoreRank(e)
    assert.equal(e.renders.length, 1, msg)
    assert.equal(query, undefined)
  }
  await plugin.appStoreRank(event('#ios2048'))
  assert.equal(query, '2048')
  await plugin.appStoreRank(event('#ios"游戏"'))
  assert.equal(query, '游戏')
})

test('native failure falls back to the actual RSS100 range without inventing rank >100', async () => {
  const ids = Array.from({ length: 100 }, (_, i) => String(1000001 + i))
  const { plugin } = await harness(url => {
    if (url.pathname === '/lookup') return { results: [software(9999999, '鸣潮')] }
    if (url.pathname.endsWith('/viewTop')) return { status: 503, body: {} }
    if (url.pathname.includes('/rss/')) return rss(ids)
    throw new Error(`Unexpected URL ${url}`)
  })
  const e = event('#查ios 9999999')
  await plugin.appStoreApp(e)
  assert.deepEqual(e.replies, [e.image])
  const data = e.renders[0][2]
  for (const chart of data.charts) {
    assert.equal(chart.rank, null)
    assert.equal(chart.status, 'unlisted')
    assert.equal(chart.coverage, 100)
    assert.match(chart.message, /未出现在该接口返回的前 100 名，无法确认更深名次/)
    assert.doesNotMatch(chart.message, /第 101 名|大于100|100名以外/)
  }
  assert.match(data.notes.join('\n'), /回退 RSS/)
})

test('unavailable, empty or failed image rendering falls back once to the actual ranking text', async () => {
  const ids = Array.from({ length: 100 }, (_, i) => String(1000001 + i))
  for (const failure of ['throw', 'empty', 'unavailable']) {
    const { plugin } = await harness(url => {
      if (url.pathname === '/lookup') return { results: [software(9999999, '鸣潮')] }
      if (url.pathname.endsWith('/viewTop')) return { status: 503, body: {} }
      if (url.pathname.includes('/rss/')) return rss(ids)
      throw new Error(`Unexpected URL ${url}`)
    })
    const e = event('#ios9999999')
    if (failure === 'unavailable') delete e.runtime
    else e.runtime.render = async () => {
      if (failure === 'throw') throw new Error('Renderer unavailable')
      return false
    }
    await plugin.appStoreRank(e)
    assert.equal(e.replies.length, 1, failure)
    const text = e.replies[0]
    assert.equal(typeof text, 'string')
    assert.match(text, /鸣潮/)
    assert.match(text, /未出现在该接口返回的前 100 名，无法确认更深名次/)
    assert.match(text, /回退 RSS/)
    assert.match(text, /流水：.*不提供/)
    assert.doesNotMatch(text, /第 101 名|大于100|100名以外/)
  }
})

test('a failed overall chart is displayed separately from a successful category rank', async () => {
  const ids = Array.from({ length: 200 }, (_, i) => String(1000001 + i))
  const { plugin } = await harness(url => {
    if (url.pathname === '/lookup') return { results: [software(ids[111], '鸣潮')] }
    if (url.pathname.endsWith('/viewTop') && url.searchParams.get('genreId') === '6014') return native(ids)
    return { status: 503, body: {} }
  })
  const e = event(`#ios${ids[111]}`)
  await plugin.appStoreRank(e)
  assert.deepEqual(e.replies, [e.image])
  const charts = e.renders[0][2].charts
  assert.equal(charts[0].status, 'error')
  assert.equal(charts[0].rank, null)
  assert.match(charts[0].message, /查询失败/)
  assert.equal(charts[1].status, 'ranked')
  assert.equal(charts[1].rank, 112)
  assert.equal(charts[1].coverage, 200)
})

test('requesting TOP200 warns when RSS actually returns only 100 and renders actual count', async () => {
  const { plugin } = await harness(url => {
    assert.ok(url.pathname.includes('/rss/topfreeapplications/limit=200/'))
    return rss(Array.from({ length: 100 }, (_, i) => i + 1))
  })
  const e = event('#ios免费榜 top200')
  await plugin.appStoreRank(e)
  assert.match(e.replies.join('\n'), /请求 TOP 200.*仅返回 100 条/)
  assert.equal(e.renders.length, 1)
  const data = e.renders[0][2]
  assert.equal(data.limit, 100)
  assert.equal(data.list.length, 100)
  assert.equal(data.list.at(-1).rank, 100)
})

test('render data identifies the category and never fabricates category ranks or movements', async () => {
  const { plugin } = await harness()
  const e = event('#ios游戏榜')
  const parsed = plugin.parseCommand(e.msg)
  await plugin.renderRank(e, [{ rank: 184, name: '鸣潮' }], { ...parsed, source: '测试数据源' })
  const data = e.renders[0][2]
  assert.match(data.title, /游戏畅销榜/)
  assert.equal(data.rankLabel, '分类榜')
  assert.equal(data.resourcePath, resourcePath)
  assert.equal(e.renders[0][0], pluginName)
  assert.equal(data.list[0].rank, 184)
  assert.equal(data.list[0].subRank, '—')
  assert.equal(data.list[0].changeText, '暂无')
  assert.equal(data.list[0].changeClass, 'change-flat')
})

test('malformed native chart IDs and incorrect chart type fall back rather than mislabel positions', async () => {
  for (const chart of [native(['1', '1']), native(['1', 'bad']), native(['1'], '30')]) {
    const { plugin, calls } = await harness(url => url.pathname.endsWith('/viewTop') ? chart : rss([2, 3]))
    const result = await plugin.fetchChart(plugin.parseCommand('#ios畅销榜 top200'))
    assert.equal(result.source, 'Apple iTunes RSS')
    assert.equal(result.ids.join(','), '2,3')
    assert.equal(calls.length, 2)
  }
})

test('simultaneous identical Apple requests share one fetch and cache the successful JSON', async () => {
  const { plugin, calls } = await harness(async () => ({ results: [software(1000001)] }))
  const result = await Promise.all([plugin.lookupApps(['1000001'], 'cn'), plugin.lookupApps(['1000001'], 'cn')])
  assert.equal(result[0][0].id, '1000001')
  assert.equal(result[1][0].id, '1000001')
  await plugin.lookupApps(['1000001'], 'cn')
  assert.equal(calls.length, 1)
})

test('single-entry RSS is normalized and HTTP errors give a useful reply', async () => {
  const singleton = rss(['1234567'])
  singleton.feed.entry = singleton.feed.entry[0]
  const { plugin } = await harness(url => url.pathname.includes('/rss/') ? singleton : { status: 503, body: {} })
  const result = await plugin.fetchRSS(plugin.parseCommand('#ios免费榜 top1'))
  assert.equal(result.list.length, 1)
  assert.equal(result.list[0].id, '1234567')
  assert.equal(result.list[0].price, '免费')
  const e = event('#查ios id1234567')
  await plugin.appStoreApp(e)
  assert.match(e.replies.at(-1), /查询失败：HTTP 503/)
})

test('付费榜使用正确榜型、教育分类和日本 storefront', async () => {
  const { plugin, calls } = await harness(() => native(['1000001', '1000002'], '30'))
  const parsed = plugin.parseCommand('#ios日本教育付费榜 top200')
  assert.equal(parsed.genre, 6017)
  const result = await plugin.fetchChart(parsed)
  assert.equal(result.ids.join(','), '1000001,1000002')
  assert.equal(calls[0].url.searchParams.get('popId'), '30')
  assert.equal(calls[0].url.searchParams.get('genreId'), '6017')
  assert.equal(calls[0].url.searchParams.get('num'), '200')
  assert.equal(calls[0].options.headers['X-Apple-Store-Front'], '143462,32')
  assert.ok(calls[0].options.signal instanceof AbortSignal)
})

test('缓存五分钟过期，storefront 隔离，失败请求不留缓存', async () => {
  const clock = { now: 1000 }
  let attempts = 0
  const { plugin, calls } = await harness(() => { attempts++; return { attempt: attempts } }, { clock })
  const url = 'https://itunes.apple.com/cache-test'
  assert.equal((await plugin.requestJSON(url)).attempt, 1)
  assert.equal((await plugin.requestJSON(url)).attempt, 1)
  clock.now += 5 * 60 * 1000
  assert.equal((await plugin.requestJSON(url)).attempt, 2)
  await plugin.requestJSON(url, { 'X-Apple-Store-Front': '143465,32' })
  await plugin.requestJSON(url, { 'X-Apple-Store-Front': '143462,32' })
  assert.equal(calls.length, 4)
  let failures = 0
  const retry = await harness(() => ++failures === 1 ? { status: 503, body: {} } : { ok: true })
  await assert.rejects(retry.plugin.requestJSON(url), /HTTP 503/)
  assert.equal((await retry.plugin.requestJSON(url)).ok, true)
  assert.equal(retry.calls.length, 2)
})

test('RSS、搜索及详情接口异常不被包装成有效空结果', async () => {
  const { plugin } = await harness(() => ({}))
  await assert.rejects(plugin.fetchRSS(plugin.parseCommand('ios免费榜')), /RSS 返回格式异常/)
  await assert.rejects(plugin.lookupApps(['1234567'], 'cn'), /详情接口返回格式异常/)
  await assert.rejects(plugin.resolveApp('鸣潮', 'cn'), /搜索接口返回格式异常/)
})
