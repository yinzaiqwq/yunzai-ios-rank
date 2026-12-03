import assert from 'node:assert/strict'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'

// 实际导入临时安装目录；只替换宿主基类与渲染器，不伪装真实 loader/浏览器验收。
test('插件可安装在含中文、空格和井号的目录，三类渲染使用动态目录和本地资源 URL', async t => {
  const root = await mkdtemp(join(tmpdir(), 'ios-rank-install-'))
  const verifiedRoot = resolve(root)
  assert.equal(dirname(verifiedRoot), resolve(tmpdir()))
  assert.ok(basename(verifiedRoot).startsWith('ios-rank-install-'))
  t.after(() => rm(verifiedRoot, { recursive: true, force: true }))
  const folderName = '榜单 插件-#1'
  const installed = join(root, 'plugins', folderName)
  await mkdir(installed, { recursive: true })
  await mkdir(join(root, 'lib', 'plugins'), { recursive: true })
  await writeFile(join(root, 'package.json'), '{"type":"module"}')
  await writeFile(join(root, 'lib', 'plugins', 'plugin.js'),
    'export default class Plugin { constructor(options) { Object.assign(this, options) } }')
  await writeFile(join(installed, 'index.js'), await readFile(new URL('../index.js', import.meta.url)))
  await cp(new URL('../resources/', import.meta.url), join(installed, 'resources'), { recursive: true })
  const installedURL = pathToFileURL(join(installed, 'index.js'))
  const { AppStoreRank } = await import(installedURL.href)
  const plugin = new AppStoreRank()
  assert.equal(plugin.priority, 299)
  const renders = [], replies = []
  const image = { type: 'image', file: 'fixture.png' }
  const event = {
    msg: 'ios帮助', reply: async msg => replies.push(msg),
    runtime: { render: async (...args) => { renders.push(args); return image } }
  }
  await plugin.appStoreHelp(event)
  await plugin.renderApp(event, { saveId: 'test' })
  await plugin.renderRank(event, [{ rank: 1, name: '测试应用' }], plugin.parseCommand('ios'))
  assert.deepEqual(renders.map(args => args[1]), ['app-help.html', 'app-rank.html', 'rank.html'])
  const expectedResources = new URL('./resources/', installedURL).href
  for (const [name, , data] of renders) {
    assert.equal(name, folderName)
    assert.equal(data.resourcePath, expectedResources)
    const artwork = await readFile(new URL('ios-rank/maomao.jpg', data.resourcePath))
    assert.equal(artwork.subarray(0, 2).toString('hex'), 'ffd8')
  }
  assert.deepEqual(replies, [image, image])
})

test('所有模板保留宿主资源路径并提供动态 file URL fallback，不引用 example', async () => {
  for (const name of ['rank.html', 'app-rank.html', 'app-help.html']) {
    const html = await readFile(new URL('../resources/' + name, import.meta.url), 'utf8')
    assert.match(html, /typeof _res_path/)
    assert.match(html, /typeof resourcePath/)
    assert.match(html, /<%= resBase %>ios-rank\/maomao\.jpg/)
    assert.doesNotMatch(html, /plugins\/example|\/root\/Yunzai/)
  }
})

test('发布包自带榜单图片，不依赖服务器额外资源目录', async () => {
  for (const name of ['banner.jpg', 'maomao.jpg']) {
    const image = await readFile(new URL('../resources/ios-rank/' + name, import.meta.url))
    assert.equal(image.subarray(0, 2).toString('hex'), 'ffd8')
    assert.ok(image.length > 1000)
  }
})
