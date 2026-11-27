import test from 'node:test'
import assert from 'node:assert/strict'
import { makeTool } from '../src/host/tools/event_predict_result.js'
import { contradictedGovernance, reviewFactChecks, unsupportedDenial } from '../src/host/fact-review.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES } from '../src/shared/contract.js'
import { perspectiveSourceProblems } from '../src/shared/perspective-reasoning.js'

const request_id = 'ep-r3-web-independent-issuer'
const event = '一家陌生公司的负责人返回公司，如果需求走弱，经营将如何？'
const ctx = {agent:{id:'session-event-predict-' + request_id}}
const article = {
  id:'S1', title:'Strike reported at supplier', publishedAt:'2024-07-13', url:'https://www.reuters.com/business/plant/',
  publisher:'Reuters', origin:'Reuters', excerpt:'Reporters on site observed workers leaving the factory.',
}
const second = {...article,id:'S2',url:'https://apnews.com/plant',publisher:'Associated Press',origin:'Associated Press',
  excerpt:'The operator denied that workers had left the factory.'}
const appointment = {person:'测试经理',ticker:'TEST',action:'reinstatement',effectiveDate:'2024-07-12',publishedAt:'2024-07-13',
  detail:'董事会恢复测试经理的首席执行官职务。',quote:'the board reinstated its chief executive officer',
  url:'https://example.com/board/appointment'}
function evidence(documents=[article,second],governanceDisclosures=[]) {
  return {candidates:[],researchCutoff:null,governanceDisclosures,
    publicResearch:{status:documents.length?'read':'no-match',searchedAt:'2024-07-14T10:00:00.000Z',query:'supplier strike',documents,notes:[]}}
}
function fact(source=article,status='supported') {
  return {claim:source.excerpt,status,citations:[{sourceId:source.id,quote:source.excerpt}]}
}
const check=(cards,...docs)=>reviewFactChecks(cards,evidence(...docs))
const draft=()=>({
  event,request_id,summary:{overall:'公开材料记录现场观察，各方对实际情况仍有分歧，利润影响无法判断。',confidence:'low',horizonDays:90},
  perspectives:PERSPECTIVE_IDS.map(id=>({id,title:PERSPECTIVE_TITLES[id],narrative:PERSPECTIVE_TITLES[id]+'仍缺直接经营资料。',confidence:'low',affectedTickers:[],mechanisms:[],
    reasoning:{supportMode:'insufficient',basis:PERSPECTIVE_TITLES[id]+'缺公司直接证据。',countercase:PERSPECTIVE_TITLES[id]+'待核同期可比订单交付和额外成本。'}})),
  bullish:[],bearish:[],openQuestions:['下期订单验收是否偏离原有安排？'],lowConfidence:[],
  falsifiers:['若原有客户按期验收且无额外成本，修订交付受损判断。'],dataGaps:['还缺可归属该厂的成本信息。'],disclaimers:['隔离测试。'],factChecks:[fact()],
})
const revision={netDirection:'undetermined',recoveryBasis:'unknown',upside:'替代线路可使企业按期完成交货。',
  downside:'延期客户可能取消订货并要求退款。',netTest:'比较事前原定订单量与实际外部验收量，再比较同口径额外成本。',
  recoveryTest:'逐周核对运输时效和在途库存，恢复时点有待验证。',carryover:'终点运力恢复仍会留下已经发生的退款和滞期费用。',
  samePremiseFalsifier:'若企业以其他渠道足量交付且没有额外费用，则撤回交付受损的判断。'}

test('只有当轮来源可逐字支撑事实，客观目击、知情人士与确定经营结果分开',()=>{
  assert.equal(check([fact()]),null)
  assert.match(check([{...fact(),claim:'Reporters saw workers staying inside the factory.'}]),/完整公开摘录/)
  assert.match(check([{...fact(),citations:[{sourceId:'S8',quote:article.excerpt}]}]),/本轮/)
  assert.match(check([{...fact(),citations:[{sourceId:'S1',quote:'Workers were fired.'}]}]),/逐字/)
  const anonymous={...article,excerpt:'People familiar with the matter said the board was considering a merger.'}
  assert.match(check([fact(anonymous)], [anonymous]),/reported/)
  assert.equal(check([{...fact(anonymous,'reported'),claim:'据Reuters报道：'+anonymous.excerpt}], [anonymous]),null)
  assert.match(check([{...fact(anonymous,'reported'),claim:'据错误署名报道：'+anonymous.excerpt}], [anonymous]),/完整公开摘录/)
  const plan={...article,excerpt:'The company said it will suspend production next month.'}
  assert.equal(check([fact(plan)], [plan]),null)
  assert.match(check([{...fact(plan), claim:'The company has suspended production.'}], [plan]),/完整公开摘录/)
  const question={...article,excerpt:'工厂已经全面停产？'}
  assert.match(check([{...fact(question),claim:'工厂已经全面停产。'}],[question]),/完整公开摘录/)
  const clipped={...article,excerpt:'The company said it will suspend production…'}
  assert.match(check([fact(clipped)], [clipped]),/reported/)
  assert.equal(check([fact(clipped,'reported')], [clipped]),null)
  const card={claim:appointment.detail,status:'supported',citations:[{sourceId:'G1',quote:appointment.quote}]}
  assert.equal(reviewFactChecks([card],evidence([],[appointment])),null)
  const uncertainCard={status:'unverified',claim:'该经理是否复任尚待核实。',citations:[]}
  assert.match(check([uncertainCard]),/至少核对一份/)
  assert.equal(check([{...uncertainCard,claim:'已读现场采访只记录离厂工人，是否撤换管理层仍待核实。',citations:fact().citations}]),null)
  assert.equal(check([uncertainCard],[]),null)
  assert.equal(check([{status:'hypothetical',claim:'假设公司年底更换负责人。',citations:[]}],[]),null)
  assert.match(reviewFactChecks([uncertainCard],evidence([],[appointment]),'测试经理重返CEO岗位，如果需求减弱会怎样？'),/已有 G1/)
  assert.equal(reviewFactChecks([uncertainCard],evidence([],[appointment]),'假设明年测试经理再次复任CEO'),null)
  for(const checks of [undefined,[],Array(1),[undefined],[{...fact(),arbitrary:true}],[{...fact(),citations:Array(1)}]]) {
    assert.ok(check(checks),'malformed card')
  }
})

test('两方具体说法与同源转载、重复反驳分别处理',()=>{
  const both=[...fact().citations,...fact(second).citations]
  const conflict={claim:'该厂工人是否已离开厂区？',status:'disputed',citations:both}
  assert.equal(check([conflict]),null)
  assert.match(check([conflict],[article,{...second,origin:'Reuters'}]),/不同原始出处/)
  assert.match(check([{...conflict,citations:[both[0],both[0]]}]),/不同/)
  const other={...article,excerpt:'The manufacturer rejected the allegation about workers.'}
  assert.match(check([{...conflict,citations:[...fact(other).citations,both[1]]}],[other,second]),/两种具体说法/)
  const bank={...second,excerpt:'The central bank denied that interest rates had risen.'}
  const unrelated={...conflict,citations:[both[0],...fact(bank).citations]}
  assert.match(check([unrelated],[article,bank]),/同一具体对象/)
  assert.match(check([{...conflict,claim:'央行是否提高利率？'}]),/同一具体对象/)
  const yes={...article,excerpt:'Silvercrest signed the Orion Energy contract.'}
  const no={...second,excerpt:'Silvercrest did not sign the Orion Energy contract.'}
  const whoSigned={...conflict,claim:'Did Silvercrest sign the Orion Energy contract?',citations:[...fact(yes).citations,...fact(no).citations]}
  assert.equal(check([whoSigned],[yes,no]),null)
  const differentIssuer={...no,excerpt:'Evergreen did not sign the Orion Energy contract.'}
  assert.match(check([{...whoSigned,citations:[...fact(yes).citations,...fact(differentIssuer).citations]}],[yes,differentIssuer]),/同一具体对象/)
  assert.equal(check([fact(yes)],[yes,differentIssuer]),null)
  const chineseYes={...article,excerpt:'甲厂工人已经离开厂区。'}
  const chineseNo={...second,excerpt:'乙厂正式否认工人已离开厂区。'}
  assert.match(check([{...conflict,claim:'甲厂工人是否离开厂区？',citations:[...fact(chineseYes).citations,...fact(chineseNo).citations]}],[chineseYes,chineseNo]),/同一具体对象/)
  assert.match(check([fact(yes)],[yes,no]),/同日原文/)
  assert.equal(check([fact(yes,'reported'),fact(no,'reported')],[yes,no]),null)
  assert.match(check([{...conflict,claim:'工人已经明显离开了厂区。'}]),/问句/)
})

test('混合题、反证、其他职务和原题陈述按所在分句处理',()=>{
  const r=draft();r.event='测试经理重返CEO岗位，如果新产品上市会怎样？'
  r.perspectives[1].narrative='测试经理此前一直担任首席执行官，其间没有离开过这个职位。'
  assert.match(contradictedGovernance(r,[appointment]),/已有 TEST/)
  r.perspectives[1].narrative='年报的业务内容不能断言他一直在任。'
  assert.equal(contradictedGovernance(r,[appointment]),null)
  r.summary.overall='假设未来另一位经理一直在任，仍需核对新的经营决策。'
  assert.equal(contradictedGovernance(r,[appointment]),null)
  r.summary.overall='AMD的CEO此前一直在任，其间没有离开过这个职位。'
  assert.equal(contradictedGovernance(r,[appointment]),null)
  r.summary.overall='测试经理自复任以来一直在任。'
  assert.equal(contradictedGovernance(r,[appointment]),null)
  r.summary.overall='此前一直在任。'
  assert.match(contradictedGovernance(r,[appointment]),/已有 TEST/)
  r.event='如果测试经理明年再次返任CEO，经营会怎样？'
  assert.equal(contradictedGovernance(r,[appointment]),null)
  r.summary.overall='此次事件并未发生。'
  assert.match(unsupportedDenial(r,evidence([])),/检索失败/)
  r.summary.overall='没有证据证明此次事件并未发生。'
  assert.equal(unsupportedDenial(r,evidence([])),null)
  const plan={...article,excerpt:'Tesla will suspend production next month.'}
  r.summary.overall='该厂已经停产，生产数据尚待核实。'
  assert.match(unsupportedDenial(r,evidence([plan])),/只记载计划/)
})

test('无关材料、不同发言方及待查原文不能支持无据辟谣',()=>{
  const r=draft()
  r.event='该厂工人是否已经离开厂区？'
  r.summary.overall='公司已正式辟谣。'
  assert.match(unsupportedDenial(r,evidence([article])),/否认事件的原文/)
  const unrelated={...second,excerpt:'The company denied that its legal advisers had resigned.'}
  r.factChecks=[fact(unrelated,'reported')]
  assert.match(unsupportedDenial(r,evidence([article,unrelated])),/否认事件的原文/)
  const union={...second,excerpt:'The union denied that workers had left the factory.'}
  r.factChecks=[fact(union,'reported')]
  assert.match(unsupportedDenial(r,evidence([union])),/否认事件的原文/)
  r.factChecks=[fact(second,'reported')]
  assert.equal(unsupportedDenial(r,evidence([article,second])),null)
  r.summary.overall='此次事件并未发生。'
  assert.match(unsupportedDenial(r,evidence([article,second])),/否认事件的原文/)
  r.summary.overall='如果公司已正式辟谣，需复核发言人与声明原文。'
  assert.equal(unsupportedDenial(r,evidence([article])),null)
  r.summary.overall='仍需核实公司是否正式否认。'
  assert.equal(unsupportedDenial(r,evidence([article])),null)
})

test('跨请求、绕开扫描、伪造宿主材料均退回；同票小改与最终回放绑定冻结材料',async()=>{
  const snapshot=evidence()
  let current=structuredClone(snapshot)
  const tool=makeTool({snapshots:{lookup:()=>current},scan:()=>{throw Error('unexpected rescan')}})
  const base=draft()
  await assert.rejects(tool.execute({result:{...base,publicResearch:snapshot.publicResearch}},ctx),/清单来自本轮扫描/)
  await assert.rejects(tool.execute({result:base},{agent:{id:'someone else'}}),/绑定/)
  await assert.rejects(tool.execute({result:{...base,request_id:'ordinary'}},ctx),/绑定/)
  current=undefined
  await assert.rejects(tool.execute({result:base},ctx),/缺少同一请求/)
  current=structuredClone(snapshot)
  const first=await tool.execute({result:base},ctx)
  assert.equal(first.stage,'review')
  current=evidence([])
  const submit=checks=>({result:{event,request_id,logicReview:{...revision,ticket:first.reviewTicket,changes:{factChecks:checks}}}})
  await assert.rejects(tool.execute(submit([{...fact(),claim:'Unseen fabricated earnings.'}]),ctx),/完整公开摘录/)
  const card={...fact(),status:'reported'}
  const args=submit([card])
  const final=await tool.execute(args,ctx)
  assert.equal(final.stage,'final')
  assert.deepEqual(final.report.publicResearch,snapshot.publicResearch)
  assert.deepEqual(final.report.factChecks,[card])
  assert.deepEqual(await tool.execute(args,ctx),final)
  assert.deepEqual(tool.output.presentationMeta(args,final).factChecks,[card])
})

test('报道原文可支撑事件视角，不能将发行人或公司方向从原文自动带入',()=>{
  const gp={id:'politics',title:'事件观察',confidence:'high',affectedTickers:[],reasoning:{supportMode:'documented',sourceRef:article.url,quote:article.excerpt}}
  assert.deepEqual(perspectiveSourceProblems([gp],[],[],[],[article]),[])
  assert.match(perspectiveSourceProblems([{...gp,affectedTickers:['TEST']}],[],[],[],[article])[0],/经营影响另查/)
  assert.match(perspectiveSourceProblems([gp],[],[],[{ticker:'TEST',confidence:'medium',perspectives:['politics']}],[article])[0],/独立的经营传导/)
})
