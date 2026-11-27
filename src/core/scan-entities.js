// A canonical listing code carries its market. Bare numbers or short words need
// an issuer context so that order numbers, street names and prose stay ordinary text.
const issuerBefore = /(?:证券代码|股票代码|股票|上市公司|发行人|持仓|持有|减持|增持|买入|卖出|个股|ticker|nasdaq|nyse)[\s:：($]*$/iu
const issuerAfter = /^[\s:：)）]*(?:公司)?(?:拟披露|披露|(?:发布|公布)(?:了)?(?:公告|财报|年报|季报|业绩|分红)|公告|年报|半年报|季报|报告期|董事会|股东|归母净利|净利润|业绩|持仓|股票|股价|复牌|停牌|回购|财报|单独公告)/u
const companyForm = /(?:股份|控股|集团|证券|药业|矿业)$/u
const companyAction = /^(?:将|已|拟|计划|宣布)?(?:调整航线|停航|复航|扩产|停产|复产|检修|暂停供水|恢复供水|上调运价|下调运价)/u

function hasIssuerContext(input, term) {
  for (let start = input.indexOf(term); start !== -1; start = input.indexOf(term, start + term.length)) {
    if (issuerBefore.test(input.slice(Math.max(0, start - 18), start)) ||
        issuerAfter.test(input.slice(start + term.length, start + term.length + 14))) return true
  }
  return false
}

// A disclosed company name can be either party to a transaction. Read the
// local clause, so an unrelated agreement later in the sentence is not evidence.
const businessAgreement = /^(?:(?:与|和|同|向|跟|及)[^，,。；;：:！？!?、\n]{1,30}?)?(?:双方|共同|分别)?(?:将|已|拟|计划|宣布|已于近日|近日)?(?:正式)?(?:签约|(?:签订|签署|签下|续签|订立|达成)[^，,。；;：:！？!?\n]{0,28}(?:合同|协议|订单|合约))/u
const placeAfterName = /^(?:路|街|大道|巷|胡同|广场|公园|公交站|地铁站|站台|社区)/u
const researchQuestion = /(?:请)?(?:分析|判断|评估|研究)\s*$/u
const companyMetric = /^(?:在)?(?:未来|本期|下期|本季度|该季度|本年度|的)[^，,。；;！？!?\n]{0,18}(?:经营|毛利|营收|收入|利润|成本|订单|业绩|销量|履约)/u

function namedIssuer(input, name) {
  const longHanName = name.length >= 4 && /\p{Script=Han}/u.test(name)
  for (let start = input.indexOf(name); start !== -1; start = input.indexOf(name, start + name.length)) {
    const before = input.slice(Math.max(0, start - 18), start)
    const after = input.slice(start + name.length, start + name.length + 80).trimStart()
    if (placeAfterName.test(after)) continue
    if (issuerBefore.test(before) || issuerAfter.test(after) || companyForm.test(name)) return true
    if (longHanName && (input.trim() === name || companyAction.test(after) ||
        businessAgreement.test(after) || researchQuestion.test(before) && companyMetric.test(after))) return true
  }
  return false
}

// Link only an explicit share-class designation to one exact, unqualified
// base name on the expected home market. Similar names and subsidiaries stay separate.
export function issuerListings(companies) {
  const listings = new Map(companies.map(({ ticker, name, market }) => [ticker, { ticker, name, market }]))
  const byName = new Map()
  for (const row of listings.values()) {
    const name = row.name.normalize('NFKC')
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(row)
  }
  const peers = new Map()
  for (const row of listings.values()) {
    const match = /^(.+)\((H股|港股|港|美国存托股)\)$/u.exec(row.name.normalize('NFKC'))
    if (!match) continue
    const adr = match[2] === '美国存托股'
    if (row.market !== (adr ? 'US' : 'HK')) continue
    const home = byName.get(match[1])?.filter(other => other.market === (adr ? 'TW' : 'CN'))
    if (home?.length !== 1) continue
    const group = peers.get(home[0].ticker) || [home[0]]
    group.push(row)
    peers.set(home[0].ticker, group)
    peers.set(row.ticker, group)
  }
  return peers
}

export function exclusiveMarket(input) {
  const match = /(?:只看|仅看|仅限|只考虑|仅考虑)\s*(a股|港股|h股|台股|美股)(?!\s*(?:及|和|与|、|或))/iu.exec(input)
  return match ? ({ a股: 'CN', 港股: 'HK', h股: 'HK', 台股: 'TW', 美股: 'US' })[match[1].toLowerCase()] : undefined
}

export function matchListedEntities(event, companies) {
  const original = event.normalize('NFKC')
  const input = original.toLowerCase()
  const tokens = new Set((original.match(/[a-z0-9]+(?:\.[a-z0-9]+)*/giu) || []).map(word => word.toUpperCase()))
  const found = new Map()
  for (const row of companies) {
    const ticker = row.ticker.toUpperCase()
    if (found.has(ticker)) continue
    if (tokens.has(ticker)) {
      const term = ticker.toLowerCase()
      if (ticker.includes('.') || hasIssuerContext(input, term) || original.includes('$' + ticker) ||
          (ticker.length >= 3 && original.trim() === ticker)) {
        found.set(ticker, { kind: 'instrument', id: ticker, alias: ticker, matchLabel: '证券代码' })
        continue
      }
    }
    const stem = /^([0-9]{6})\.(SH|SZ|BJ)$/u.exec(ticker)?.[1]
    if (stem && tokens.has(stem) && hasIssuerContext(input, stem)) {
      found.set(ticker, { kind: 'instrument', id: ticker, alias: stem, matchLabel: '证券代码' })
      continue
    }
    const name = row.name.normalize('NFKC').toLowerCase()
    const hShare = row.market === 'HK' && /^(.+)\((?:h股|港股|港)\)$/u.exec(name)
    if (hShare) {
      const qualified = [hShare[1] + 'h股', '港股' + hShare[1], hShare[1] + '港股']
        .find(label => input.replaceAll(' ', '').includes(label))
      if (qualified) {
        found.set(ticker, { kind: 'instrument', id: ticker, alias: qualified, matchLabel: '公司名称和股份类别' })
        continue
      }
    }
    if (name.length < 3 || !input.includes(name)) continue
    if (/^[a-z0-9]+$/u.test(name) && !tokens.has(name.toUpperCase())) continue
    if (namedIssuer(input, name)) {
      found.set(ticker, { kind: 'instrument', id: ticker, alias: row.name, matchLabel: '覆盖公司名称' })
    }
  }
  // Some A and H listings share a base name. A longer class-qualified name
  // identifies only that listing unless the base name also occurs on its own.
  const byName = [...found.values()].filter(hit => hit.matchLabel === '覆盖公司名称')
  for (const hit of byName) {
    const name = hit.alias.normalize('NFKC').toLowerCase()
    const longer = byName.find(other => other.alias.normalize('NFKC').toLowerCase().startsWith(name + '('))
    if (longer && !input.replaceAll(longer.alias.normalize('NFKC').toLowerCase(), '').includes(name)) found.delete(hit.id)
  }
  return found
}
