import test from 'node:test'
import assert from 'node:assert/strict'
import { makeTool } from '../src/host/tools/event_predict_result.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES } from '../src/shared/contract.js'
import { SlError } from '../src/host/errors.js'

const exec = (callId, id = 'own-session') => ({ agent: { id }, callId })
function draft(id) {
  return { request_id: 'ep-r3-' + id, event: '资料截至日：2024-07-01\n假设短时间交通受阻，研判企业影响。',
    summary: { overall:'需核查实际运费和退款。', horizonDays:90, confidence:'low' },
    perspectives: PERSPECTIVE_IDS.map(id => ({id, title:PERSPECTIVE_TITLES[id], narrative: PERSPECTIVE_TITLES[id] + '缺少对应的经营记录。',
      confidence:'low', mechanisms:[], affectedTickers:[], reasoning:{ supportMode:'insufficient',
        basis:PERSPECTIVE_TITLES[id] + '尚无受影响地域的同期对照。', countercase:PERSPECTIVE_TITLES[id] + '要核对实际成本和货量。' }})),
    bullish:[], bearish:[], lowConfidence:[], falsifiers:['如果所有交货及额外运费均与原计划一致，应撤回损失判断。'],
    openQuestions:['哪些订单受阻？'], dataGaps:['无逐地区实际订单。'], disclaimers:['为情景测试。'] }
}
const review = { netDirection:'undetermined', recoveryBasis:'unknown',
  upside:'利用现有运力或许能补交订单。',downside:'客户可以在运输作业受阻期间取消合同。',
  netTest:'对照受影响与未受影响客户同期实际交付量、退款及额外运输成本。',recoveryTest:'以到货与在途库存记录核对恢复节点。',
  carryover:'已经发生的退款和滞期费用仍会留下累计影响。',samePremiseFalsifier:'原设定内若全部按时交货且费用不变，应撤回经营损失判断。' }
const normalScan = () => ({ candidates:[], researchCutoff:'2024-07-01' })
async function start(id, services = {scan:normalScan}) {
  const tool = makeTool(services), report = draft(id)
  const first = await tool.execute({result:report},exec('draft'))
  const args = changes => ({result:{request_id:report.request_id,event:report.event,logicReview:{...review,ticket:first.reviewTicket,...(changes && {changes})}}})
  const badA = () => args({summary:{...report.summary,horizonDays:1}})
  const badB = () => args({uneditable:true})
  return { tool, report, first, args, badA, badB }
}
test('同一项连续第三次退回时正常返回未解决终止回执；重复执行不再产生报告', async () => {
  const {tool,report,first,args,badA} = await start('repeat')
  for (const [call, observation] of [['attempt1','需核对改道路线。'],['attempt2','另需核实积压运量。']]) {
    const candidate = badA()
    candidate.result.logicReview.upside += observation
    await assert.rejects(tool.execute(candidate,exec(call)),/校验失败/)
  }
  const terminal = await tool.execute(badA(),exec('attempt3'))
  assert.equal(terminal.stage,'unresolved')
  assert.equal(terminal.ok,false)
  assert.equal(terminal.kind,'event-predict/unresolved@1')
  assert.equal(terminal.request_id,report.request_id)
  assert.equal(terminal.researchCutoff,'2024-07-01')
  assert.equal(terminal.reviewTicket,first.reviewTicket)
  assert.match(terminal.reason,/连续3次/)
  assert.equal(terminal.report,undefined)
  assert.equal(tool.output.presentationMeta(args(),terminal).summary,undefined)
  assert.match(tool.output.render(args(),terminal)[0].text,/本轮复核已终止/)
  assert.deepEqual(await tool.execute(args(),exec('now-valid')),terminal)
  assert.deepEqual(await tool.execute({result:report},exec('repeat-draft')),terminal)
})
test('交替的不同内容错误在第六次终止，第五次之后仍可通过一次正确提交', async () => {
  for (const correct of [true,false]) {
    const {tool,args,badA,badB} = await start('total-' + correct)
    for (let n=0;n<5;n++) {
      await assert.rejects(tool.execute(n%2 ? badB() : badA(),exec('correction-'+n)),/changes|校验失败/)
    }
    const receipt = await tool.execute(correct ? args() : badB(),exec('sixth'))
    assert.equal(receipt.stage, correct ? 'final' : 'unresolved')
    if (!correct) assert.match(receipt.reason,/6次/)
  }
})

test('修掉或引入附带问题不能掩盖连续三次均未解决的同一项校验', async () => {
  const {tool,report,args} = await start('overlap')
  const summary = {...report.summary,horizonDays:1}
  await assert.rejects(tool.execute(args({summary, bullish:'不合规'}),exec('mix-1')),/校验失败/)
  await assert.rejects(tool.execute(args({summary}),exec('mix-2')),/校验失败/)
  const terminal = await tool.execute(args({summary,bearish:'不合规'}),exec('mix-3'))
  assert.equal(terminal.stage,'unresolved')
  assert.match(terminal.reason,/连续3次/)
})
test('系统故障、重复投递、其他会话、错误票据及草稿错误不会耗尽本票', async () => {
  let failScan = false
  const {tool,report,args,badA} = await start('excluded', {scan:() => {
    if (failScan) throw new SlError('EP_VALIDATION','扫描服务故障（故意注入）')
    return normalScan()
  }})
  failScan = true
  for (let n=0;n<4;n++) await assert.rejects(tool.execute(args(),exec('system-'+n)),/扫描服务故障/)
  failScan = false
  for (let n=0;n<4;n++) {
    await assert.rejects(tool.execute(badA(),exec('other-'+n,'other-session')),/票据/)
    const wrong = args()
    wrong.result.logicReview.ticket='not-issued-here'
    await assert.rejects(tool.execute(wrong,exec('invalid-ticket-'+n)),/票据/)
    await assert.rejects(tool.execute({result:{...report,summary:{}}},exec('rejected-draft-'+n)),/校验失败/)
    await assert.rejects(tool.execute(badA(),exec('same-host-delivery')),/校验失败/)
  }
  assert.equal((await tool.execute(args(),exec('corrected'))).stage,'final')
})

test('不同调用连续两次原样提交同一无效修订即关闭；同一投递重放不计数', async () => {
  for (const makeBad of ['badA','badB']) {
    const f = await start('identical-' + makeBad)
    const form = f[makeBad]()
    for (let i = 0; i < 3; i++) {
      await assert.rejects(f.tool.execute(form,exec('original')),/校验失败|changes/)
    }
    const reordered = { result: Object.fromEntries(Object.entries(form.result).reverse()) }
    const receipt = await f.tool.execute(reordered,exec('next-call'))
    assert.equal(receipt.stage,'unresolved')
    assert.match(receipt.reason,/连续2次提交了完全相同/)
    assert.equal(receipt.report,undefined)
    assert.deepEqual(await f.tool.execute(f.args(),exec('after-close')),receipt)
  }
})
