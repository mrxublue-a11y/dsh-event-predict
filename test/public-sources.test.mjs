import {test} from 'node:test'
import assert from 'node:assert/strict'
import { researchPublicSources } from '../src/host/public-sources.js'

const url='https://www.reuters.com/business/held-out-issuer/'
const sec='https://www.sec.gov/Archives/edgar/data/50863/000005086325000036/intc-20250310.htm'
const index=sec.replace('intc-20250310.htm','0000050863-25-000036-index.html')
const query='Starbucks Brian Niccol CEO'
const text='Starbucks announced Brian Niccol would become chief executive on September 9.'
const html=(p=text,meta='')=>'<html><head><meta property="article:published_time" content="2024-08-13T10:00:00Z">'+meta+
  '<title>Starbucks appoints CEO</title></head><body><article><p>'+p+'</p></article></body></html>'
function fixture(pages,links=Object.keys(pages)) {
  const calls={search:[],fetch:[]}
  const web={
    async search(args) {calls.search.push(args);return {sources:links.map(url=>({url,title:'Company announcement',publishedAt:'1999-01-01',snippet:'This fake search summary is never evidence.'})),truncated:false}},
    async fetch({url}) {
      calls.fetch.push(url)
      const value=pages[url]
      if (typeof value==='function') return value(url)
      return {url,statusCode:200,truncated:false,body:{kind:'html',content:value}}
    },
  }
  return {web,calls}
}
const run=(web,extra={})=>researchPublicSources({web,query,...extra})
test('read a held-out media report without a company catalog and retain originating date, passage and route', async()=>{
  const {web,calls}=fixture({[url]:html()})
  const r=await run(web,{llmProvider:'configured'})
  assert.equal(r.status,'read')
  assert.deepEqual(r.documents,[{id:'S1',url,title:'Starbucks appoints CEO',origin:'Reuters',publisher:'Reuters',publishedAt:'2024-08-13',excerpt:text}])
  assert.ok(calls.search.every(s=>s.llmProvider==='configured'));assert.equal(calls.fetch.length,1)
})

test('operator can add a trade publication by exact domain while preserving source and link boundaries', async()=>{
  const trade='https://port-journal.com/report/operations'
  const lookalike='https://reader.port-journal.com/report/operations'
  const signed=trade+'?access_token=private'
  const other='https://reports.internal/board/paper'
  const pages={[trade]:html(),[lookalike]:html(),[signed]:html(),[other]:html(),[url]:html('Brian Niccol told Reuters that he would join Starbucks in September.')}
  assert.equal((await run(fixture(pages).web)).documents.length,1)
  const {web,calls}=fixture(pages)
  const checked=await run(web,{trustedPublishers:[
    {host:'port-journal.com',name:'Port Journal'},{host:'www.reuters.com',name:'Incorrect publisher'},
    {host:'reports.internal',name:'Internal'},{host:'*.port-journal.com',name:'Unsupported wildcard'},
  ]})
  assert.deepEqual(checked.documents.map(d=>d.publisher),['Port Journal','Reuters'])
  assert.deepEqual(calls.fetch,[trade,url])
})
test('exact wire copies deduplicate, attributed rewrites share origin, another first-hand report stays visible',async()=>{
  const copy='https://www.cnbc.com/a-copy',rewrite='https://www.bbc.com/a-rewrite',ap='https://apnews.com/article/independent'
  const {web}=fixture({[url]:html(),[copy]:html(),[rewrite]:html('According to Reuters, Starbucks confirmed Brian Niccol would take up his new role in September.'),[ap]:html('Starbucks told AP that its board chose Brian Niccol to become CEO in September.')})
  const r=await run(web)
  assert.equal(r.documents.length,3)
  assert.deepEqual(r.documents.map(d=>d.origin),['Reuters','Reuters','Associated Press'])
})
test('future revisions excluded; exact dates matter; signature or report date never backdates a SEC filing',async()=>{
  const {web}=fixture({[url]:html(text,'<meta property="article:modified_time" content="2024-08-15">')})
  assert.equal((await run(web,{cutoff:'2024-08-14'})).documents.length,0)
  assert.equal((await run(web,{cutoff:'2024-08-15'})).documents.length,1)
  const futureEdit=fixture({[url]:html(text,'<meta property="article:modified_time" content="2099-08-16">')})
  assert.equal((await run(futureEdit.web)).documents.length,0)
  assert.equal((await run(fixture({[url]:html()}).web,{cutoff:'2024-08-15'})).documents.length,0)
  const live=fixture({[sec]:'<title>intc-20250310</title><p>On March 10, 2025, Intel appointed Lip-Bu Tan as Chief Executive Officer, effective March 18.</p>',[index]:'<div>Filing Date</div><div>2025-03-14</div>'},[sec])
  const hit=await run(live.web,{query:'Intel Lip-Bu Tan CEO',cutoff:'2025-03-14'})
  assert.equal(hit.documents[0].publishedAt,'2025-03-14')
  assert.equal((await run(live.web,{query:'Intel Lip-Bu Tan CEO',cutoff:'2025-03-13'})).documents.length,0)
})
test('read supplied safe URL when search is unavailable, skip withdrawn, deceptive and inaccessible URLs',async()=>{
  const {web,calls}=fixture({[url]:html()})
  delete web.search
  const r=await run(web,{sourceUrls:[url,'https://www.reuters.com.fakedomain.org/news','https://www.sec.gov/redirect?url=http://localhost/']})
  assert.equal(r.status,'partial')
  assert.equal(r.documents[0].url,url);assert.match(r.notes.join(' '),/仅尝试|直接提供/)
  assert.deepEqual(calls.fetch.filter(address=>!address.includes('/wp-json/wp/v2/search?')),[url])
  for(const body of [html().replace('Starbucks appoints CEO','This report was withdrawn'),'<article><p>'+text+'</p></article>']) {
    const skipped=await run(fixture({[url]:body}).web);assert.equal(skipped.documents.length,0)
  }
  const cross=fixture({[url]:()=>({url:'http://localhost/private',statusCode:200,body:{kind:'html',content:html()}})})
  assert.equal((await run(cross.web)).documents.length,0)
})
test('distinguish no matches from unavailable, timeouts and cancellation, and retain retry limits',async()=>{
  const empty=await run(fixture({}).web);assert.equal(empty.status,'no-match')
  assert.equal((await run(null)).status,'unavailable')
  assert.equal((await run(null,{query:''})).status,'not-requested')
  const pending={search:()=>new Promise(()=>{}),fetch:()=>{}}
  const timed=await run(pending,{timeBudgetMs:20});assert.equal(timed.status,'unavailable')
  const interrupted=AbortSignal.abort(new Error('user stopped'))
  await assert.rejects(run(pending,{signal:interrupted}),/user stopped/)
  let attempt=0
  const transient=fixture({[url]:()=>++attempt===1?{url,statusCode:503}:{url,statusCode:200,truncated:true,body:{kind:'html',content:html()}}})
  const r=await run(transient.web)
  assert.equal(r.status,'partial');assert.equal(r.documents.length,1);assert.equal(attempt,2)
})
test('Chinese publication date and a direct newsroom both work; no search-snippet proof; truncated attribution is marked',async()=>{
  const cn='https://www.yicai.com/news/2026example.html'
  const zh=fixture({[cn]:'<h1>某港区作业观察</h1><p>发布时间：2024年8月13日</p><p>记者今天在港区码头观察到，多艘散货船仍在排队等待卸货，航线恢复时间尚待明确。</p>'})
  const r=await run(zh.web,{query:'港区码头 散货船'})
  assert.equal(r.documents[0].publishedAt,'2024-08-13')
  assert.match(r.documents[0].excerpt,/记者今天在港区/)
  const long=await run(fixture({[url]:html('Starbucks '+ 'long statement about the proposed transaction '.repeat(7)+'according to unnamed sources.')}).web)
  assert.match(long.documents[0].excerpt,/…$/u)
})

test('truncated public WordPress page can use only the complete matching public post on its own publisher',async()=>{
  const article='https://reutersbest.com/held-out-issuer/'
  const endpoint='https://reutersbest.com/wp-json/wp/v2/posts?slug=held-out-issuer&_fields=link%2Ctitle%2Cdate%2Cmodified%2Ccontent'
  const head=()=>({url:article,truncated:true,statusCode:200,body:{kind:'html',content:'<!doctype html><style>body{color:black} '.repeat(20)}})
  const post={link:article,title:{rendered:'Starbucks names Brian Niccol'},date:'2024-08-13T08:00:00',modified:'2024-08-16T09:00:00',content:{rendered:'<p>'+text+'</p>',protected:false}}
  const make=(record,primary=head)=>fixture({[article]:primary,[endpoint]:JSON.stringify([record])},[article])
  const ok=await run(make(post).web);assert.equal(ok.documents[0].excerpt,text);assert.equal(ok.status,'read')
  assert.equal((await run(make(post).web,{cutoff:'2024-08-14'})).documents.length,0)
  assert.equal((await run(make({...post,link:url}).web)).documents.length,0)
  const blocked=make(post,()=>({url:article,statusCode:403}));await run(blocked.web);assert.ok(!blocked.calls.fetch.includes(endpoint))
})

test('unavailable general search falls back to the curated public wire index; a successful zero search does not',async()=>{
  const article='https://reutersbest.com/unseen-issuer/'
  const endpoint='https://reutersbest.com/wp-json/wp/v2/search?search=Starbucks+Brian+Niccol+CEO&per_page=5&_fields=url%2Ctitle%2Ctype'
  const links=JSON.stringify([{type:'post',url:article,title:'Starbucks announcement'},{type:'post',url:'https://apnews.com/article/untrusted-index-link',title:'Offsite'}])
  const archives=(json)=>fixture({[endpoint]:json,[article]:html()},[])
  const live=archives(links);live.web.search=async()=>{throw new Error('unavailable')}
  const read=await run(live.web);assert.equal(read.status,'partial');assert.equal(read.documents[0].url,article)
  assert.deepEqual(live.calls.fetch,[endpoint,article]);assert.match(read.notes.join(' '),/路透社专题报道公开索引/)
  const long='Starbucks Brian Niccol CEO appointment September 2024'
  const longEndpoint=endpoint.replace('Starbucks+Brian+Niccol+CEO',long.replaceAll(' ','+'))
  const shortEndpoint=endpoint.replace('+CEO','')
  const retried=fixture({[longEndpoint]:'[]',[shortEndpoint]:JSON.stringify([
    {title:'Starbucks appoints Brian Niccol',url:article,type:'post'},
    {title:'Starbucks publishes annual results',url:'https://reutersbest.com/unrelated/',type:'post'}]),[article]:html()},[])
  delete retried.web.search
  const rescued=await run(retried.web,{query:long});assert.equal(rescued.documents.length,1)
  assert.match(rescued.notes.join(' '),/另查「Starbucks Brian Niccol」/)
  assert.deepEqual(retried.calls.fetch,[longEndpoint,shortEndpoint,article])
  const noWire=archives('[]');delete noWire.web.search
  const empty=await run(noWire.web);assert.equal(empty.status,'partial');assert.deepEqual(empty.documents,[]);assert.match(empty.notes.join(' '),/其他来源仍待核对/)
  const legitimate=archives(links)
  assert.equal((await run(legitimate.web)).status,'no-match');assert.deepEqual(legitimate.calls.fetch,[])
})

test('expanded authoritative media and regulatory outlets across 3 search routes raise verified coverage up to 14 articles', async () => {
  const newOutletUrls = [
    'https://www.bis.gov/press-releases/starbucks-brian-niccol-1',
    'https://www.cls.cn/detail/starbucks-brian-niccol-2',
    'https://www.trendforce.com/news/2024/08/starbucks-brian-niccol-3.html',
    'https://finance.sina.com.cn/stock/starbucks-brian-niccol-4.shtml',
    'https://finance.eastmoney.com/a/starbucks-brian-niccol-5.html',
    'https://www.21jingji.com/article/20240813/starbucks-brian-niccol-6.html',
    'https://wallstreetcn.com/articles/starbucks-brian-niccol-7',
    'https://www.scmp.com/tech/article/starbucks-brian-niccol-8',
    'https://pr.tsmc.com/english/news/starbucks-brian-niccol-9',
    'https://www.asml.com/en/news/starbucks-brian-niccol-10',
    'https://www.yicai.com/news/starbucks-brian-niccol-11.html',
    'https://www.caixin.com/2024-08-13/starbucks-brian-niccol-12.html',
    'https://www.stcn.com/article/detail/starbucks-brian-niccol-13.html',
    'https://www.cnstock.com/commonDetail/starbucks-brian-niccol-14',
    'https://www.thepaper.cn/newsDetail_forward_starbucks-brian-niccol-15',
  ]
  const pages = Object.fromEntries(newOutletUrls.map((u, idx) => [
    u,
    html(`Starbucks named Brian Niccol as CEO on September 9 in report number ${idx + 1}.`),
  ]))
  const routeLists = {
    broad: newOutletUrls.slice(0, 5),
    global: newOutletUrls.filter(u => /bis\.gov|trendforce\.com|scmp\.com|tsmc\.com|asml\.com/.test(u)),
    cn: newOutletUrls.filter(u => /cls\.cn|sina\.com|eastmoney\.com|21jingji\.com|wallstreetcn\.com|yicai\.com|caixin\.com|stcn\.com|cnstock\.com|thepaper\.cn/.test(u)),
  }
  const searchCalls = [], fetchedUrls = []
  const routedWeb = {
    async search(args) {
      searchCalls.push(args)
      const list = args.query.includes('site:reuters.com') ? routeLists.global
        : args.query.includes('site:cls.cn') ? routeLists.cn
        : routeLists.broad
      return { sources: list.map(u => ({ url: u, title: 'News', publishedAt: '2024-08-13', snippet: 'fake snippet' })), truncated: false }
    },
    async fetch({ url }) {
      fetchedUrls.push(url)
      return { url, statusCode: 200, truncated: false, body: { kind: 'html', content: pages[url] } }
    },
  }
  const r = await run(routedWeb)
  assert.equal(searchCalls.length, 3)
  assert.ok(searchCalls.every(s => s.maxResults === 10))
  assert.equal(r.documents.length, 14)
  assert.equal(fetchedUrls.length, 14)
  assert.ok(r.notes.some(n => n.includes('已按来源分布限量读取')))
  const pubs = new Set(r.documents.map(d => d.publisher))
  for (const expected of ['U.S. BIS', '财联社', 'TrendForce', '新浪财经', '东方财富', 'TSMC', 'ASML', '华尔街见闻']) {
    assert.ok(pubs.has(expected), `expected publisher ${expected}`)
  }

  // Up to 5 direct sourceUrls are read when web search returns zero matches
  const directUrls = newOutletUrls.slice(0, 6)
  const emptySearch = fixture(Object.fromEntries(directUrls.map((u, idx) => [
    u,
    html(`Starbucks hired Brian Niccol as CEO per supplied outlet #${idx + 1}.`),
  ])), [])
  const suppliedRes = await run(emptySearch.web, { sourceUrls: directUrls })
  assert.equal(suppliedRes.documents.length, 5)
})
