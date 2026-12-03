import assert from 'node:assert/strict'
import test from 'node:test'
import { harness, pluginName } from './support/harness.mjs'

// 明确是最小优先级/规则分发模型，不是 TRSS loader 集成测试。
// 宿主真实 alias、@、群聊配置与 gcLog 实现仍需服务器现场验收。
async function routingHarness(priority) {
  const { plugin, calls } = await harness()
  if (priority !== undefined) plugin.priority = priority
  const competing = {
    priority: 300,
    rule: [
      { reg: /^#?(?:ios|安卓|苹果|电脑|pc)帮助$/i, fnc: 'helpPort' },
      { reg: /^#?(?:记录|抽卡)帮助$/, fnc: 'help' }
    ],
    async helpPort(e) { e.handlers.push('gacha:helpPort'); e.replies.push('gacha platform help') },
    async help(e) { e.handlers.push('gacha:help'); e.replies.push('gacha help') }
  }
  async function dispatch(raw) {
    const e = {
      msg: raw.replace(/^音仔\s*/, ''), replies: [], renders: [], handlers: [],
      reply: async message => e.replies.push(message),
      runtime: { render: async (...args) => { e.renders.push(args); return { type: 'image', file: 'ios-help.png' } } }
    }
    for (const item of [plugin, competing].sort((a, b) => a.priority - b.priority)) {
      const rule = item.rule.find(rule => rule.reg.test(e.msg))
      if (!rule) continue
      if (item === plugin) e.handlers.push('ios:' + rule.fnc)
      await item[rule.fnc](e)
      break
    }
    return e
  }
  return { dispatch, calls }
}

test('最小分发模型：priority 299 使 iOS 帮助先于 priority 300 的竞争规则', async () => {
  const { dispatch, calls } = await routingHarness()
  for (const msg of ['ios帮助', '#ios帮助', '音仔ios帮助', '音仔#ios帮助', '#IOS帮助', 'ios菜单', '音仔ios help']) {
    const e = await dispatch(msg)
    assert.deepEqual(e.handlers, ['ios:appStoreHelp'], msg)
    assert.equal(e.renders.length, 1, msg)
    assert.equal(e.renders[0][0], pluginName)
    assert.equal(e.renders[0][1], 'app-help.html')
    assert.equal(e.replies.length, 1)
    assert.equal(e.replies[0].file, 'ios-help.png')
  }
  assert.equal(calls.length, 0)
})

test('最小分发模型：恢复旧 priority 5000 会被竞争规则截获', async () => {
  const { dispatch } = await routingHarness(5000)
  const e = await dispatch('音仔#ios帮助')
  assert.deepEqual(e.handlers, ['gacha:helpPort'])
  assert.equal(e.renders.length, 0)
})

test('最小分发模型：安卓、苹果、电脑和抽卡帮助不被 iOS 插件截获', async () => {
  const { dispatch } = await routingHarness()
  for (const msg of ['安卓帮助', '#安卓帮助', '苹果帮助', '#苹果帮助', '音仔电脑帮助', '音仔#电脑帮助', 'pc帮助', '#pc帮助']) {
    const e = await dispatch(msg)
    assert.deepEqual(e.handlers, ['gacha:helpPort'], msg)
    assert.equal(e.renders.length, 0)
  }
  for (const msg of ['记录帮助', '#记录帮助', '抽卡帮助', '音仔#抽卡帮助']) {
    assert.deepEqual((await dispatch(msg)).handlers, ['gacha:help'], msg)
  }
})
