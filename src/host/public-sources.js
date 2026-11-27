import { latestResearchDate } from '../shared/cutoff.js'

// The Host owns network access. Search results locate documents; only fetched
// passages can enter a report. Adding a publisher does not confer truth on it.
const publishers = [
  ['Reuters', 'reuters.com', 'reutersbest.com'], ['Associated Press', 'apnews.com'],
  ['Bloomberg', 'bloomberg.com'], ['Financial Times', 'ft.com'], ['The Wall Street Journal', 'wsj.com'],
  ['BBC', 'bbc.com', 'bbc.co.uk'], ['CNBC', 'cnbc.com'], ['Nikkei', 'asia.nikkei.com', 'nikkei.com'],
  ['MarketWatch', 'marketwatch.com'], ["Barron's", 'barrons.com'], ['Yahoo Finance', 'finance.yahoo.com'],
  ['Axios', 'axios.com'], ['Politico', 'politico.com'], ['South China Morning Post', 'scmp.com'],
  ['TechCrunch', 'techcrunch.com'], ["Tom's Hardware", 'tomshardware.com'], ['TrendForce', 'trendforce.com'],
  ['DIGITIMES', 'digitimes.com', 'digitimes.com.tw'], ['Semiconductor Engineering', 'semiengineering.com'],
  ['财新', 'caixin.com', 'companies.caixin.com', 'finance.caixin.com', 'economy.caixin.com'],
  ['第一财经', 'yicai.com'], ['新华社', 'news.cn', 'xinhuanet.com', 'english.news.cn'],
  ['人民网', 'people.com.cn', 'finance.people.com.cn'], ['央视新闻', 'news.cctv.com'],
  ['证券时报', 'stcn.com'], ['上海证券报', 'cnstock.com', 'company.cnstock.com'],
  ['财联社', 'cls.cn'], ['界面新闻', 'jiemian.com'], ['澎湃新闻', 'thepaper.cn'],
  ['新浪财经', 'finance.sina.com.cn'], ['东方财富', 'finance.eastmoney.com', 'stock.eastmoney.com', 'data.eastmoney.com'],
  ['同花顺财经', 'news.10jqka.com.cn', 'stock.10jqka.com.cn'], ['21世纪经济报道', '21jingji.com'],
  ['每日经济新闻', 'nbd.com.cn'], ['经济观察报', 'eeo.com.cn'], ['中国经营报', 'cb.com.cn'],
  ['经济参考报', 'jjckb.xinhuanet.com'], ['格隆汇', 'gelonghui.com'], ['华尔街见闻', 'wallstreetcn.com'],
  ['36氪', '36kr.com'], ['虎嗅', 'huxiu.com'], ['量子位', 'qbitai.com'], ['IT之家', 'ithome.com'],
  ['集微网', 'laoyaoba.com'], ['半导体行业观察', 'semiinsights.com'],
  ['SEC', 'sec.gov'], ['U.S. BIS', 'bis.gov', 'bis.doc.gov'], ['U.S. Dept of Commerce', 'commerce.gov'],
  ['U.S. Treasury', 'treasury.gov', 'home.treasury.gov'], ['USTR', 'ustr.gov'], ['The White House', 'whitehouse.gov'],
  ['Federal Reserve', 'federalreserve.gov'], ['Federal Register', 'federalregister.gov'], ['European Commission', 'ec.europa.eu'],
  ['香港交易所', 'hkexnews.hk', 'www1.hkexnews.hk', 'www2.hkexnews.hk'],
  ['上海证券交易所', 'sse.com.cn'], ['深圳证券交易所', 'szse.cn'], ['巨潮资讯', 'cninfo.com.cn'],
  ['中国政府网', 'gov.cn'], ['证监会', 'csrc.gov.cn'], ['商务部', 'mofcom.gov.cn'],
  ['工信部', 'miit.gov.cn'], ['国家发改委', 'ndrc.gov.cn'], ['国家统计局', 'stats.gov.cn'],
  ['中国人民银行', 'pbc.gov.cn'], ['海关总署', 'customs.gov.cn'],
  ['Intel', 'newsroom.intel.com', 'intc.com'], ['NVIDIA', 'investor.nvidia.com', 'nvidianews.nvidia.com'],
  ['TSMC', 'tsmc.com', 'pr.tsmc.com', 'investor.tsmc.com'], ['ASML', 'asml.com'],
  ['SK hynix', 'news.skhynix.com'], ['Samsung', 'news.samsung.com'], ['AMD', 'amd.com', 'ir.amd.com'],
  ['Broadcom', 'broadcom.com', 'investors.broadcom.com'], ['Micron', 'investors.micron.com'], ['Huawei', 'huawei.com'],
  ['Starbucks', 'about.starbucks.com', 'investor.starbucks.com'], ['Tesla', 'ir.tesla.com'],
  ['Microsoft', 'news.microsoft.com'], ['Apple', 'apple.com'],
]
const byHost = new Map(publishers.flatMap(([name, ...sites]) => sites.map(host => [host, name])))
const newsAgencies = [[/Reuters|路透社|路透/u, 'Reuters'], [/Associated Press|美联社|美聯社|\bAP\b/u, 'Associated Press'],
  [/新华社|新華社|Xinhua/iu, '新华社'], [/Bloomberg|彭博/u, 'Bloomberg']]
const dayPattern = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)|(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/u
const monthName = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?'
const englishDate = new RegExp('\\b(?:(' + monthName + ')\\.?\\s+(\\d{1,2}),?\\s+(\\d{4})|(\\d{1,2})\\s+(' + monthName + ')\\.?\\s+(\\d{4}))\\b','iu')
const months = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']

function dateOf(value) {
  if (typeof value !== 'string') return null
  const numeric = value.match(dayPattern)
  const words = value.match(englishDate)
  let year, month, day
  if (numeric) [,year,month,day] = numeric[1] ? numeric : numeric.slice(3)
  else if (words) {
    year = words[3] || words[6]
    month = String(months.indexOf((words[1] || words[5]).slice(0,3).toLowerCase()) + 1)
    day = words[2] || words[4]
  } else return null
  const iso = [year,month.padStart(2,'0'),day.padStart(2,'0')].join('-')
  const time = new Date(iso + 'T00:00:00Z')
  return Number.isFinite(+time) && time.toISOString().slice(0,10) === iso ? iso : null
}

function publisherDirectory(entries) {
  if (!Array.isArray(entries) || !entries.length) return byHost
  const directory = new Map(byHost)
  for (const entry of entries.slice(0, 100)) {
    if (typeof entry?.host !== 'string' || typeof entry.name !== 'string') continue
    const host = entry.host.trim().toLowerCase().replace(/^www\./u, '')
    const name = entry.name.trim()
    if (!name || name.length > 80 || /[\u0000-\u001f<>]/u.test(name) || host.length > 253 ||
        !/^(?:(?!-)[a-z0-9-]{1,63}(?<!-)\.)+[a-z]{2,63}$/u.test(host) ||
        /\.(?:localhost|local|internal|lan|test|invalid|home|arpa|example)$/u.test(host)) continue
    if (!directory.has(host)) directory.set(host, name)
  }
  return directory
}

function sourceUrl(raw, directory = byHost) {
  try {
    const url = new URL(raw)
    const publisher = directory.get(url.hostname.toLowerCase().replace(/^www\./u,''))
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !publisher ||
        url.pathname === '/' || /\/\/(?:[^/])|\b(?:redirect|login|signin|subscribe|search)\b/iu.test(url.pathname) ||
        /[\\\s]|%(?:2f|5c)/iu.test(url.pathname) || url.href.length > 1200) return null
    for (const [key,value] of [...url.searchParams]) {
      if (/^(utm_|ref$|source$)/iu.test(key)) url.searchParams.delete(key)
      else if (/^(?:x-amz-|x-goog-|(?:access[_-]?)?token$|api[_-]?key$|key$|auth(?:orization)?$|signature$|sig$|password$|credential$)/iu.test(key) ||
          /https?:|\/\/|\\/iu.test(value)) return null
    }
    url.hash = ''
    return {url:url.href,publisher}
  } catch { return null }
}

function decode(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/giu, s => {
    const key = s.slice(1,-1).toLowerCase()
    if (key.startsWith('#')) {
      const code = key.startsWith('#x') ? parseInt(key.slice(2),16) : Number(key.slice(1))
      return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ' '
    }
    return ({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '})[key]
  })
}
function plain(input) {
  return decode(input.replace(/<!--[\s\S]*?-->/gu,' ').replace(/<(script|style|svg|nav|header|footer|aside|form|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/giu,'\n')
    .replace(/<(?:\/?(?:p|h[1-6]|div|li|section|article|tr)|br)\b[^>]*>/giu,'\n').replace(/<[^<>]{1,1500}>/gu,' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/gu,' ').replace(/\[([^\]]+)\]\(https?:\/\/[^()\s]+\)/gu,'$1'))
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/[^\S\n]+/gu,' ').replace(/\n\s*\n/gu,'\n').trim()
}
function metaTags(html) {
  const meta = new Map()
  for (const tag of html.match(/<meta\b[^>]{1,2000}>/giu) ?? []) {
    const attrs = new Map([...tag.matchAll(/\b([\w:-]+)\s*=\s*(["'])([\s\S]*?)\2/gu)].map(m=>[m[1].toLowerCase(),decode(m[3])]))
    const name=(attrs.get('property') || attrs.get('name') || attrs.get('itemprop') || '').toLowerCase()
    if (name && !meta.has(name)) meta.set(name,attrs.get('content') || '')
  }
  for (const tag of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/giu)) {
    try {
      const items = [JSON.parse(tag[1])]
      for (let i=0;i<Math.min(items.length,60);i++) {
        const item=items[i]
        if (Array.isArray(item)) { items.push(...item.slice(0,60)); continue }
        if (!item || typeof item !== 'object') continue
        if (Array.isArray(item['@graph'])) items.push(...item['@graph'].slice(0,60))
        if (!/(?:NewsArticle|Article|Report|PressRelease)/u.test(String(item['@type']))) continue
        for (const key of ['datePublished','dateModified','headline']) if (!meta.has(key) && typeof item[key]==='string') meta.set(key,item[key])
      }
    } catch { /* A malformed metadata block is not evidence. */ }
  }
  return meta
}

function metadata(body) {
  const meta=metaTags(body)
  // Newsrooms often put the article's labeled dates inside its header.
  // Keep those for dating, while still stripping page chrome from passages.
  const lines=plain(body.replace(/<\/?header\b[^>]*>/giu,'\n')).split('\n')
  const times=[...body.matchAll(/<time\b([^>]{0,800})>([\s\S]{0,200}?)<\/time>/giu)]
  const stamped=(entry)=>entry && dateOf(entry[1].match(/\bdatetime=["']([^"']+)["']/iu)?.[1] || plain(entry[2]))
  const publicationTime=stamped(times.find(t=>/publish|pubdate|首发|首次发布/iu.test(t[1]+t[2])))
  const revisedTimes=times.filter(t=>/modified|updated|更[新正]/iu.test(t[1]+t[2])).map(stamped)
  const header=lines.slice(0,90).map(line=>line.trim().replace(/^[#*\s]+/gu,'')).filter(line=>line.length<200)
  const publishedLine=header.find(line=>/^(?:Published(?: on)?\b|First published\b|发布日期|发布时间|發佈日期|发布时间|首发时间)/iu.test(line)) ||
    header.find(line=>dateOf(line) && (/^(?:[A-Za-z]{3,9}\.?\s+\d|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}|\d{4}[-/年])/u.test(line)) &&
      line.length<65 && !/effective|appoint|resign|生效|就任|到任|更新|updated/iu.test(line))
  const changed=header.filter(line=>/\b(?:updated|corrected|revised)\b|更新时间|更正时间|修訂時間/iu.test(line))
  const published = ['article:published_time','datePublished','datepublished','pubdate','parsely-pub-date'].map(k=>dateOf(meta.get(k))).find(Boolean) || publicationTime || dateOf(publishedLine)
  const modifications = [meta.get('article:modified_time'),meta.get('dateModified'),meta.get('datemodified'),...changed].filter(Boolean).map(dateOf).concat(revisedTimes)
  const title = plain(meta.get('og:title') || meta.get('headline') || body.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/iu)?.[1] ||
    body.match(/^#\s+(.+)/mu)?.[1] || body.match(/<title[^>]*>([\s\S]*?)<\/title>/iu)?.[1] || '')
  const content=plain(body.match(/<article\b[^>]*>([\s\S]*?)<\/article>/iu)?.[1] || body)
  return {published,modifications,title,content}
}

const common = new Set('the a of to is was as on at from and by for in new official media news Reuters Bloomberg appoint appoints appointed CEO shares confirm reports announcement company 记者 报道 公告 确认 是否 已经 公司 首席执行官 任命 发布 宣布 复任 变更 免职 2026 董事会'.toLowerCase().split(' '))
const segmenter = new Intl.Segmenter('zh',{granularity:'word'})
function terms(value) {
  return [...new Set([...segmenter.segment(value.toLowerCase())].filter(x=>x.isWordLike)
    .map(x=>x.segment).filter(x=>x.length>=2 && !common.has(x) && !/^\d+$/u.test(x)))]
}
function relevance(text,keys) {
  const lower=text.toLowerCase()
  return keys.reduce((n,word)=>n+(lower.includes(word)?1:0),0)
}

function excerptFor(line, keys) {
  const words=[...line.matchAll(/\S+/gu)]
  if (line.length<=160 && words.length<=25) return line
  // Pick the contiguous part that identifies the actual action, person and date
  // when a long sentence begins with boilerplate. Omissions are explicit.
  const offsets=words.length>1?words.map(w=>w.index):[0,...keys.map(k=>Math.max(0,line.indexOf(k)-22))]
  let best='', highest=-1
  for (const [i,start] of offsets.entries()) {
    const end=Math.min(line.length,start+158,words[i+25]?.index??line.length)
    const phrase=line.slice(start,end).trimEnd()
    const anchor=relevance(phrase,keys)
    const action=/appoint|reinstat|suspend|launch|resign|retir|withdraw|approved|halt|effective|announc|denied|released|任命|任职|复任|复职|停产|生效|暂停|恢复|发布|启动|调查|否认/iu.test(phrase)
    const when=/\b(?:[12]\d{3}|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)|[年月日]/iu.test(phrase)
    const score=anchor*4+Number(action)*4+Number(when)*2+Number(!!dateOf(phrase))*2
    if (score>highest) {highest=score;best=(start?'…':'')+phrase+(end<line.length?'…':'')}
  }
  return best
}
function passage(content, query, title) {
  const keys=terms(query)
  const headingRelevant=relevance(title,keys)>0
  const lines=content.split(/\n|(?<=[。！？])|(?<=[.!?])\s+(?=[A-Z“"])/u)
    .map(v=>v.trim()).filter(v=>v.length>=26 && v.length<=5000 && v!==title && !/https?:\/\/|cookie(s)? policy|terms of use|privacy policy|all rights reserved|sign (?:in|up)|subscribe|related articles|推荐阅读|免责声明|版权所有/iu.test(v))
  const ranked=lines.map((line,index)=>({line,index,score:relevance(line,keys)})).filter(row=>row.score>0 || headingRelevant)
    .sort((a,b)=>b.score-a.score || a.index-b.index)
  for (const {line,score} of ranked) {
    if (!score && !headingRelevant) continue
    // Keep an exact contiguous quotation, with room for attribution. The UI
    // indicates that it is only a passage and not the entire source document.
    const excerpt=excerptFor(line,keys)
    if (excerpt.length>=20 && (headingRelevant || relevance(excerpt,keys))) return {excerpt,line}
  }
  return null
}

function originOf(publisher, content, line) {
  const byline=content.slice(0,2000).split('\n').filter(s=>s.length<200 && /^(?:By |Reporting by |来源[:：]|转载自|稿源[:：])|\((?:Reuters|AP)\)\s*[-–—]|（(?:路透社|新华社|美联社)）/iu.test(s)).join('\n')
  for (const [agency,name] of newsAgencies) {
    if (agency.test(byline) || new RegExp('(?:据|来源[：:]|报道源自|引述|转引|according to |reported by |reporting by )\\s*(?:' + agency.source + ')','iu').test(line)) return name
  }
  return publisher
}

function secIndex(url) {
  const match=/^(https:\/\/(?:www\.)?sec\.gov\/Archives\/edgar\/data\/\d+\/(\d{10})(\d{2})(\d{6})\/)[^/?#]+\.htm[l]?$/iu.exec(url)
  if (!match || /-index\.htm[l]?$/u.test(url)) return null
  return match[1]+[match[2],match[3],match[4]].join('-')+'-index.html'
}

async function bounded(promise,signal) {
  signal.throwIfAborted()
  let stop
  const aborted=new Promise((_,reject)=>{stop=()=>reject(signal.reason);signal.addEventListener('abort',stop,{once:true})})
  try {return await Promise.race([promise,aborted])} finally {signal.removeEventListener('abort',stop)}
}
async function fetchText(web,url,signal,exactIndex=false,directory=byHost) {
  signal.throwIfAborted()
  let result=await bounded(web.fetch({url},signal),signal)
  if ([502,503,504].includes(result?.statusCode)) {
    signal.throwIfAborted()
    result=await bounded(web.fetch({url},signal),signal)
  }
  const final=exactIndex && result?.url===url ? {url} : sourceUrl(result?.url,directory)
  if (!final || new URL(final.url).origin!==new URL(url).origin || ![200,203].includes(result.statusCode) ||
      !['text','html'].includes(result.body?.kind) || typeof result.body.content!=='string') return null
  return {url:final.url,body:result.body.content.slice(0,450000),truncated:!!result.truncated || result.body.content.length>450000}
}

// Some publicly readable WordPress articles exceed the Host page budget before
// their text begins. Read the publisher's own public post representation only
// when its canonical article link exactly matches the original readable page.
async function compactArticle(page,fetchPage) {
  const original=new URL(page.url)
  if (original.hostname!=='reutersbest.com' || original.search || !/^\/[a-z0-9][a-z0-9-]{2,200}\/?$/u.test(original.pathname)) return null
  const endpoint=new URL('/wp-json/wp/v2/posts',original.origin)
  endpoint.searchParams.set('slug',original.pathname.split('/')[1])
  endpoint.searchParams.set('_fields','link,title,date,modified,content')
  const data=await fetchPage(endpoint.href)
  if (!data || data.truncated || data.url!==endpoint.href) return null
  let posts
  try { posts=JSON.parse(data.body) } catch { return null }
  if (!Array.isArray(posts) || posts.length!==1) return null
  const post=posts[0]
  if (sourceUrl(post?.link)?.url!==page.url || post.content?.protected || typeof post.content?.rendered!=='string' ||
      !post.content.rendered || typeof post.title?.rendered!=='string' || !dateOf(post.date)) return null
  return {published:dateOf(post.date),modifications:post.modified?[dateOf(post.modified)]:[],
    title:plain(post.title.rendered),content:plain(post.content.rendered)}
}

// This search endpoint belongs to the newsroom. It covers Reuters Best's
// editorial selection only, and discovery here never verifies a story.
async function reutersIndex(web,query,signal,notes) {
  async function lookup(words) {
    const endpoint=new URL('https://reutersbest.com/wp-json/wp/v2/search')
    endpoint.searchParams.set('search',words)
    endpoint.searchParams.set('per_page','5')
    endpoint.searchParams.set('_fields','url,title,type')
    const page=await fetchText(web,endpoint.href,signal,true)
    if (!page || page.url!==endpoint.href || page.truncated || page.body.length>40000) return null
    try {
      const rows=JSON.parse(page.body)
      return Array.isArray(rows) ? rows : null
    } catch { return null }
  }
  let rows=await lookup(query), keys=[]
  if (rows && !rows.length) {
    const words=[...segmenter.segment(query)].filter(item=>item.isWordLike).map(item=>item.segment)
    if (words.length>=6) {
      const generic=/^(?:prod(?:ucts?|uction)?|business|impact|update|report(?:ed|ing)?|filings?|market|financial|appoint(?:ment|ed)?|announc(?:ed|ement)|quarter|fiscal|journal|recent|新闻|报道|影响|生产|年月日|季度|财年|经营|最新|据悉|情况|\d+年?|[一二三四五六七八九十]+月)$/iu
      const calendar=new RegExp('^(?:'+monthName+')$','iu')
      const withoutDate=words.filter(word=>word.length>1 && !common.has(word.toLowerCase()) && !generic.test(word) && !calendar.test(word))
      const named=withoutDate.filter(word=>/^\p{Lu}/u.test(word))
      const chosen=[...new Set(named.length>=2 ? named : withoutDate)].slice(0,5)
      const short=chosen.join(' ')
      if (chosen.length>=2 && chosen.length<words.length && short.toLowerCase()!==query.toLowerCase()) {
        notes.add('路透社索引对完整词组无匹配，另查「'+short+'」；正文仍按原问题核验。')
        rows=await lookup(short)
        keys=chosen.map(word=>word.toLowerCase())
      }
    }
  }
  if (!rows) return null
  return rows.slice(0,5).filter(row=>row?.type==='post' && typeof row.title==='string' &&
    sourceUrl(row.url)?.url.startsWith('https://reutersbest.com/') &&
    (!keys.length || relevance(plain(row.title),keys)>=Math.max(2,Math.ceil(keys.length/2))))
}

export async function researchPublicSources({web,query,cutoff,signal,llmProvider,sourceUrls=[],trustedPublishers,timeBudgetMs=22000}) {
  const base={searchedAt:new Date().toISOString(),query:typeof query==='string'?query.trim().slice(0,240):'',documents:[],notes:[]}
  const done=(status,notes)=>({...base,status,notes})
  const supplied=Array.isArray(sourceUrls)?sourceUrls.slice(0,5):[]
  if (!base.query && !supplied.length) return done('not-requested',['本轮未提交公开资料检索词。'])
  if (!web?.fetch) return done('unavailable',['宿主未提供可用的原文读取服务。'])
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(new Error('time budget')),Math.max(1,Math.min(30000,timeBudgetMs)))
  const runSignal=signal ? AbortSignal.any([signal,controller.signal]) : controller.signal
  const skips=new Set(), seen=new Set()
  const asOf=cutoff || latestResearchDate(new Date(base.searchedAt))
  const directory=publisherDirectory(trustedPublishers)
  const fetchBounds=async (url)=>fetchText(web,url,runSignal,false,directory)
  try {
    signal?.throwIfAborted()
    // Spread discovery across broad web, global wire/regulatory agencies, and Chinese financial/tech outlets.
    const q=base.query+(cutoff?' before:'+new Date(Date.parse(cutoff+'T00:00:00Z')+86400000).toISOString().slice(0,10):'')
    const queries=[
      q,
      q+' (site:reuters.com OR site:apnews.com OR site:bloomberg.com OR site:ft.com OR site:wsj.com OR site:sec.gov OR site:bis.gov OR site:trendforce.com OR site:scmp.com)',
      q+' (site:news.cn OR site:caixin.com OR site:yicai.com OR site:cls.cn OR site:stcn.com OR site:cnstock.com OR site:finance.sina.com.cn OR site:eastmoney.com OR site:21jingji.com)',
    ]
    const discoverySignal=AbortSignal.any([runSignal,AbortSignal.timeout(Math.max(1,Math.min(7500,Math.ceil(timeBudgetMs/2))))])
    const searches=web.search && base.query ? await Promise.allSettled(queries.map(query=>
      bounded(Promise.resolve().then(()=>web.search({query,maxResults:10,...(llmProvider && {llmProvider})},discoverySignal)),discoverySignal))) : []
    if (signal?.aborted) throw signal.reason
    const found=searches.flatMap(r=>r.status==='fulfilled' && Array.isArray(r.value?.sources)?[r.value.sources]:[])
    if (!found.length) {
      let wire=null
      if (base.query) {
        const indexSignal=AbortSignal.any([runSignal,AbortSignal.timeout(Math.max(1,Math.min(3500,Math.ceil(timeBudgetMs/4))))])
        try { wire=await reutersIndex(web,base.query,indexSignal,skips) } catch { signal?.throwIfAborted() }
      }
      if (wire===null && !supplied.length) return done('unavailable',[...skips,'公开搜索与路透社专题报道索引均未完成。'])
      if (wire?.length) {found.push(wire);skips.add('综合搜索未完成，候选报道来自路透社专题报道公开索引，覆盖有限。')}
      else if (wire) skips.add('综合搜索未完成，路透社专题报道索引没有匹配结果，其他来源仍待核对。')
      else skips.add('公开搜索与路透社专题报道索引未完成，本轮仅尝试读取直接提供的网址。')
    } else if (found.length<queries.length) skips.add('部分检索请求未完成。')
    const links=[]
    for (const raw of supplied) {
      const item=sourceUrl(raw,directory)
      if (!item) {skips.add('部分直接提供的网址超出原文读取范围。');continue}
      if (!seen.has(item.url)) {seen.add(item.url);links.push({...item,hit:{}})}
    }
    for (let i=0;i<14;i++) for (const group of found) {
      const hit=group[i], item=sourceUrl(hit?.url,directory)
      if (hit && !item) skips.add('部分链接超出当前原文读取范围。')
      if (!item || seen.has(item.url)) continue
      seen.add(item.url);links.push({...item,hit})
    }
    // Spread the first requests across publishers before using extra slots
    // for several reports from one outlet (often amendments or follow-ups).
    const lead=new Set(), first=[],rest=[]
    for (const item of links) {
      if (lead.has(item.publisher)) rest.push(item)
      else {lead.add(item.publisher);first.push(item)}
    }
    const selected=[...first,...rest].slice(0,14)
    if (links.length>selected.length) skips.add('已按来源分布限量读取。')
    const indexDates=new Map()
    async function read(item) {
      const page=await fetchBounds(item.url)
      if (!page) {skips.add('部分原文无法打开。');return null}
      let info=metadata(page.body)
      const index=secIndex(page.url)
      let incomplete=page.truncated
      if (page.truncated && (cutoff || !info.published || !passage(info.content,base.query,info.title))) {
        const compact=await compactArticle(page,fetchBounds)
        if (compact) {info=compact;incomplete=false}
      }
      if (/\b(?:retracted|withdrawn)\b|撤稿|已撤回/u.test(info.title.toLowerCase()) ||
          /(?:this (?:story|report|article) (?:has been|was) (?:retracted|withdrawn)|本文(?:已撤稿|已撤回))/iu.test(info.content)) {
        skips.add('来源已撤回稿件，原稿主张不进入可引用材料。');return null
      }
      if (/correction|corrects|更正|勘误/iu.test(info.title)) skips.add('部分来源标为更正稿，核验以对应版本为准。')
      if (index) {
        if (!indexDates.has(index)) indexDates.set(index,fetchBounds(index).then(indexPage=>
          indexPage?.url===index && dateOf(plain(indexPage.body).match(/\bFiling Date\s*:?\s*(\d{4}-\d{2}-\d{2})/iu)?.[1])))
        info.published=await indexDates.get(index)
      }
      if (!info.published || info.published>asOf) {skips.add('部分原文缺少可核实的公开日期，或晚于资料日期。');return null}
      if (!cutoff && info.modifications.some(date=>date && date>asOf)) {
        skips.add('部分原文所示修订日期晚于本轮检索日期。');return null
      }
      if (cutoff && !index && (incomplete || !info.modifications.length || info.modifications.some(d=>!d || d>cutoff || d<info.published))) {
        skips.add('部分网页无法确认在截至日可读的版本，已排除。');return null
      }
      if (incomplete) skips.add('部分正文仅取得可定位的片段。')
      const title=(info.title || String(item.hit.title || '') || (index?'SEC '+page.url.split('/').at(-1):'')).slice(0,240)
      const selected=passage(info.content,base.query,info.title)
      if (!title || !selected) {skips.add('部分正文未找到可定位的相关段落。');return null}
      return {url:page.url,title,publisher:item.publisher,publishedAt:info.published,excerpt:selected.excerpt,
        origin:originOf(item.publisher,info.content,selected.line)}
    }
    for (let i=0;i<selected.length;i+=4) {
      const chunk=await Promise.allSettled(selected.slice(i,i+4).map(read))
      for (const r of chunk) {
        if(r.status==='rejected') {skips.add('部分原文读取失败或超时。');continue}
        const row=r.value
        if (!row || base.documents.some(doc=>doc.url===row.url || doc.excerpt===row.excerpt)) continue
        base.documents.push({id:'S'+(base.documents.length+1),...row})
      }
      if (runSignal.aborted) break
    }
    if (signal?.aborted) throw signal.reason
    const notes=[...skips]
    if (supplied.length && base.documents.length) notes.push('本轮包含直接提供的网址，按同一原文与日期规则核对。')
    if (base.documents.length) return done(notes.length?'partial':'read',[...notes,'来源相同及引述同一当事人的报道合并理解；不同媒体的独立性仍需逐项核对。'])
    return done(notes.length?'partial':'no-match',notes.length?notes:['在本次查询范围内没有找到匹配的原文。'])
  } catch (err) {
    if(signal?.aborted) throw signal.reason
    return done('unavailable',['本次公开资料检索未完成，不能据此判断事件是否发生。'])
  } finally {clearTimeout(timer)}
}
