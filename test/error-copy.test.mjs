import test from 'node:test'
import assert from 'node:assert/strict'
import { explainError } from '../src/client/panel/error-copy.js'

test('主裁决失败给出白话说明，原文进入技术详情，可只重跑主裁决', () => {
  const message = '主裁决未能提交完整研报。主裁决草稿/终稿未通过：视角格式错误：politics（confidence 须为 high/medium/low）'
  const out = explainError({ kind: 'EP_TOOL', message, hasPartial: true, canRerun: true })
  assert.match(out.title, /总结报告没有生成/)
  assert.match(out.hint, /只重跑主裁决/)
  assert.equal(out.detail, message)
  assert.equal(out.rerun, true)
  assert.doesNotMatch(out.title + out.hint, /politics|confidence/)
})

test('无法续跑时不提示重跑按钮', () => {
  const out = explainError({ kind: 'EP_TOOL', message: '主裁决未能提交完整研报。', canRerun: false })
  assert.equal(out.rerun, false)
  assert.match(out.hint, /重新开始预测/)
})

test('提到更新插件的错误附上重启说明；取消和输入错误不显示技术详情', () => {
  assert.match(explainError({ kind: 'EP_OUTPUT', message: '宿主未确认本轮深度推演协议。若刚更新插件，请完整退出、重新打开应用后重试。' }).hint, /完整退出/)
  assert.equal(explainError({ kind: 'EP_CANCEL', message: '已停止等待本次预测。' }).detail, '')
  assert.equal(explainError({ kind: 'EP_INPUT', message: '提交文本超过 4000 字，请缩短事件原文。' }).title, '提交文本超过 4000 字，请缩短事件原文。')
})
