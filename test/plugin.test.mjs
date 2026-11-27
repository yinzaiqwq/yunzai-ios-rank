import assert from 'node:assert/strict'
import { test, after } from 'node:test'
import { mkdtemp, mkdir, writeFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// 按真实安装层级导入插件，宿主只提供插件基类。
const root = await mkdtemp(join(tmpdir(), 'ios-rank-test-'))
const installed = join(root, 'plugins', 'ios-rank')
await mkdir(installed, { recursive: true })
await mkdir(join(root, 'lib', 'plugins'), { recursive: true })
await writeFile(join(root, 'package.json'), '{"type":"module"}')
await writeFile(join(root, 'lib', 'plugins', 'plugin.js'),
  'export default class Plugin { constructor(options) { Object.assign(this, options) } }')
await copyFile(new URL('../index.js', import.meta.url), join(installed, 'index.js'))
const { AppStoreRank } = await import(pathToFileURL(join(installed, 'index.js')))
after(() => rm(root, { recursive: true, force: true }))

test('默认榜单与地区、分类、数量参数', () => {
  const plugin = new AppStoreRank()
  assert.deepEqual(plugin.parseCommand('#ios'), {
    type: 'topgrossing', typeName: '畅销榜', genre: '', genreName: '',
    country: 'cn', countryName: '中国', limit: 100
  })
  for (const command of ['#ios美国游戏免费榜 TOP20', '#APPSTORE美国游戏免费榜 Top20']) {
    assert.ok(plugin.rule[0].reg.test(command))
    const data = plugin.parseCommand(command)
    assert.equal(data.type, 'topfree')
    assert.equal(data.country, 'us')
    assert.equal(data.genre, 6014)
    assert.equal(data.limit, 20)
  }
  assert.equal(plugin.parseCommand('#苹果商店日本付费榜 top1').limit, 1)
  assert.equal(plugin.parseCommand('#苹果商店日本付费榜 top1').type, 'toppaid')
  assert.throws(() => plugin.parseCommand('#ios top101'), /1～100/)
  assert.throws(() => plugin.parseCommand('#ios top0'), /1～100/)
})

const entry = {
  'im:name': { label: '测试应用' }, 'im:artist': { label: '测试开发商' },
  'im:price': { label: 'Get' }, 'im:image': [{ label: 'small' }, {}, { label: 'large' }],
  category: { attributes: { label: '游戏' } }
}

test('RSS 请求地区分类正确，支持数组与单个 entry', async t => {
  const plugin = new AppStoreRank()
  let requested
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requested = url
    assert.ok(options.signal instanceof AbortSignal)
    return { ok: true, json: async () => ({ feed: { entry: [entry, entry] } }) }
  })
  const result = await plugin.fetchRank(plugin.parseCommand('#ios美国游戏免费榜 top2'))
  assert.equal(requested, 'https://itunes.apple.com/us/rss/topfreeapplications/limit=2/genre=6014/json')
  assert.deepEqual(result.map(app => app.rank), [1, 2])
  assert.equal(result[0].icon, 'large')
  assert.equal(result[0].price, '免费')
  globalThis.fetch.mock.mockImplementation(async () => ({ ok: true, json: async () => ({ feed: { entry } }) }))
  assert.equal((await plugin.fetchRank(plugin.parseCommand('#ios top1'))).length, 1)
})

test('空榜、HTTP 和 JSON 错误正常处理', async t => {
  const plugin = new AppStoreRank()
  const params = plugin.parseCommand('#ios')
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ feed: {} }) }))
  assert.deepEqual(await plugin.fetchRank(params), [])
  globalThis.fetch.mock.mockImplementation(async () => ({ ok: false, status: 503 }))
  await assert.rejects(plugin.fetchRank(params), /HTTP 503/)
  globalThis.fetch.mock.mockImplementation(async () => ({ ok: true, json: async () => { throw new Error('bad JSON') } }))
  await assert.rejects(plugin.fetchRank(params), /bad JSON/)
})

test('渲染指向安装目录，分类标题正确且不伪造涨跌', async () => {
  const plugin = new AppStoreRank()
  let rendered
  await plugin.renderRank({ runtime: { render: async (...args) => { rendered = args } } },
    [{ rank: 1, name: '测试应用' }], plugin.parseCommand('#ios美国游戏免费榜 top1'))
  assert.equal(rendered[0], 'ios-rank')
  assert.equal(rendered[1], 'rank.html')
  assert.equal(rendered[2].title, '美国 iPhone/iOS 游戏免费榜')
  assert.equal(rendered[2].list[0].subRank, '—')
  assert.equal(rendered[2].list[0].changeText, '暂无数据')
  await assert.rejects(plugin.renderRank({}, [], plugin.parseCommand('#ios')), /图片渲染器/)
})

test('完整消息流程仅调用一次渲染；空榜反馈文字', async t => {
  const plugin = new AppStoreRank()
  const replies = []
  let renders = 0
  const event = { msg: '#ios top1', reply: async msg => replies.push(msg), runtime: { render: async () => { renders++ } } }
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ feed: { entry } }) }))
  assert.equal(await plugin.appStoreRank(event), true)
  assert.equal(renders, 1)
  assert.match(replies[0], /正在获取/)
  globalThis.fetch.mock.mockImplementation(async () => ({ ok: true, json: async () => ({ feed: {} }) }))
  await plugin.appStoreRank(event)
  assert.equal(renders, 1)
  assert.match(replies.at(-1), /未获取到数据/)
})
