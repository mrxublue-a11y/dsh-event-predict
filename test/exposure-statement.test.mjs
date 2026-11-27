import assert from 'node:assert/strict'
import test from 'node:test'
import { affirmsExposureText } from '../src/shared/exposure-statement.js'
import { logicReviewProblems } from '../src/shared/logic-review.js'
import { exposureExcerptProblem } from '../src/host/historical-evidence.js'

const route = '甲港中转线路'
const review = {
  netDirection:'conditional', recoveryBasis:'unknown',
  upside:'换线路交付可能减少运输损失。', downside:'少数客户取消采购可能增加企业库存。',
  netTest:'与原计划同期对照实际交付量及结算成本。', recoveryTest:'观察连续发货记录和客户验收。',
  carryover:'已发生运费不因运输恢复而消失。', samePremiseFalsifier:'若所有客户均按原计划验收且运费持平，撤回经营亏损判断。',
}
function example(event, quote, detail) {
  const row = { ticker:'TST', name:'运输公司', evidence:detail ? [{scope:'exposure',detail}] : [] }
  return { request_id:'ep-r3-negative-source', event, bullish:[], bearish:[row],
    logicReview: { ...review, ...(quote ? {exposureQuote:quote} : {netDirection:'supported',exposureAnchor:route}) } }
}

test('题设的否定、疑问、部分否定都不能建立公司具体敞口', () => {
  for (const event of [
    '假设运输公司从未使用甲港中转线路。',
    '假设运输公司未来三个月不再经由甲港中转线路销售商品。',
    '假设运输公司没有甲港中转线路的销售敞口。',
    '运输公司未全部停止甲港中转线路的运营。',
    '公司没有证据证明，运输公司经由甲港中转线路销售商品。',
    '运输公司未在甲地设立基地。',
  ]) {
    const quote = event.split('，').at(-1).replace(/^假设|。$/gu,'')
    assert.match(logicReviewProblems(example(event,quote)).join(' '), /缺少把本事件|敞口/, event)
  }
  const event = '运输公司未经营乙港业务。假设运输公司未来三个月的商品均经由甲港中转线路出货。'
  assert.deepEqual(logicReviewProblems(example(event,'运输公司未来三个月的商品均经由甲港中转线路出货')),[])
})

test('原文出现锚点但明确否定，与肯定使用该资产有不同含义', () => {
  const event = '假设甲港中转线路关闭；请判断运输公司经营变化。'
  for (const detail of ['运输公司从未使用甲港中转线路。','公司不再通过甲港中转线路发运。','公司未全部停止甲港中转线路的使用。']) {
    assert.match(logicReviewProblems(example(event,null,detail)).join(' '), /敞口/, detail)
  }
  const detail = '公司并未使用乙港线路，但去年全部货物都经由甲港中转线路运输。'
  assert.deepEqual(logicReviewProblems(example(event,null,detail)),[])
  assert.equal(affirmsExposureText('公司未来三个月继续经由甲港中转线路运输。',route),true)
  assert.equal(affirmsExposureText('公司未在甲地设立基地。','甲地'),false)
})

test('Host 核对完整原引文；截掉否定词或用短版定位冒充肯定都会拒绝', () => {
  const evidence = { scope:'exposure', detail:'使用甲港中转线路运输商品' }
  assert.match(exposureExcerptProblem(evidence,{source:{
    locator:'公司从未使用甲港中转线路运输商品。',locatorPrefix:'使用甲港中转线路运输商品',
  }},route), /未肯定/)
  assert.match(exposureExcerptProblem(evidence,{source:{locator:'公司使用甲港中转线路运输商品的记录不存在。'}},route), /未肯定/)
  assert.equal(exposureExcerptProblem(evidence,{source:{locator:'公司没有经营乙港业务。公司使用甲港中转线路运输商品。'}},route),null)
  const full = '本公司从未使用甲港中转线路运输商品，另一家公司使用甲港中转线路运输商品。'
  assert.match(exposureExcerptProblem({scope:'exposure', detail:'使用甲港中转线路运输商品，另一家公司'},{source:{locator:full}},route), /未肯定/)
  assert.match(exposureExcerptProblem(evidence,{source:{locator:full}},route), /未肯定/)
  const different = '另一家公司从未使用甲港中转线路运输商品，本公司实际使用甲港中转线路运输商品。'
  assert.equal(exposureExcerptProblem({scope:'exposure',detail:'本公司实际使用甲港中转线路运输商品'},{source:{locator:different}},route),null)
  // One-phase R2 retains its original contiguous-quote validation.
  assert.equal(exposureExcerptProblem(evidence,{source:{locator:full}},route,false),null)
})

test('已归属的基地因灾关闭是直接冲击；历史退出及现有无基地不能算作敞口', () => {
  const event = '假设甲农业公司位于甲地的全部养殖基地因洪灾关闭。'
  const result = example(event, '甲农业公司位于甲地的全部养殖基地因洪灾关闭')
  result.bearish[0].name = '甲农业公司'
  assert.deepEqual(logicReviewProblems(result),[])
  result.event = '甲农业公司早已退出甲地，当地没有基地。假设甲地遭遇洪灾。'
  result.logicReview.exposureQuote = '甲农业公司早已退出甲地'
  assert.match(logicReviewProblems(result).join(' '), /敞口/)
  delete result.logicReview.exposureQuote
  Object.assign(result.logicReview,{netDirection:'supported',exposureAnchor:'甲地'})
  result.bearish[0].evidence = [{scope:'exposure',detail:'上年度公司全部养殖基地位于甲地。'}]
  assert.match(logicReviewProblems(result).join(' '), /敞口/)
})

test('一句列出两项港口敞口时按所选锚点区分，否定乙港不会删除甲港依据', () => {
  for (const detail of ['公司经营甲港中转线路，但不经营乙港中转线路。','公司经营甲港中转线路但不经营乙港中转线路。']) {
    assert.equal(affirmsExposureText(detail,'甲港中转线路'),true)
    assert.equal(affirmsExposureText(detail,'乙港中转线路'),false)
    const entry = {scope:'exposure',detail}
    assert.equal(exposureExcerptProblem(entry,{source:{locator:detail}},'甲港中转线路'),null)
    assert.match(exposureExcerptProblem(entry,{source:{locator:detail}},'乙港中转线路'), /未肯定/)
  }
})
