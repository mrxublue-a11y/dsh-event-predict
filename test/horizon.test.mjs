import test from 'node:test'
import assert from 'node:assert/strict'
import { explicitResearchHorizonDays } from '../src/shared/horizon.js'

test('研究期限取用户要判断的影响期', () => {
  assert.equal(explicitResearchHorizonDays('假设生猪调运中断一周，请判断牧原股份未来三个月的经营影响。'), 90)
  assert.equal(explicitResearchHorizonDays('如果未来90天供应受阻，请评估牧原股份未来两个月的业绩风险。'), 60)
  assert.equal(explicitResearchHorizonDays('资料截至日：2024-07-01\n过去三个月运费上涨，请判断未来五周对公司利润的影响。'), 35)
  assert.equal(explicitResearchHorizonDays('请判断未来 60 天牧原股份的经营影响。'), 60)
  assert.equal(explicitResearchHorizonDays('请判断未来三个月的经营影响，包括运输中断一周和两周停工的风险。'), 90)
})

test('明确的天、周与月折算成既有结果允许的 30..183 天', () => {
  for (const [input, expected] of [
    ['未来三十天的经营影响', 30], ['未来一百零五天的影响', 105], ['未来一百八十三日的经营影响', 183],
    ['未来 8 周内的经营表现', 56], ['未来六个星期对销售的影响', 42], ['未来六个月内有何风险？', 180],
    ['研究期限：三个月', 90], ['预测窗口设为 5 周。', 35], ['未来六十天', 60],
    ['请研究未来2个月的营收，并判断未来60天的利润。', 60],
  ]) assert.equal(explicitResearchHorizonDays(input), expected, input)
  for (const input of ['分析未来29天的影响', '分析未来一周的影响', '预测窗口：184天', '研究期限：0天', '预测窗口：一年']) {
    assert.equal(explicitResearchHorizonDays(input), null, input)
  }
})

test('区间、多窗口和约数不能强制成单个期限', () => {
  for (const input of [
    '请预测未来三到六个月的经营影响', '研究窗口为30至90天', '请比较未来3个月和6个月的业绩',
    '请预测未来三个月、未来六个月的影响', '评估未来60天的营收，并判断未来90天的利润',
    '未来90天左右的风险如何？', '请判断未来三四个月的经营影响', '请判断未来1.5个月的经营影响',
    '分别判断未来两周的营收和未来三个月的利润。', '研究期限：3个月或90天',
    '评估未来三个月的业绩，以及六个月的表现', '研究窗口：三个月到半年',
  ]) assert.equal(explicitResearchHorizonDays(input), null, input)
})

test('过去的描述、情景持续期和无研究窗口的问句保持缺省', () => {
  for (const input of [
    '去年调运中断一周，请分析牧原股份的业绩影响。', '过去三个月的业绩如何？',
    '假设未来三个月供应中断，判断企业经营影响。', '假设未来供应中断三个月，哪些公司受影响？',
    '未来九十天经营将受限，请判断对哪家企业影响最大。', '研报称未来三个月盈利会增长。',
    '请分析未来90天供应中断对牧原股份的影响。', '请判断事件冲击是否会持续三个月。',
    '判断下季度影响', '', undefined,
  ]) assert.equal(explicitResearchHorizonDays(input), null, input)
})
