import { readdir } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

// 显式传入文件名，避免 Windows / Node 18 不展开 shell 通配符。
const files = (await readdir(new URL('./', import.meta.url)))
  .filter(name => name.endsWith('.test.mjs'))
  .sort()
  .map(name => fileURLToPath(new URL(name, import.meta.url)))
if (!files.length) throw new Error('没有找到 .test.mjs 测试文件')
const result = spawnSync(process.execPath, ['--experimental-vm-modules', '--test', ...files], { stdio: 'inherit' })
if (result.error) throw result.error
process.exitCode = result.status ?? 1
