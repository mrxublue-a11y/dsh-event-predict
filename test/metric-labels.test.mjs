import test from 'node:test'
import assert from 'node:assert/strict'
import { evidenceChip, evidenceIndexText, impactChip, METRIC_LEGEND } from '../src/shared/metric-labels.js'

test('两个指标的名称与刻度统一', () => {
  assert.equal(evidenceChip('high'), '证据高')
  assert.equal(evidenceChip(undefined), '证据未评定')
  assert.equal(evidenceIndexText(62), '证据支持度 62/100')
  assert.equal(evidenceIndexText(null), '证据支持度 待评定')
  assert.equal(impactChip('强'), '影响强')
  assert.match(METRIC_LEGEND, /不是涨跌幅/)
  assert.match(METRIC_LEGEND, /不是概率/)
})
