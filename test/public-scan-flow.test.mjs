import assert from 'node:assert/strict'
import test from 'node:test'
import { apply } from '../index.js'
import { buildPredictionPrompt } from '../src/shared/contract.js'

function scanHarness(web) {
  const tools = new Map()
  apply({ get: key => key === 'web' ? web : undefined, tools: { register: tool => tools.set(tool.name, tool) } })
  return tools.get('event_predict_scan')
}
const event = '请核对一家未收录公司的公开事件。Orchid Transit 任命 Dana Lee 为 CEO，分析其经营影响。'
const public_query = 'Orchid Transit Dana Lee CEO appointment'
const request_id = 'ep-r3-web-public-trial'
const execution = id => ({ agent: { id: 'session-event-predict-' + id, session: { requestContext: () => ({ provider:'route-for-this-turn' }) } } })
const url = 'https://www.reuters.com/business/orchid-transit-ceo-appointment/'
const passage = 'Orchid Transit appointed Dana Lee as chief executive on Monday, according to its board.'

test('研究不依赖本地候选，联网意愿绑定当前请求，同次并发和重试沿用原来的资料', async () => {
  const searches = [], reads = []
  const web = {
    async search(args) { searches.push(args); return { sources:[{url,title:'Orchid Transit names Dana Lee'}] } },
    async fetch({url}) {
      reads.push(url)
      return {url,statusCode:200,truncated:false,body:{kind:'html',content:
        '<html><head><meta property="article:published_time" content="2024-08-13"><meta property="og:title" content="Orchid Transit names Dana Lee"></head><body><article><p>' + passage + '</p></article></body></html>'}}
    },
  }
  const scan = scanHarness(web)
  const args = {request_id, event, public_query}
  const ctx = execution(request_id)
  const [one,two] = await Promise.all([scan.execute(args,ctx),scan.execute(args,ctx)])
  assert.deepEqual(one,two)
  assert.equal(one.candidates.length,0)
  assert.ok(['read','partial'].includes(one.publicResearch.status))
  assert.equal(one.publicResearch.documents[0].url,url)
  assert.ok(one.publicResearch.documents[0].excerpt.includes('Dana Lee'))
  assert.ok(searches.length && searches.every(search => search.llmProvider === 'route-for-this-turn' && !search.query.includes('请核对')))
  assert.deepEqual(reads,[url])
  const rendered=scan.output.render(args,one)[0].text
  assert.ok(rendered.includes('S1') && rendered.includes('Dana Lee'))
  assert.deepEqual(scan.output.presentationMeta(args,one).publicResearch,one.publicResearch)
  one.publicResearch.documents.length=0
  assert.equal((await scan.execute(args,ctx)).publicResearch.documents.length,1)
  assert.deepEqual(reads,[url])
})

test('离线和旧入口不联网，错误会话无法改为联网；失败与纯假设均有独立状态', async () => {
  const scan = scanHarness({ search(){throw Error('must not search')}, fetch(){throw Error('must not fetch')} })
  const id='ep-r3-local-checked'
  const args={event,request_id:id,public_query}
  assert.equal((await scan.execute(args,execution(id))).publicResearch.status,'not-requested')
  await assert.rejects(scan.execute({...args,request_id},execution(id)),/会话/)
  await assert.rejects(scan.execute({event,request_id},execution(request_id)),/public_query/)
  await assert.rejects(scan.execute({event,request_id,public_query:'user@example.org'},execution(request_id)),/公开检索词/)
  assert.equal((await scan.execute({event,request_id:'old-request',public_query})).publicResearch,undefined)
  const offline=scanHarness(undefined)
  const absent=await offline.execute({event,request_id,public_query},execution(request_id))
  assert.equal(absent.publicResearch.status,'unavailable')
  assert.equal((await offline.execute({event:'假设公司产量下降',request_id,public_query:''},execution(request_id))).publicResearch.status,'not-requested')
  assert.equal((await offline.execute({event:'如果一家公司停产一周，三个月内会怎样？',request_id,public_query:''},execution(request_id))).publicResearch.status,'not-requested')
  assert.match(buildPredictionPrompt(event,request_id),/public_query/)
  assert.match(buildPredictionPrompt(event,id),/仅用本地材料/)
})
