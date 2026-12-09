import test from 'node:test'
import assert from 'node:assert/strict'
import { findPriceClaims, hasConcreteFigure, splitPriceClaims } from '../src/shared/price-claims.js'

test('识别模型写的股价与估值倍数目标', () => {
  for (const text of ['短期股价看高20%~35%', '两年空间30%~50%', '估值从10倍向13至15倍修复', '目标价45元', '市值上行空间约40%']) {
    assert.equal(findPriceClaims(text).length, 1, text)
  }
})

test('不误伤商品价格、经营数据和单一估值描述', () => {
  for (const text of ['铜价上涨10%', '上半年矿山产铜53.4万吨', '加工费下降至每吨-20美元', '当前市盈率25倍', '订单同比增长30%']) {
    assert.equal(findPriceClaims(text).length, 0, text)
  }
})

test('按原顺序切分，拼回后与原文一致', () => {
  const text = '矿端受益，股价看高20%~35%，但需核对产量。'
  const parts = splitPriceClaims(text)
  assert.equal(parts.map(p => p.text).join(''), text)
  assert.deepEqual(parts.filter(p => p.flagged).map(p => p.text), ['股价看高20%~35%'])
})

test('识别理由中的具体经营数字', () => {
  assert.equal(hasConcreteFigure('上半年矿山产铜53.4万吨'), true)
  assert.equal(hasConcreteFigure('90天内观察加工费'), false)
})
