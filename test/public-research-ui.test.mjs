import test from 'node:test'
import assert from 'node:assert/strict'
import { createPredictionSession } from '../src/client/panel/session-controller.js'
import { readPublicResearch, readFactChecks, createPublicResearchView } from '../src/client/panel/public-research.js'
import { createHistoryStore, copyablePrediction } from '../src/client/panel/history.js'
import { readResultMeta } from '../src/client/panel/meta.js'
import { PERSPECTIVE_IDS, PERSPECTIVE_TITLES, RESULT_META_KIND, SCAN_TOOL, SCAN_META_KIND } from '../src/shared/contract.js'

const question = '资料截至日：2025-01-20\n一家港口的船舶是否积压？'
const id = 'ep-r3-web-0f77148c-0fa0-42df-b3ff-62fed71591cc'
const cutoff = '2025-01-20'
const document = { id: 'S1', url: 'https://www.reuters.com/article/test-port', title: '记者观察港口运输', publisher: 'Reuters',
  publishedAt: '2025-01-19', excerpt: '记者在港口现场观察到五艘船正在等待靠泊。', origin: 'Reuters' }
const research = { status: 'read', searchedAt: '2026-01-20T01:00:00.000Z', query: '港口 运输 排队',
  documents: [document], notes: [] }
const checks = [{ claim: '记者观察到五艘船在港口等待靠泊。', status: 'reported',
  citations: [{ sourceId: 'S1', quote: '五艘船正在等待靠泊' }] }]

test('只呈现已读原文及其实际引述，按资料公开日重建', () => {
  const parse = value => readPublicResearch(value, question, cutoff, id)
  assert.deepEqual(parse(research), research)
  assert.equal(readPublicResearch(research, question, null, id), null)
  assert.equal(readPublicResearch(research, question, cutoff, id.replace('-web-', '-local-')), null)
  for (const doc of [{ ...document, url: 'javascript:alert(1)' }, { ...document, url: 'https://wire.test@localhost/s' },
    { ...document, publishedAt: '2025-02-01' }, { ...document, publishedAt: '2025-02-31' }]) {
    assert.equal(parse({ ...research, documents: [doc] }), null)
  }
  assert.deepEqual(readFactChecks(checks, research), checks)
  for (const bad of [{ sourceId: 'S2', quote: document.excerpt }, { sourceId: 'S1', quote: '船舶已经准时靠泊。' }]) {
    assert.equal(readFactChecks([{ ...checks[0], citations: [bad] }], research), null)
  }
  assert.equal(readFactChecks([{ ...checks[0], status:'disputed' }], research), null)
})

test('核验结果可存历史、回看和复制，旧报告保留原状', () => {
  const report = {
    kind: RESULT_META_KIND, event: question, requestId:id, researchCutoff:cutoff,
    summary:{overall:'船舶排队所涉货物及履约安排尚待核查。',horizonDays:90,confidence:'low'},
    perspectives:PERSPECTIVE_IDS.map(lens=>({id:lens,title:PERSPECTIVE_TITLES[lens],narrative:'资料尚不足。',confidence:'low',mechanisms:[],affectedTickers:[]})),
    bullish:[],bearish:[],lowConfidence:[],openQuestions:[],dataGaps:[],falsifiers:[],disclaimers:[],
    publicResearch:research,factChecks:checks,
  }
  const read = readResultMeta(report,id)
  assert.deepEqual(read.publicResearch,research)
  assert.deepEqual(read.factChecks,checks)
  const data = new Map()
  const storage={ getItem:k=>data.get(k)??null, setItem:(k,v)=>data.set(k,v) }
  const saved=createHistoryStore(storage).add({fullResult:{...read,researchCutoff:cutoff}})
  const copied=copyablePrediction(createHistoryStore(storage).get(saved.id).fullResult,[])
  assert.deepEqual(copied.publicResearch.documents,[document])
  assert.deepEqual(copied.factChecks,checks)
  assert.equal(readResultMeta({...report,publicResearch:undefined},id),null)
  assert.equal(readResultMeta({...report,requestId:'old',publicResearch:undefined,factChecks:undefined},'old').factChecks,undefined)
})

test('来源归属、披露时间和核查范围进入可阅读的结果区，包括无匹配和不可用状态', () => {
  const component=createPublicResearchView({createElement:(tag,props,...children)=>({tag,props,children})})
  const view=JSON.stringify(component({research,checks}))
  for(const label of ['事件核验','据来源报道','查看引文','原始材料与检索记录','Reuters',document.url]) assert.ok(view.includes(label),label)
  for(const [status,label] of [['unavailable','公开检索未完成'],['no-match','未找到匹配原文'],['not-requested','本次未检索公开报道']]) {
    assert.ok(JSON.stringify(component({research:{...research,status,documents:[]}})).includes(label))
  }
})

test('深度模式默认折叠核验明细，弱化内部状态报错并将多来源汇总为一行摘要', () => {
  const component = createPublicResearchView({ createElement: (tag, props, ...children) => ({ tag, props, children }) })
  const multi = [
    document,
    { ...document, id: 'S2', url: 'https://www.cls.cn/detail/100', publisher: '财联社', origin: '财联社' },
    { ...document, id: 'S3', url: 'https://www.bis.gov/press/100', publisher: 'U.S. BIS', origin: 'U.S. BIS' },
  ]
  const verifiedNode = component({ research: { ...research, documents: multi }, checks, deepMode: true })
  assert.equal(verifiedNode.tag, 'details')
  assert.equal(verifiedNode.props.open, undefined)
  const verifiedText = JSON.stringify(verifiedNode)
  assert.ok(verifiedText.includes('已联网核验 3 篇公开报道（Reuters、财联社、U.S. BIS）'))
  assert.ok(verifiedText.includes('查看原文与核验明细'))
  assert.ok(!verifiedText.includes('仅完成部分检索'))

  const emptyNode = component({ research: { ...research, status: 'partial', documents: [] }, checks: [], deepMode: true })
  assert.equal(emptyNode.tag, 'details')
  const emptyText = JSON.stringify(emptyNode)
  assert.ok(emptyText.includes('暂未检索到现成新闻原文 · 已按你的设定前提完成深度推演'))
  assert.ok(emptyText.includes('查看检索说明'))
  assert.ok(!emptyText.includes('仅完成部分检索'))

  const notReqNode = component({ research: { ...research, status: 'not-requested', documents: [] }, checks: [], deepMode: true })
  assert.ok(JSON.stringify(notReqNode).includes('本轮按设定情景推演（未发起联网检索）'))
})

function stream(initial) {
  const listeners = new Set()
  let state = initial
  return {getSnapshot:()=>state, subscribe:fn=>{listeners.add(fn);return ()=>listeners.delete(fn)},
    update:next=>{state=next;for (const fn of listeners) fn()}}
}

test('搜索偏好绑定专用会话，旧后台及与用户选择冲突的回执不得产生正式结果', async t => {
  const list = stream({phase:'ready',ids:[]}), events = stream({entries:[]}), created = []
  const session = { ...stream({}), beginSubmission:()=>({requestId:'rpc',abandon(){}}), prompt:async()=>({ok:true,value:{accepted:true}}) }
  const sessions = {list, create:async args=>{created.push(args.sessionId);return args.sessionId},
    retain:sessionId=>({release(){},ready:{sessionId,session,eventSource:events}})}
  const controller=createPredictionSession(sessions)
  t.after(()=>controller.dispose())
  let seq=0
  function emit(type,data){
    const entry={type:'event',event:{seq:++seq,type,data}}
    events.update({entries:[entry],change:{kind:'append',entries:[entry]}})
  }
  const event='港口是否出现船舶排队？'
  for(const verifyPublic of [true,false,true]){
    assert.equal(await controller.send(event,{verifyPublic}),true)
    const requestId=controller.getSnapshot().requestId
    assert.ok(requestId.startsWith(verifyPublic?'ep-r3-web-':'ep-r3-local-'))
    assert.equal(created.at(-1),'session-event-predict-'+requestId)
    emit('tool/call',{name:SCAN_TOOL,arguments:{request_id:requestId,event},callId:'s',turn:1})
    emit('tool/result',{message:{source:{callId:'s'},content:[]},meta:{kind:SCAN_META_KIND,
      totals:{industries:0,nodes:0,companies:0},requestId,...(!verifyPublic&&{publicResearch:research})}})
    assert.equal(controller.getSnapshot().phase,'error')
    assert.equal(controller.getSnapshot().result,null)
  }
  assert.equal(new Set(created).size,3)
})
