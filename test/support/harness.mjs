import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

const source = await readFile(new URL('../../index.js', import.meta.url), 'utf8')
const installedURL = pathToFileURL(join(tmpdir(), 'Yunzai 测试环境', 'plugins', 'ios-rank 测试', 'index.js'))
export const pluginName = basename(dirname(fileURLToPath(installedURL)))
export const resourcePath = new URL('./resources/', installedURL).href

// 最小插件基类与 HTTP 边界：不导入真实宿主 loader，不访问外网。
// 使用真实平台的 file URL 初始化 import.meta，覆盖中文/空格与 Windows 路径。
export async function harness(fetchJSON = () => { throw new Error('Unexpected network request') }, options = {}) {
  const calls = []
  const sourceURL = options.installedURL || installedURL
  const clock = options.clock
  const context = vm.createContext({
    AbortController, URL, URLSearchParams, setTimeout, clearTimeout,
    Date: clock ? class extends Date { static now() { return clock.now } } : Date,
    console: { warn() {}, error() {}, log() {} },
    fetch: async (input, requestOptions) => {
      const url = new URL(input)
      calls.push({ url, options: requestOptions })
      const response = await fetchJSON(url, requestOptions)
      return { ok: response?.status ? response.status < 400 : true, status: response?.status || 200,
        json: async () => response?.body ?? response }
    }
  })
  const modules = new Map()
  function synthetic(key, exports) {
    if (!modules.has(key)) modules.set(key, new vm.SyntheticModule(Object.keys(exports), function () {
      for (const [name, value] of Object.entries(exports)) this.setExport(name, value)
    }, { context }))
    return modules.get(key)
  }
  const module = new vm.SourceTextModule(source, {
    context, identifier: sourceURL.href, initializeImportMeta(meta) { meta.url = sourceURL.href }
  })
  await module.link(specifier => {
    if (specifier === '../../lib/plugins/plugin.js') return synthetic('plugin', {
      default: class { constructor(settings) { Object.assign(this, settings) } }
    })
    if (specifier === 'node:path') return synthetic(specifier, { basename, dirname })
    if (specifier === 'node:url') return synthetic(specifier, { fileURLToPath })
    assert.fail('Unexpected plugin import: ' + specifier)
  })
  await module.evaluate()
  return { plugin: new module.namespace.AppStoreRank(), calls, installedURL: sourceURL }
}
