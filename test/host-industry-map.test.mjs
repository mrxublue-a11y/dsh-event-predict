import assert from 'node:assert/strict'
import test from 'node:test'
import {apply} from '../index.js'
import {buildIndustryMap, createScanSnapshots} from '../src/host/industry-map.js'
import {readFile} from 'node:fs/promises'
import {readIndustryMap, industryMapBytes, industryMapLimits} from '../src/shared/industry-map.js'
import {PERSPECTIVE_IDS, PERSPECTIVE_TITLES} from '../src/shared/contract.js'
import {makeTool as makeResultTool} from '../src/host/tools/event_predict_result.js'
import {perspectiveSourceProblems} from '../src/shared/perspective-reasoning.js'
import {readResultMeta} from '../src/client/panel/meta.js'
import {copyablePrediction, createHistoryStore} from '../src/client/panel/history.js'
import {latestResearchDate} from '../src/shared/cutoff.js'
import {buildPredictionPrompt} from '../src/shared/contract.js'

const topic='假设半导体设备行业与AI算力同时受影响，评估中微公司、北方华创和英伟达。'
const own={agent:{id:'session-event-predict-map-control'}},peer={agent:{id:'unrelated'}}
function registry() {
  const tools=new Map();apply({tools:{register:t=>tools.set(t.name,t)}})
  return {s:tools.get('event_predict_scan'),r:tools.get('event_predict_result')}
}
async function capture(tool,args,ctx=own) {
  const value=await tool.execute(args,ctx)
  return {value,graph:tool.output.presentationMeta(args,value).industryMap}
}
const rows=graph=>graph.industries.flatMap(chain=>chain.nodes.flatMap(node=>node.companies.map(company=>({chain,node,company}))))
const update=(graph,fn)=>{const bad=structuredClone(graph);fn(bad);return bad}

test('注册扫描冻结真实多归属、独立链环节与来源，图不进入模型文字',async()=>{
  const {s}=registry(), args={request_id:'ep-r3-map-catalog', event:topic}
  const {value,graph}=await capture(s,args)
  assert.ok(graph && industryMapBytes(graph)<=industryMapLimits.bytes)
  assert.deepEqual(readIndustryMap(graph,{requestId:args.request_id,event:args.event}),graph)
  assert.equal(value.industryMap,undefined)
  assert.ok(!s.output.render(args,value)[0].text.includes('industryMap'))
  const all=rows(graph)
  const links=all.filter(r=>r.company.ticker==='688012.SH')
  assert.ok(links.length>=2)
  assert.equal(links.filter(x=>x.company.role==='candidate').length,1)
  assert.ok(links.some(x=>x.company.role==='also-mapped'))
  assert.ok(links.some(x=>x.company.source?.kind==='issuer-disclosure' && x.company.source?.url.startsWith('https:')))
  for(const row of all.filter(x=>x.company.role==='candidate')) {
    const raw=value.candidates.find(c=>c.ticker===row.company.ticker)
    assert.equal(raw.industry,row.chain.id);assert.equal(raw.nodeId,row.node.id);assert.equal(row.company.reason,raw.reason)
  }
  assert.ok(graph.totals.memberships>graph.totals.companies && graph.totals.memberships>all.length)
  const repeated=new Map()
  for(const chain of graph.industries) for(const node of chain.nodes) {
    const ids=repeated.get(node.id)||[];ids.push(chain.id);repeated.set(node.id,ids)
    assert.ok(node.companyCount>=node.companies.length)
  }
  assert.ok([...repeated.values()].some(v=>v.length>1))
  assert.ok(!Object.hasOwn(graph,'edges'))
  assert.deepEqual(s.output.presentationMeta(args,structuredClone(value)).industryMap,graph)
  assert.equal(s.output.presentationMeta({...args,event:'不同原文'},value).industryMap,undefined)
})

test('截止日归属及其来源逐条过滤，零公司正常，分类不声称是历史图',async()=>{
  const {s}=registry()
  const event=d=>'资料截至日：'+d+'\n假设宁德时代与外部客户签订了一份新增电池销售合同。'
  const before=await capture(s,{request_id:'ep-r3-before',event:event('2026-03-09')})
  const after=await capture(s,{request_id:'ep-r3-after',event:event('2026-03-10')})
  assert.ok(!rows(before.graph).some(r=>r.company.ticker==='300750.SZ'))
  assert.ok(rows(after.graph).some(r=>r.company.ticker==='300750.SZ' && r.company.source.publishedAt==='2026-03-10'))
  for(const {company} of rows(after.graph)) assert.ok(company.source.publishedAt<=after.graph.researchCutoff)
  const {graph}=await capture(s,{request_id:'ep-r3-old-empty',event:'资料截至日：2024-07-01\n暴雨冲击生猪调运'})
  assert.equal(graph.totals.companies,0);assert.ok(graph.totals.nodes>0);assert.equal(rows(graph).length,0)
  const bad=update(after.graph,x=>{rows(x)[0].company.source.publishedAt='2026-04-01'})
  assert.equal(readIndustryMap(bad),null)
})

function draft(args) {
  return {...args,summary:{overall:'现有资料只有行业覆盖与分类，尚不能判断这次冲击的经营方向。',horizonDays:90,confidence:'low'},
    perspectives:PERSPECTIVE_IDS.map(id=>({id,title:PERSPECTIVE_TITLES[id],narrative:PERSPECTIVE_TITLES[id]+'需要补查本次事件的直接记录。',
      confidence:'low',affectedTickers:[],mechanisms:[],reasoning:{supportMode:'insufficient',basis:PERSPECTIVE_TITLES[id]+'缺乏实际覆盖证据。',
        countercase:PERSPECTIVE_TITLES[id]+'待核对可比订单的实际验收和成本。'}})),
    bearish:[],bullish:[],lowConfidence:[],falsifiers:['若相关客户按原计划验收且成本未变，撤回本次交付受损判断。'],
    openQuestions:['受影响设备属于哪些客户订单？'],dataGaps:['当前缺少事件的具体名单、型号与客户。'],disclaimers:['隔离注册工具样本。'],
    verificationPlan:{question:'事件覆盖的型号、公司和客户有哪些？',source:'拟查正式规则、客户验收记录和成本台账。',timing:'在正式文件及验收记录披露时核对。',overturn:'客户按原计划验收且成本持平则撤回交付受损解释。'}}
}
const review={netDirection:'undetermined',recoveryBasis:'unknown',upside:'未受限的客户可能按原计划验收。',downside:'部分型号若适用限制可能延期交付。',netTest:'对照受影响客户与同期可比订单的实际验收数量、价格及成本。',recoveryTest:'逐笔核对交付和验收日期，未给恢复天数。',carryover:'已发生的仓储费用不会因重新发运而自动退回。',samePremiseFalsifier:'若同一批客户按原计划足量验收且费用不增，撤回交付受损判断。'}

test('新版逐公司理由与本次扫描绑定，通过复核后随原报告存档和复制', async () => {
  const {s, r} = registry()
  const args = {request_id:'ep-r3-local-company-frozen', event:topic}
  const ctx = {agent:{id:'session-event-predict-' + args.request_id}}
  const {graph} = await capture(s, args, ctx)
  assert.ok(rows(graph).some(row => row.company.ticker === '688012.SH'))
  const report = draft(args)
  report.factChecks = [{status:'hypothetical', claim:'假设半导体设备行业与人工智能算力需求同时受影响。', citations:[]}]
  await assert.rejects(r.execute({result:report},ctx), /companyImpacts/)
  for (const lens of report.perspectives) {
    lens.companyImpacts = []
    lens.companyGap = lens.title + '还缺把事件连接到具体公司订单或成本的资料。'
  }
  const lens = report.perspectives.find(p => p.id === 'industry')
  const impact = {
    ticker:'688012.SH', direction:'undetermined',
    why:'如果受影响的设备客户延期验收，中微公司的刻蚀设备收入可能延后确认。若其他客户提前交付并完成验收，可抵消一部分影响。',
    watch:'按客户比较同一设备的计划验收日期和实际验收日期，再核对应确认收入。',
  }
  delete lens.companyGap
  Object.assign(lens, {confidence:'medium', affectedTickers:[impact.ticker], companyImpacts:[impact],
    reasoning:{supportMode:'conditional',basis:'题设没有说明设备客户或受影响的产品。',
      mechanism:'客户资本预算影响设备采购与验收排期。',countercase:'核对受影响客户是否仍按原计划完成验收。'}})
  const wrongTicker = update(report, value => { value.perspectives[1].companyImpacts[0].ticker = 'NVDA' })
  await assert.rejects(r.execute({result:wrongTicker},ctx), /逐|每个代码/)
  const noCondition = update(report, value => { value.perspectives[1].companyImpacts[0].why = '刻蚀机收入必然减少。' })
  await assert.rejects(r.execute({result:noCondition},ctx), /具体条件/)
  const negative = update(report, value => { value.perspectives[3].companyGap = undefined })
  await assert.rejects(r.execute({result:negative},ctx), /companyGap/)
  const initial = await r.execute({result:report},ctx)
  const stripped = {result:{...args,logicReview:{...review,ticket:initial.reviewTicket,
    changes:{perspectives:{industry:{...lens,companyImpacts:[]}}}}}}
  await assert.rejects(r.execute(stripped,{...ctx,callId:'missing-why-final'}), /companyImpacts/)
  const finalArgs = {result:{...args, logicReview:{...review,ticket:initial.reviewTicket}}}
  const final = await r.execute(finalArgs,ctx)
  assert.equal(final.stage,'final')
  assert.deepEqual(final.report.bullish,[])
  const viewed = readResultMeta(r.output.presentationMeta(finalArgs,final),args.request_id)
  assert.deepEqual(viewed.perspectives[1].companyImpacts,[impact])
  assert.equal(viewed.perspectives[3].companyGap,report.perspectives[3].companyGap)
  const savedData = new Map()
  const history = createHistoryStore({getItem:key=>savedData.get(key),setItem:(key,value)=>savedData.set(key,value)})
  const saved = history.add({fullResult:viewed})
  const copied = copyablePrediction(history.get(saved.id).fullResult,[])
  assert.deepEqual(copied.perspectives[1].companyImpacts,[impact])
  assert.deepEqual(copied.industryMap,graph)
})

test('分期限报告支持短期承压、中长期受益，核验期限、出处和信心指数', async () => {
  const event = '假设中微公司的特定客户推迟本季度刻蚀设备验收，但随后仍有新订单。'
  const args = {request_id:'ep-r3-web-horizons-industry', event, public_query:'中微公司 刻蚀设备 订单'}
  const ctx = {agent:{id:'session-event-predict-' + args.request_id}}
  const documents = [
    {url:'https://www.yicai.com/news/testing-short.html', publishedAt:latestResearchDate(),
      excerpt:'中微公司在记者采访中确认，本季度刻蚀设备订单交付已延后。'},
    {url:'https://www.yicai.com/news/testing-long.html', publishedAt:latestResearchDate(),
      excerpt:'中微公司宣布，公司已签订覆盖未来12个月的刻蚀设备采购合同。'},
  ]
  const tools = new Map()
  apply({tools:{register:tool=>tools.set(tool.name,tool)},get:()=>({
    async search() { return {sources:documents} },
    async fetch({url}) {
      const doc = documents.find(item=>item.url===url)
      return {url,statusCode:200,body:{kind:'html',content:'<html><title>中微公司近况</title><meta property="article:published_time" content="' +
        doc.publishedAt + '"><article><p>' + doc.excerpt + '</p></article></html>'}}
    },
  })})
  const s=tools.get('event_predict_scan'), r=tools.get('event_predict_result')
  const {value} = await capture(s,args,ctx)
  assert.equal(value.publicResearch.documents.length,2)
  const result = draft({request_id:args.request_id,event})
  result.factChecks = [{status:'supported',claim:documents[0].excerpt,citations:[{sourceId:'S1',quote:documents[0].excerpt}]}]
  for (const lens of result.perspectives) {
    lens.companyImpacts=[]
    lens.companyGap=lens.title + '尚缺该客户的产线投资记录及订单执行细节。'
  }
  const company = {
    ticker:'688012.SH',
    shortTerm:{direction:'bear',confidenceIndex:81,why:'若受影响客户的验收同步推迟，原定向该客户确认的刻蚀设备收入可能顺延。其他客户提前验收可抵消一部分。',
      confidenceBasis:'公司确认本季度交付延后。主要风险是客户可能通过分批验收维持部分本期确认。',watch:'比较该型号短期待验批次及已确认收入，对照原排期。',
      citations:[{sourceRef:documents[0].url,quote:documents[0].excerpt}]},
    longTerm:{direction:'bull',confidenceIndex:79,why:'如果新增合同按原约定执行，新设备通过验收时可以增加后续确认收入。若产能被既有订单占满，新签金额会延迟兑现。',
      confidenceBasis:'已签采购覆盖未来十二个月。合同未给各季交付额，仍需查实际排产。',watch:'核对新增合同的跨季度排产及实际验收金额。',
      citations:[{sourceRef:documents[1].url,quote:documents[1].excerpt}]},
  }
  const lens = result.perspectives[1]
  delete lens.companyGap
  Object.assign(lens,{affectedTickers:[company.ticker],confidence:'medium',companyImpacts:[company],
    reasoning:{supportMode:'documented',basis:'两期订单性质和能够找到的证据不同。',mechanism:'设备验收时间影响当期确认收入。',
      sourceRef:documents[0].url,quote:documents[0].excerpt,countercase:'核对各季订单在受影响客户与其他客户之间的变化。'}})
  const shortOnly = update(result, report => { report.perspectives[1].companyImpacts[0].longTerm.citations = company.shortTerm.citations })
  await assert.rejects(r.execute({result:shortOnly},ctx), /中长期.*缺少本公司/)
  const clipped = update(result, report => { report.perspectives[1].companyImpacts[0].longTerm.citations[0].quote = '刻蚀设备采购合同' })
  await assert.rejects(r.execute({result:clipped},ctx), /中长期.*缺少本公司/)
  const stale = documents.map(doc=>({...doc, publishedAt:'2024-01-01'}))
  const staleProblems = perspectiveSourceProblems([lens],value.candidates,[],[],stale,latestResearchDate())
  assert.ok(staleProblems.some(problem=>problem.includes('中长期') && problem.includes('缺少本公司')))
  const legacy = update(result, report => { report.perspectives[1].companyImpacts[0] = {ticker:company.ticker,direction:'bull',why:'仅有一段单期理由。',watch:'核对订单记录。'} })
  await assert.rejects(r.execute({result:legacy},ctx), /shortTerm.*longTerm/)
  const initial=await r.execute({result},ctx)
  assert.ok(initial.questions.some(row=>row.id==='companyHorizons'))
  const finish={result:{request_id:args.request_id,event,logicReview:{...review,ticket:initial.reviewTicket}}}
  const final=await r.execute(finish,ctx)
  assert.equal(final.stage,'final')
  const output=readResultMeta(r.output.presentationMeta(finish,final),args.request_id)
  assert.deepEqual(output.perspectives[1].companyImpacts,[company])
})

test('五视角以原题为锚点区分五类实际冲突，空话、近义换标题和假引文会被退回', async () => {
  const {s,r} = registry()
  const args = {request_id:'ep-r3-local-horizons-critical-pork',
    event:'假设暴雨期间生猪跨省调运中断一周，省内屠宰场仍正常采购。没有受影响省份名单。请评估牧原股份。'}
  const ctx = {agent:{id:'session-event-predict-' + args.request_id}}
  const {value} = await capture(s,args,ctx)
  assert.ok(value.candidates.some(row=>row.ticker==='002714.SZ'))
  const report = draft(args)
  report.factChecks = [{claim:'假设生猪跨省调运中断一周，省内屠宰场仍正常采购。',status:'hypothetical',citations:[]}]
  const critiques = [
    ['生猪跨省调运中断一周','对牧原而言，关键的公共执行决定是保供车辆能否被重新分配到省内通行路线。',
      '地方保供是只维持原有省内采购，还是把新增通行配额给能够承接外销的屠宰运输？',
      '若应急调运名单只涉及原定省内计划，支持外销量风险仍由养殖端承担。',
      '若新增省内通行配额实际覆盖原外销车辆并完成转运，应下修被困运量。'],
    ['省内屠宰场仍正常采购','省内屠宰端真正缺的是超出既有排产的余量，采购照常只交代原安排。',
      '省内屠宰厂是保持原采购量，还是能在排产与冷库约束下增购外销猪源？',
      '若省内采购量贴近原排程且待售猪源增加，支持边际消化不足。',
      '若加工厂每日实际收猪、屠宰和销售同步增加，应下修养殖端积压判断。'],
    ['生猪跨省调运中断一周','往年猪价走强的经验只有拆出调运限制与季节需求后才有解释力。',
      '相同季节、相近压栏规模下，曾中断路线的产销价差会不会独立于全国行情拉开？',
      '若匹配路线的产地成交价相对销区降幅更大，支持此前断运经验适用于局部折价。',
      '若未封线路的价差同步扩大且幅度相近，应撤回把价差变化归因于本次断运的解释。'],
    ['省内屠宰场仍正常采购','月度出栏数字可能由统计跨期保持平稳，须追到同批猪实际结算。',
      '账面出栏稳定，是省内买方真实承接，还是原排期跨月后两批交易混在同一统计项？',
      '若运输单与结算单核对显示较多订单跨月，支持口径平滑解释。',
      '若同批订单结算日期和价格都与原计划接近，可排除这些订单的统计跨期解释。'],
    ['没有受影响省份名单','反方最有力的证据是牧原相关外部客户仍按原排期验收且改线没有额外费用。',
      '在跨省中断仍存在时，牧原受约束订单能否通过原有替代线路维持足量验收？',
      '若同一客户足量验收且公司实际单位运费持平，推翻该批订单因断运受损的判断。',
      '若客户拒收并且新增费用由本公司承担，应撤回替代路线足以保履约的判断。'],
  ]
  for (const [index,lens] of report.perspectives.entries()) {
    const [quote,narrative,question,ifConfirmed,ifRefuted]=critiques[index]
    Object.assign(lens,{narrative,critique:{quote,question,ifConfirmed,ifRefuted},companyImpacts:[],
      companyGap:'缺同一批订单、客户线路和区域屠宰排产记录。'})
  }
  const generic = update(report,p=>{p.perspectives[0].narrative='综合来看，相关公司还有各种不确定性，仍需关注后续动态。'})
  await assert.rejects(r.execute({result:generic},ctx),/有内容的判断/)
  const cloned = update(report,p=>{p.perspectives[3].critique.question = '请核对，'+p.perspectives[1].critique.question})
  await assert.rejects(r.execute({result:cloned},ctx),/重复同一个论点/)
  const fabricated = update(report,p=>{p.perspectives[4].critique.sourceRef = 'https://example.com/news/never-read'})
  await assert.rejects(r.execute({result:fabricated},ctx),/逐字引本轮原文/)
  const selfSame = update(report,p=>{p.perspectives[2].critique.ifRefuted = p.perspectives[2].critique.ifConfirmed})
  await assert.rejects(r.execute({result:selfSame},ctx),/不同结论/)
  assert.ok(buildPredictionPrompt(args.event,args.request_id).includes('挑战最容易被引用的类比'))
  const initial = await r.execute({result:report},ctx)
  assert.ok(initial.questions.some(q=>q.id==='criticalLenses'))
  const finalArgs = {result:{...args,logicReview:{...review,ticket:initial.reviewTicket}}}
  const final = await r.execute(finalArgs,ctx)
  assert.equal(final.stage,'final')
  const stored = readResultMeta(r.output.presentationMeta(finalArgs, final),args.request_id)
  assert.deepEqual(stored.perspectives.map(p=>p.critique),report.perspectives.map(p=>p.critique))
})

test('NVDA 复任报告中的公司分期格式问题不阻塞真实人事材料与五视角', async () => {
  const {s,r}=registry()
  const args={request_id:'ep-r3-local-horizons-critical-governance',
    event:'黄仁勋重返英伟达担任CEO。请分析对英伟达未来的经营影响。'}
  const ctx={agent:{id:'session-event-predict-'+args.request_id}}
  const {value,graph}=await capture(s,args,ctx)
  assert.deepEqual(value.candidates.map(item=>item.ticker),['NVDA'])
  const records=value.governanceDisclosures
  assert.equal(records.length,2)
  const report=draft(args)
  report.factChecks=records.map((record,i)=>({claim:record.detail,status:'supported',
    citations:[{sourceId:'G'+(i+1),quote:record.quote}]}))
  const argumentsByLens=[
    ['董事会连续作出人事决定，现有披露支持任职变化，经营授权的实际边界另查。',
      '授权决议覆盖高管身份，还是同时改了重大预算及签批权限？',
      '若职责清单只更新职务，支持将影响主要限于治理连续性。',
      '若授权清单改变大额采购权限，改按受影响合同范围判断经营传导。'],
    ['先查客户承诺的审批和验收，股东看到的人事披露只覆盖人员任职。',
      '客户侧履约变化来自重要合同重新审批，还是由交付团队按原计划推进？',
      '若同一客户收到新签批要求且验收推迟，支持授权变化存在履约传导。',
      '若换帅前后相同批次按原计划验收，撤回交付普遍受阻的判断。'],
    ['历史对照应匹配临时管理人权限和任期长度，避免用长期接班案例推断短期过渡。',
      '以前短期过渡案例是否包含同样的临时签批权限与独立业务执行安排？',
      '若可比案例在权限相同条件下很少出现合同改期，支持观察履约连续性。',
      '若历史样本权限覆盖采购而本次只有职务变化记录，应排除原先类比。'],
    ['公告密集发布可能让外界高估变动次数对日常经营的影响，先查审批日志。',
      '公司是否把常规授权披露集中发布，还是内部审批的责任人实际改组？',
      '若责任人名单与审批日志显示日常安排延续，支持披露集中解释。',
      '若核心客户合同审批日志连续改签，削弱仅是披露集中这个解释。'],
    ['交付团队可以在管理层变动期间继续执行已排产订单，受影响客户才是检验对象。',
      '同一客户的验收延迟会出现在提前排产批次，还是仅出现在更换方案的后续批次？',
      '若提前排产批次的按期完成比例与原计划一致，支持日常交付持续执行。',
      '若同类批次出现持续退验且客户明确提到审批延误，应下修交付延续预期。'],
  ]
  for (const [i,p] of report.perspectives.entries()) {
    const [narrative,question,ifConfirmed,ifRefuted]=argumentsByLens[i]
    Object.assign(p,{narrative,critique:{quote:'黄仁勋重返英伟达担任CEO',question,ifConfirmed,ifRefuted}})
    // Match the failure class reported by the user. Mentioning the company in
    // a governance lens does not manufacture a two-period operating forecast.
    if (i===0) Object.assign(p,{title:'董事会有决定权，但反复即时生效仍没有授权清单',
      affectedTickers:['NVDA'],companyImpacts:[],confidence:'high',
      reasoning:{supportMode:'documented',basis:'已经取得董事会恢复职务的公开人事披露。',
        sourceRef:records[1].url,quote:records[1].quote,mechanism:'董事会决定当事人的职务及生效时点。',
        countercase:'公司若另发正式更正，核对所更正的职务、日期与任职对象。'}})
    if (i===1) Object.assign(p,{confidence:'medium',
      reasoning:{supportMode:'conditional',basis:'缺少复任前后同一客户的交付和验收台账。',
        mechanism:'审批安排若有变化，可能改变等待验收的批次。',
        countercase:'受影响客户若按原排期验收，则交付连续性较好。'},
      companyImpacts:{nvda:{shortTerm:{direction:'bear',why:'若大额客户合同需要重新审批并延迟验收，英伟达对该客户的收入确认可能后移。',
        confidenceIndex:88,confidenceBasis:'本轮未查到客户实际改期或验收的记录。'}}}})
    if (i<3) {
      delete p.critique
      p.reasoning = {...p.reasoning,basis:question,countercase:ifRefuted}
    }
  }
  const resultArgs={result:report}
  const initiated=await r.execute(resultArgs,ctx)
  assert.equal(initiated.stage,'review')
  const finalArgs={result:{...args,logicReview:{...review,ticket:initiated.reviewTicket}}}
  const final=await r.execute(finalArgs,ctx)
  const shown=readResultMeta(r.output.presentationMeta(finalArgs,final),args.request_id)
  const [politics,industry]=shown.perspectives
  assert.equal(politics.title,'政治视角')
  assert.equal(politics.critique.sourceRef,records[1].url)
  assert.equal(politics.critique.ifConfirmed,null)
  assert.equal(politics.critique.ifRefuted,argumentsByLens[0][3])
  assert.equal(industry.critique.ifRefuted,argumentsByLens[1][3])
  assert.match(politics.companyGap,/NVDA 尚缺/)
  assert.deepEqual(politics.companyImpacts,[])
  assert.deepEqual(industry.affectedTickers,['NVDA'])
  assert.equal(industry.companyImpacts[0].shortTerm.confidenceIndex,null)
  assert.equal(industry.companyImpacts[0].longTerm,null)
  assert.equal(industry.companyGap,'NVDA 缺可用的中长期解释。')
  assert.deepEqual(shown.factChecks,report.factChecks)
  assert.deepEqual(shown.industryMap,graph)
  assert.deepEqual(shown.bullish,[])
  assert.deepEqual(shown.bearish,[])
})

test('扫描、草稿和签收到存档按相同会话、原文、请求号绑定，重放不需要快照缓存',async()=>{
  const {s,r}=registry(),args={request_id:'ep-r3-freeze-map',event:topic}
  const {graph}=await capture(s,args)
  async function finish(a,ctx) {
    const d=draft(a)
    const initial=await r.execute({result:d},ctx)
    const finalArgs={result:{...a,logicReview:{...review,ticket:initial.reviewTicket}}}
    const official=await r.execute(finalArgs,ctx)
    return {official,finalArgs,meta:r.output.presentationMeta(finalArgs,official)}
  }
  const wrong=await finish(args,peer)
  assert.equal(wrong.meta.industryMap,undefined)
  const changed=await finish({...args,request_id:'ep-r3-new-id'},own)
  assert.equal(changed.meta.industryMap,undefined)
  const changedText=await finish({...args,event:topic+'关注资金。'},own)
  assert.equal(changedText.meta.industryMap,undefined)
  // A new request is used because the previous different draft owns the prior ticket.
  const correct={...args,request_id:'ep-r3-freeze-final'}
  const {graph:anchored}=await capture(s,correct)
  const auth=await finish(correct,own)
  assert.equal(auth.official.ok,true);assert.deepEqual(auth.meta.industryMap,anchored)
  assert.ok(!r.output.render(auth.finalArgs,auth.official)[0].text.includes('industryMap'))
  assert.deepEqual(registry().r.output.presentationMeta(auth.finalArgs,JSON.parse(JSON.stringify(auth.official))).industryMap,anchored)
  await assert.rejects(r.execute({result:{...draft({...args,request_id:'ep-r3-spoof'}),industryMap:graph}},own),/图谱由本次扫描生成/)
  assert.equal(readIndustryMap(anchored,{requestId:args.request_id}),null)
  assert.equal(readIndustryMap(anchored,{requestId:correct.request_id,event:'另一个事件'}),null)
  assert.equal(readIndustryMap(anchored,{researchCutoff:'2026-01-01'}),null)
  assert.equal(readIndustryMap(null),null)
  assert.equal(readIndustryMap(update(anchored,x=>x.industries[0].nodes.push(x.industries[0].nodes[0]))),null)
})
test('牧原图的饲料到养殖及养殖到屠宰来自原始模板边，关系、方向、来源逐字保留',async()=>{
  const {s}=registry()
  const args={request_id:'ep-r3-map-edges',event:'牧原股份生猪养殖对屠宰环节的影响'}
  const {graph}=await capture(s,args)
  const raw=JSON.parse(await readFile(new URL('../data/chains/pork.json',import.meta.url),'utf8'))
  const chain=graph.industries.find(x=>x.id==='pork')
  assert.equal(chain.edgeCount,raw.edges.length)
  assert.ok(chain.edges.some(e=>e.from==='feed' && e.to==='farming' && e.relation==='supplies'))
  assert.ok(chain.edges.some(e=>e.from==='farming' && e.to==='slaughter' && e.relation==='supplies'))
  assert.ok(chain.edges.some(e=>e.from==='slaughter' && e.to==='cold' && e.relation==='serves'))
  for(const edge of chain.edges){
    const original=raw.edges.find(e=>e.from===edge.from && e.to===edge.to && e.relation===edge.relation)
    assert.deepEqual([edge.status,edge.basis,edge.tier,edge.source,edge.url,edge.needsCalibration],
      [original.status,original.basis,original.tier,original.source,original.source_url,original.needs_calibration])
  }
  assert.equal(readIndustryMap(update(graph,g=>{g.industries.find(i=>i.id==='pork').edges[0].to='虚构节点'})),null)
  const historical=await capture(s,{request_id:'ep-r3-edges-history',event:'资料截至日：2026-08-21\n'+args.event})
  assert.equal(historical.graph.totals.edges,0)
  assert.ok(historical.graph.industries.every(c=>c.edgeCount===0 && !c.edges.length))
})
test('历史关系只有明确且合格的来源公开日期可入图，从网址或标题年份不能反推',()=>{
  const industry={id:'manufacturing',name:'制造业',matchType:'direct',matchedKeywords:['制造业'],reasons:[]}
  const nodes=['a','b','c'].map(id=>({id,name:'环节'+id,segment:'testing'}))
  const edge={from:'a',to:'b',relation:'supplies',status:'template',basis:'industry-consensus',tier:'B',
    source:'报告署名但无公开日期（2020）',source_url:'https://example.org/2020-01-01/doc.pdf',needs_calibration:true}
  const dated={...edge,to:'c',publishedAt:'2025-02-28',source:'已标公开日期的来源'}
  const cutoff='2025-02-28'
  const view={nodes,companies:[],edges:[edge,dated,{...dated,to:'b',publishedAt:'2025-03-01'},
    {...edge,publishedAt:'2025-02-29'}, {...dated,to:'missing-node'}, {...dated,published_at:'2025-03-01'}]}
  const args={event:'资料截至日：'+cutoff+'\n制造业',request_id:'ep-r3-map-dates'}
  const graph=buildIndustryMap(args,{researchCutoff:cutoff,industries:[industry],candidates:[],missing:[],
    totals:{industries:1,nodes:3,companies:0}},new Map([[industry.id,view]]))
  assert.equal(graph.totals.edges,1);assert.equal(graph.industries[0].edgeCount,1)
  assert.deepEqual(graph.industries[0].edges.map(e=>[e.from,e.to,e.publishedAt]),[['a','c',cutoff]])
  assert.equal(readIndustryMap(update(graph,g=>{g.industries[0].edges[0].publishedAt='2025-03-01'})),null)
})

test('并行重扫的回执各自可呈现，缓存有界且不会重绑到其他会话',()=>{
  let now=0
  const store=createScanSnapshots({now:()=>now,capacity:2,ttlMs:5}),args={event:'题设',request_id:'ep-r3-x'}
  const map={requestId:args.request_id,event:args.event}
  const first=store.capture(args,own,{candidates:[]},{...map,v:1})
  const second=store.capture(args,own,{candidates:[]},{...map,v:2})
  assert.equal(store.forPresentation(args,first).v,1);assert.equal(store.forPresentation(args,second).v,2)
  assert.equal(store.lookup(args,own).industryMap.v,2);assert.equal(store.lookup(args,peer),undefined)
  store.capture(args,peer,{candidates:[]},{...map,v:3})
  assert.equal(store.forPresentation(args,first),null)
  now=5;assert.equal(store.lookup(args,peer),undefined);assert.equal(store.forPresentation(args,second),null)
})

const appointment = {ticker:'TEST',person:'测试经理',action:'reinstatement',effectiveDate:'2025-03-01',publishedAt:'2025-03-02',
  detail:'董事会恢复其首席执行官职务。',url:'https://example.com/appointments/123',quote:'The board reinstated the chief executive officer.'}

test('人事资料随本次扫描冻结，可精确短引，复核重试和历史重放均保留同一份宿主记录',async()=>{
  const args={request_id:'ep-r3-governance-receipt',event:'测试经理重返公司担任CEO'}
  const snapshots=createScanSnapshots()
  const candidate={ticker:'TEST',name:'测试公司',market:'US'}
  const scan = {candidates:[candidate],governanceDisclosures:[structuredClone(appointment)]}
  const map = {requestId:args.request_id,event:args.event}
  snapshots.capture(args,own,scan,map)
  const tool=makeResultTool({snapshots,scan:async()=>scan})
  const report=draft(args)
  const lens=report.perspectives[0]
  Object.assign(lens,{narrative:'当事人已按董事会决定复任，仍需资料判断经营影响。',confidence:'high',affectedTickers:['TEST'],
    reasoning:{supportMode:'documented',basis:'本项判断只覆盖董事会人事决定。',mechanism:'董事会恢复其首席执行官职务。',countercase:'如果董事会更正原公告，需要重新核对任职记录。',
      sourceRef:appointment.url,quote:'reinstated the chief executive officer'}})
  for (const field of ['governanceDisclosures','industryMap']) {
    await assert.rejects(tool.execute({result:{...report,[field]:[]}},own), /扫描/)
  }
  await assert.rejects(tool.execute({result:report},peer), /sourceRef/)
  await assert.rejects(tool.execute({result:{...report,dataGaps:['本次材料未提供“返任”的正式公告与生效日期。']}},own),/已有 TEST 的人事披露/)
  for (const overall of ['即使返任属实，净方向仍然未知。','即便复任属实，也缺少成本证据。']) {
    await assert.rejects(tool.execute({result:{...report,summary:{...report.summary,overall}}},own),/已有 TEST 的人事披露/)
  }
  report.summary.overall='即使返任事实已经确认，利润影响仍不明，材料未给新授权范围。'
  report.dataGaps=['本次披露未提供返任后的投资预算。其他时期的复任是否属实仍待核验。']
  const initial=await tool.execute({result:report},own)
  scan.governanceDisclosures[0].detail='重扫后的不同文本'
  snapshots.capture(args,own,scan,map)
  const revised={result:{...args,logicReview:{...review,ticket:initial.reviewTicket}}}
  const final=await tool.execute(revised,own)
  assert.deepEqual(final.report.governanceDisclosures,[appointment])
  assert.deepEqual(tool.output.presentationMeta(revised,JSON.parse(JSON.stringify(final))).governanceDisclosures,[appointment])
  assert.deepEqual(final.report.bullish,[]); assert.equal(final.report.summary.confidence,'low')
  assert.equal(final.report.perspectives[0].confidence,'high')

  // The same registration cannot settle a subsequent counterfactual event.
  const later={request_id:'ep-r3-governance-counterfactual',event:'假设测试经理明年再次返任CEO'}
  snapshots.capture(later,own,scan,{requestId:later.request_id,event:later.event})
  const scenario={...draft(later),dataGaps:['本次材料未提供“返任”的正式公告与生效日期。']}
  assert.equal((await tool.execute({result:scenario},own)).stage,'review')
})

test('人事短引按来源和发行人核实，不能充当经营方向的资料视角',()=>{
  const filing = {ticker:'TEST', source:{kind:'issuer-disclosure',url:'https://example.com/business/filing',locator:'公司已签订固定单价的长期销售合同。'}}
  const gov = {id:'politics',title:'治理',confidence:'high',affectedTickers:['TEST'],
    reasoning:{supportMode:'documented',sourceRef:appointment.url,quote:'reinstated the chief executive officer'}}
  const business = {id:'industry',title:'经营',confidence:'medium',affectedTickers:['TEST'],
    reasoning:{supportMode:'documented',sourceRef:filing.source.url,quote:'固定单价的长期销售合同'}}
  const check=(lenses,rows=[])=>perspectiveSourceProblems(lenses,[filing],[appointment],rows)
  assert.deepEqual(check([gov]),[])
  assert.match(check([{...gov,affectedTickers:['PEER']}])[0],/其他发行人/)
  assert.match(check([{...gov,reasoning:{...gov.reasoning,quote:'approved a pay rise'}}])[0],/连续引自/)
  const row={ticker:'TEST',perspectives:['politics'],confidence:'medium'}
  for(const confidence of ['low','medium','high']) assert.match(check([gov],[{...row,confidence}])[0],/独立的经营传导/)
  row.perspectives.push('industry')
  assert.deepEqual(check([gov,business],[row]),[])
  assert.match(check([gov,{...business,confidence:'low'}],[row])[0],/独立的经营传导/)
})

test('长文五视角演绎、多只产业链代表股分期研判与先例引用可通过全量校验与复核', async () => {
  const {s,r}=registry()
  const args={request_id:'ep-r3-local-horizons-critical-deep',
    event:'假设美国收紧先进制程AI芯片H200对华出口许可审查。请从产业链角度判断潜在影响与跟踪要点。'}
  const ctx={agent:{id:'session-event-predict-'+args.request_id}}
  const {value}=await capture(s,args,ctx)
  const picks=value.candidates.filter(c=>c.source?.kind==='issuer-disclosure' && (c.source.locator || c.source.locatorPrefix)).slice(0,4)
  assert.ok(picks.length>=4)
  const longNarrative=(head,body)=>head + '\n' + body.repeat(12)
  const report={
    ...args,
    summary:{overall:'出口许可收紧对国内AI算力供应链构成典型的“短期供给摩擦 vs 中长期国产替代加速”双线博弈，最终公司净影响取决于客户资本开支节奏与替代方案验证交付进度。',
      horizonDays:90,confidence:'low',confidenceRationale:'本轮事件原文属于情景推演且未给出受影响客户与具体订单明细，故整体置信度定为低；若后续监管清单及公司出货公告落地，可上调判断级别。'},
    factChecks:[{claim:'假设美国收紧先进制程AI芯片H200对华出口许可审查。',status:'hypothetical',citations:[]}],
    perspectives:[
      {
        id:'politics',title:'政治视角',confidence:'medium',
        narrative:longNarrative('监管决定权掌握在出口许可审查部门手中，而实际承受延迟与合规成本的是跨国芯片供应商与国内算力需求方。',
          '政策执行尺度不仅取决于条文本身，还受豁免窗口、算力阈值调整与双边谈判节奏影响，口头表态并不等同于全面禁运落地。'),
        mechanisms:['审查门槛收紧→部分高算力型号审批周期拉长','合规审查成本上升→采购方被迫重构供应链预案','豁免与微调博弈→实际落地口径存在阶段性松紧分化'],
        reasoning:{supportMode:'conditional',
          basis:'题设指明出口许可审查收紧，但未给出具体豁免清单、过渡期安排和最终执法比例。'.repeat(5),
          mechanism:'如果许可审批从逐案快速放行转向严格审查，海外算力芯片交付不确定性将上升，迫使下游云厂商与政企客户提高备份方案比重。',
          countercase:'若审批细则保留较宽的降频版或企业级客户豁免通道，实质限制强度将显著低于市场担忧。'},
        critique:{quote:'假设美国收紧先进制程AI芯片H200对华出口许可审查',
          question:'本次许可审查究竟属于程序性延迟，还是实质性封堵高端算力进口？',
          ifConfirmed:'若商务部公开指引大幅提高拒绝推定比例且不设过渡豁免，支持实质性供给收紧判断。',
          ifRefuted:'若公开批文显示主要云厂商仍获阶段性许可且交付未明显停滞，应下调封堵强度预期。'},
        companyImpacts:picks.slice(0,2).map((c,idx)=>({
          ticker:c.ticker,
          shortTerm:{direction:idx===0?'bull':'bear',confidenceIndex:52,
            why:`如果监管审批趋严促使客户加速评估替代方案，${c.name}在短期内有望获得更多送样与技术认证机会，但同时需防范客户项目整体暂停带来的节奏扰动。` + '具体收入兑现仍取决于验证与签单条件。'.repeat(6),
            confidenceBasis:'结合公司披露的业务定位给出条件判断，尚缺具体受影响客户订单证据。',
            watch:'核对公司互动易及季报中关于算力芯片适配验证进度与订单表述。',
            citations:[{sourceRef:c.source.url,quote:(c.source.locator || c.source.locatorPrefix).slice(0,120)}]},
          longTerm:{direction:'bull',confidenceIndex:32,
            why:`在中长期维度，如果本土算力生态完成软件栈兼容与规模化部署，${c.name}的份额天花板有望打开；但若后续出口政策阶段性放宽，价格与性能竞争压力将重新显现。`,
            confidenceBasis:'基于行业替代逻辑的条件推演，缺少中长期合同依据。',
            watch:'跟踪下游互联网与智算中心招标中本土方案中标占比变化。',citations:[]}
        })),
      },
      {
        id:'industry',title:'产业链视角',confidence:'medium',
        narrative:longNarrative('产业链真正的传导瓶颈在于先进封装产能、软件生态迁移成本以及服务器整机交付节奏，而非单纯的芯片理论算力替代。',
          '短期看海外芯片供给预期收紧可能造成整机厂与云厂商项目验收推迟，中长期则通过资本开支结构转移重新分配上游晶圆制造与配套环节毛利。'),
        mechanisms:['算力卡进口受阻→服务器整机厂商出货结构切换','下游云厂商重构集群方案→国产AI芯片验证加快','配套晶圆与先进封装产能成为中长期放量瓶颈'],
        reasoning:{supportMode:'conditional',
          basis:'扫描图谱覆盖了芯片设计、晶圆制造、服务器整机与配套互连多个环节的代表公司。'.repeat(5),
          mechanism:'上游算力供给受阻会先冲击依赖海外GPU配额的集成环节，随后在下游需求刚性支撑下将采购预算转向本土算力与配套晶圆制造环节。',
          countercase:'若下游互联网大厂因缺少高端GPU而整体下调AI资本开支而非等额转投国产，全链条需求将同步承压。'},
        critique:{quote:'请从产业链角度判断潜在影响与跟踪要点',
          question:'海外供给受限时，下游客户是等额转单国产算力，还是整体推迟算力中心建设预算？',
          ifConfirmed:'若国内主要算力招标维持总量且国产芯片中标金额上升，支持需求平滑转移判断。',
          ifRefuted:'若云厂商同步削减服务器整机采购预算并下修资本开支指引，说明发生总量收缩而非纯替代。'},
        companyImpacts:picks.map((c,idx)=>({
          ticker:c.ticker,
          shortTerm:{direction:idx%2===0?'bull':'bear',confidenceIndex:idx<2?55:28,
            why:`如果客户加速导入替代算力，${c.name}在短期需经历客户测试与排产调整，只有通过验证并完成交付验收的批次才会在当期确认收入；如果核心客户因海外卡缺货而整套延期提货，短期出货反而可能出现脉冲式后移。`,
            confidenceBasis:idx<2?'已有扫描年报片段证明公司主营环节，具体订单变化尚待查证。':'仅依据产业链环节定位进行条件推演。',
            watch:'对比季度合同负债、存货周转天数与分产品收入结构变化。',
            citations:idx<2?[{sourceRef:c.source.url,quote:(c.source.locator || c.source.locatorPrefix).slice(0,120)}]:[]},
          longTerm:{direction:idx<3?'bull':'undetermined',confidenceIndex:idx<3?35:null,
            why:idx<3?`若本土算力集群在一年内完成跨平台适配且晶圆代工良率稳步提升，${c.name}有望在后续季度获得持续放量订单，从而改善规模效应与毛利率表现。`:`如果海外芯片后续恢复放行而本土产能扩充同步落地，${c.name}在中长期同时面临份额竞争与降价压力，净方向取决于产品代际差与成本控制能力。`,
            confidenceBasis:'中长期方向取决于政策持续性、扩产良率及客户资本开支稳定性。',
            watch:'跟踪未来四个季度毛利率、研发投入转化率及大客户采购份额。',citations:[]}
        })),
      },
      {
        id:'history',title:'历史回顾视角',confidence:'medium',
        narrative:longNarrative('对比2026年1月H200对华出口许可调整的既定先例，许可规则变化往往先引发市场对订单切换的线性外推，但实际财报兑现存在明显的审批与验证时滞。',
          '当时披露与后续一季报显示，政策信号与同一工作负载的真实丢单或替代放量并不同步，需要分开观察不同环节的营收与现金流分化。'),
        mechanisms:['许可政策出台→先引发供应链预期与备货波动','季度财报窗口→验证是否存在真实订单转移与收入兑现'],
        reasoning:{supportMode:'documented',
          sourceRef:'https://www.bis.gov/press-release/department-commerce-revises-license-review-policy-semiconductors-exported-china',
          quote:'出口规则怎样传到实际交付与国产替代',
          basis:'本轮扫描提供的2026年1月H200许可先例记录显示，规则调整与企业实际出货、收入确认之间存在显著传导验证期。',
          mechanism:'客户在规则变动初期往往先评估库存与现有许可额度，再决定是否重新分配后续季度预算，因此短期股价或情绪波动不能直接等价于同期盈利弹性。',
          difference:'本次若叠加更广泛的先进制程限制与本土软件生态成熟度变化，客户端验证切换的门槛与替代弹性可能不同于2026年初的初始窗口。',
          countercase:'若最新季报直接披露受限产品线出现大额减值或替代产品合同负债跳升，则说明传导速度明显快于前例。'},
        critique:{quote:'假设美国收紧先进制程AI芯片H200对华出口许可审查',
          question:'本次收紧后的实际交付与国产替代节奏，是否会复制此前H200许可调整后的温和分化路径？',
          ifConfirmed:'若下一季报仅见个别品种结构调整而未现全行业剧烈丢单，支持时滞分化特征。',
          ifRefuted:'若当期财报即出现批量退单或替代产品收入翻倍确认，说明切换速度远超历史先例。'},
        companyImpacts:[],companyGap:'历史视角聚焦跨期先例机制对比，具体个股短中长期经营弹性见产业链与政治视角分析。',
      },
      {
        id:'conspiracy',title:'阴谋论/非主流视角',confidence:'low',
        mechanisms:[],affectedTickers:[],
        narrative:longNarrative('主流叙事把出口许可收紧直接等同于“国产替代立即放量”，但另一种被忽视的二阶博弈是：部分中游厂商与渠道可能借许可收紧预期提前高价囤货或进行跨期备货，从而在短期账面上制造出虚假的下游景气度高峰。',
          '一旦后续批文出现超预期宽松或终端真实算力需求不足，前期渠道积压的存货反而会在中后期引发去库存与毛利回吐，形成“先假繁荣、后深回调”的预期差陷阱。'),
        reasoning:{supportMode:'conditional',
          basis:'尚无异常库存搬移或渠道囤货的直接披露，这里检验的是二阶备货动机与财报跨期错觉这一常规替代解释。',
          mechanism:'若供应链各方出于恐慌备货而集中签单并提前垫高库存，当季营业收入或预收账款可能短暂走高，但若下游智算中心实际通电上架率未同步提升，后续将出现订单透支。',
          countercase:'如果下游云厂商公开披露机房上架率同步提升且芯片到货即部署上线，则可排除纯渠道囤货透支解释。'},
        critique:{quote:'假设美国收紧先进制程AI芯片H200对华出口许可审查',
          question:'短期需求景气究竟源自终端真实算力消耗增长，还是供应链预防性囤货造成的跨期透支？',
          ifConfirmed:'若上游芯片厂存货与应收账款同步激增而下游云厂商资本开支未增，支持预防性囤货假说。',
          ifRefuted:'若下游云厂商上架率与算力租赁单价同步上行且存货周转加快，可推翻虚假备货解释。'},
        companyImpacts:[],companyGap:'非主流视角只作未证实二阶假说检验，不归属具体公司排序。',
      },
      {
        id:'adversarial',title:'反方证伪视角',confidence:'low',
        narrative:longNarrative('即使许可审查确实收紧，反方最硬的反例路径在于：下游大型客户往往早已保有数个季度的安全库存、海外租赁算力节点以及多厂商备选芯片方案，可以通过软件架构优化与存量集群混部来吸收短期冲击。',
          '如果存量缓冲与工程优化足以维持现有业务模型训练与推理迭代，客户就不会在短期内被迫高溢价抢购替代产品，从而削弱“短期立刻业绩爆发”的多头逻辑。'),
        mechanisms:['存量库存与海外云租赁缓冲短期硬件缺口','算法与工程优化降低单卡峰值算力依赖','多供应商议价抑制本土替代品的短期毛利弹性'],
        reasoning:{supportMode:'conditional',
          basis:'题设未提供下游客户的在手芯片库存水平、海外节点算力比重及算力利用率。',
          mechanism:'客户若通过模型压缩、推理架构优化及调配海外合资/租赁算力即可覆盖大部分新增训练需求，短期内向本土硬件切换的迫切性与溢价空间将大幅收敛。',
          countercase:'若主要云厂商在未来财报中明确因算力硬件不足而推迟模型发布或削减云业务收入预期，则存量缓冲假说不成立。'},
        critique:{quote:'请从产业链角度判断潜在影响与跟踪要点',
          question:'在出口审查收紧前提下，存量算力与软件优化能否吸收大部分短期硬件约束？',
          ifConfirmed:'若下游应用商大模型迭代及AI云收入保持原增速而未见大规模硬件紧急采购，支持缓冲吸收判断。',
          ifRefuted:'若下游密集公告资本开支急剧转向且本土芯片交付排期大幅拉长，应撤回缓冲吸收假设。'},
        companyImpacts:[],companyGap:'反方视角聚焦整体对冲与缓冲边界检验，待结合下游云厂商库存披露再逐股落地。',
      },
    ],
    bullish:[],bearish:[],
    lowConfidence:[{assumption:'渠道与整机厂可能借审查收紧预期提前备货透支后续需求',why:'尚无逐家公司的渠道库存与终端上架率对照数据',watch:'对比上游出货增速与下游智算中心实际通电率、云业务CAPEX增速',note:'未证实，不进入公司排序'}],
    falsifiers:['若实际细则保留宽泛豁免且国内云厂商转向软件增效不增采购，替代加速判断失效。'],
    openQuestions:['国内云厂商当前AI算力库存及本土替代型号实际验证周期处于什么阶段？'],
    dataGaps:['缺乏各候选公司在手AI芯片订单明细与分客户验收时间表。'],
    disclaimers:['仅供研究参考，不构成投资建议。'],
    verificationPlan:{question:'监管许可审查细则是否真正压缩高算力芯片批复率，以及国产替代型号是否进入大客户规模验收阶段？',
      source:'拟查商务部出口许可最新通报及上述产业链代表公司的定期报告、合同负债与分产品收入披露。',
      timing:'在官方细则发布日及下一个季度财报窗口核对。',
      overturn:'若主要海外算力客户仍获批交付且本土芯片未见实质性规模验收订单，则推翻国产替代快速兑现判断。'},
  }
  assert.ok(report.perspectives.every(p=>p.narrative.length>500))
  const first=await r.execute({result:report},ctx)
  assert.equal(first.stage,'review')
  const finalArgs={result:{...args,logicReview:{...review,ticket:first.reviewTicket}}}
  const final=await r.execute(finalArgs,ctx)
  assert.equal(final.stage,'final')
  const shown=readResultMeta(r.output.presentationMeta(finalArgs,final),args.request_id)
  assert.equal(shown.perspectives[1].companyImpacts.length,picks.length)
  assert.equal(shown.perspectives[3].reasoning.supportMode,'conditional')
  assert.equal(shown.lowConfidence.length,1)
  const store=new Map()
  const history=createHistoryStore({getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)})
  const saved=history.add({fullResult:shown})
  assert.equal(history.get(saved.id).fullResult.perspectives[0].narrative.length>500,true)
})
