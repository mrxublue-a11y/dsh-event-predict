// Extract only a single, explicitly paired revenue and cost from the user's scenario.
// Numbers from filings, models, alternate contracts, or conversion rates are not inputs.
const agreement = /(?:一[笔份项个]|单[笔份项一]|[该本这](?:一?[笔份项个])?)\s*[\p{Script=Han}]{0,14}?(?:合同|合约)/u
const competingScopes = /(?:两|二|多|数|三)[笔份项个](?:不同|独立|新增)?[\p{Script=Han}]{0,12}(?:合同|合约|订单)|(?:另[一有]|第二|第三|其他|其余|不同|分别签)[\p{Script=Han}]{0,8}(?:合同|合约)|(?:合同|合约)\s*[A-Z甲乙丙](?!方)|(?:分别|各自)(?:另行)?(?:与|签|订|确认|实现)|联合体|联合承揽|共同承接|集团合并口径(?:收入|成本)|(?:多家|两家)公司/u
const unusable = /(?:未签署|未签订|并未签|并非签|不签订|未能签|没有签|取消(?:本|该|这份)?合同|合同(?:取消|撤销|作废))|(?:合同|收入|成本|金额)(?:尚未|还未|不能|并非|不是|不等于|未能|没有)(?:确定|计算|确认|归集|说明)|(?:营业成本|该项成本|该笔成本|上述成本)[^。；，,]{0,9}(?:未含|不含|不包括|未包括|尚未计入)[^。；，,]{0,12}(?:运费|成本|材料|人工|履约|安装)|(?:不同比例|不同方案|另一情景|备选方案|另一种情形)|(?:据称|传闻)/u
// Only named performance conditions may intervene between the agreement and its
// two amounts. An arbitrary introduction can instead attribute them to an example,
// a different reporting period, an unaccepted quote, or somebody else's accounts.
const performanceTokens = /(?:不(?:挤占|替代|影响)(?:了)?(?:任何)?其他订单|完成验收|收入确认条件|满足|符合|控制权转移|付清尾款|款项结清|按期|按时|如期|按约|原定|实际|完成|达到|签收|交付|履约|验收|交货|完工|客户|交割|收款|结算|签约|生效|交付日|验收日|约定|未来|届满|之后|之前|以内|之内|前提下|前提|条件下|条件|人民币|美元|港元|港币|欧元|计价|币种|金额|按|以|为|均|假如|如果|假设|假定|仅当|倘若|如|若|当|在|于|如能|据|则|且|已|并|及|与|和|后|时|内|前|的|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|[0-9零〇一二两三四五六七八九十百]+(?:个)?(?:年|个月|月|日|天|周)|[，。,:：；;、\s])/gu
const disclaimed = /(?:未曾|从未|并未|不曾|并非|未能|没有|不可|不能|未获|无法|尚未|不代表|不属|不是|不适用|不成立|并不|无效|不实|不可靠|虚假|作废|误植|混用|捏造|虚构|假数据|否定|撤回|撤销|请勿|不得|不要|不应|传闻|据称|转述|样例|反例|模板|示例|举例|前者|后者)/u

function instructionTail(text) {
  if (!text) return true
  if (disclaimed.test(text) || /是否(?:真实|有效|属于|来自|为同一)|是否同(?:一|属)|并非同一/u.test(text)) return false
  // Anything beyond the research request is still part of the user's premise:
  // a later correction or withdrawal of the figures must suppress the card.
  return text.split(/[。；;！？!?，,\n]/u).map(part => part.trim()).filter(Boolean).every(part =>
    /^(?:(?:并|同时|再|也)?(?:请(?:问|判断|分析|核验|计算|说明|评估)|说明|列出|核验|解释|比较|分析|指出|评估|计算)|能否据此|如何核验)/u.test(part))
}

function simpleAgreementLead(text) {
  const lead = text.replace(/^资料截至(?:日)?[：:\s]*\d{4}(?:[-/.]|年)\d{1,2}(?:[-/.]|月)\d{1,2}日?[。\s]*/u, '').trim()
  if (!lead || /^(?:假设|假定|假如|设)$/u.test(lead)) return true
  if (disclaimed.test(lead) || /[。？?！!；;：:\n]|未(?!来)|财报|报表|转载|声称|怀疑|否认|认为|预测|考虑|计划|意向|拟|据悉|尚待|引述|报价|询价|其他期间|历史数据/u.test(lead)) return false
  return /(?:签订|签署|订立|承接|承揽|签下|中标|接下|获得|取得)(?:了)?$/u.test(lead)
}
const amount = String.raw`(?:人民币\s*)?(?:0|[1-9]\d{0,14}|[1-9]\d{0,2}(?:,\d{3}){1,4})(?:\.\d{1,6})?\s*(?:亿|万|千)?(?:美元|港元|港币|欧元|人民币元|元)`
const owner = '(?:(?:该|本|这)(?:笔|份|项)?(?:合同|合约|订单)(?:的)?\\s*)?'
const revenueLabel = '(?:(?:不含(?:增值)?税|未税)(?:的)?(?:营业|销售|合同|服务)?收入|(?:营业|销售|合同|服务)?收入[（(](?:不含(?:增值)?税|未税)[）)])'
const costLabel = '(?:(?:相应|对应|新增|配比)(?:的)?(?:新增)?营业成本|同一(?:笔|份)合同的营业成本)'
const separator = '(?:为|是|计为|计|合计为|合计|[：:=＝])?\\s*'
const entry = label => new RegExp('(?<=^|[，,。；;：:\\n])\\s*(' + owner + label + '\\s*' + separator + '(' + amount + '))', 'gu')
const units = { '元': 'CNY', '人民币元': 'CNY', '美元': 'USD', '港元': 'HKD', '港币': 'HKD', '欧元': 'EUR' }
const scales = { '': 0, '千': 3, '万': 4, '亿': 8 }
const resolution = 6

function money(text) {
  const match = /^(人民币)?\s*([\d,]+)(?:\.(\d+))?\s*([亿万千]?)(美元|港元|港币|欧元|人民币元|元)$/u.exec(text)
  if (!match || (match[1] && units[match[5]] !== 'CNY')) return null
  const fraction = match[3] || ''
  const power = scales[match[4]]
  const integer = BigInt(match[2].replaceAll(',', '') + fraction)
  return { exact: integer * 10n ** BigInt(power + resolution - fraction.length), power,
    currency: units[match[5]], unit: match[4] + (match[5] === '人民币元' ? '元' : match[5]) }
}

function decimalString(value, places) {
  const digits = (value < 0n ? -value : value).toString().padStart(places + 1, '0')
  const fraction = digits.slice(-places).replace(/0+$/u, '')
  return (value < 0n ? '-' : '') + digits.slice(0, -places) + (fraction ? '.' + fraction : '')
}

export function contractGrossProfit(event) {
  if (typeof event !== 'string' || !event.trim() || event.length > 4000) return null
  // Keep a verbatim contiguous statement including qualifications. Do not treat a question as a fact.
  const question = /请(?:问|判断|分析|核验|计算|说明|评估)|能否据此/u.exec(event)
  const condition = event.slice(0, question?.index ?? event.length).trim()
  if (!condition || /[?？]/u.test(condition) || competingScopes.test(event) || unusable.test(event) ||
      !instructionTail(question ? event.slice(question.index) : '')) return null
  if (/(?:^|[^不未])含(?:增值)?税(?:销售|合同|营业|总)?(?:收入|金额|价格|价款)/u.test(condition)) return null
  const revenues = [...condition.matchAll(entry(revenueLabel))]
  const costs = [...condition.matchAll(entry(costLabel))]
  if (revenues.length !== 1 || costs.length !== 1) return null
  const [revenue] = revenues, [cost] = costs
  const [first, second] = [revenue, cost].sort((a,b) => a.index - b.index)
  const before = condition.slice(0, first.index)
  const contract = agreement.exec(before)
  if (!contract || disclaimed.test(contract[0]) || /未(?:签|决|生效|获批)|待批/u.test(contract[0])) return null
  const specificContracts = before.match(/(?:一[笔份项个]|单[笔份项一])\s*[\p{Script=Han}]{0,14}?(?:合同|合约)/gu) || []
  const partyText = before.slice(0, contract.index)
  if (!simpleAgreementLead(partyText) || specificContracts.length > 1 ||
      /(?:公司|集团|股份)[^，。；]{0,14}(?:与|和|同|及)[^，。；]{0,14}(?:公司|集团|股份)|(?:企业|公司)[甲乙丙A-Z][^，。；]{0,12}(?:企业|公司)[甲乙丙A-Z]/u.test(partyText)) return null
  // Keep both amounts in adjacent clauses of this agreement. Another named
  // speaker/issuer or an intervening scenario would make attribution ambiguous.
  const bridge = before.slice(contract.index + contract[0].length)
  if (bridge.length > 240 || bridge.replace(performanceTokens, '') !== '') return null
  const joiner = condition.slice(first.index + first[0].length, second.index)
  if (!/^[\s，,。；;]+$/u.test(joiner)) return null
  const trailing = condition.slice(second.index + second[0].length).trim()
  if (trailing && !/^[。；，,;\n]/u.test(trailing)) return null
  const extras = trailing.split(/[。；;，,\n]/u).map(s => s.trim()).filter(Boolean)
  for (const clause of extras) {
    const unknownGroup = /^(?:集团|合并口径|公司整体|企业整体|其他业务)(?:同期|本期|的|整体|其他业务|其他损益|营业收入|收入|成本|期间费用|费用|税项|税费|税率|损益|净利润|利润|数据|金额|情况|均|仍|尚|暂|未|和|与|及|、|\s){0,32}(?:未知|未给出?|不详|未提供|未披露|不确定|待核实)$/u.test(clause)
    const denomination = /^(?:币种|以上金额|上述金额)(?:均|全部)?(?:按|为|以)?(?:人民币|美元|港元|港币|欧元)(?:计价|结算)?$/u.test(clause)
    if (!unknownGroup && !denomination) return null
  }
  // A third monetary amount may be another scenario or an omitted part of the cost.
  if ([...event.matchAll(new RegExp(amount, 'gu'))].length !== 2) return null
  const income = money(revenue[2]), expense = money(cost[2])
  if (!income || !expense || income.currency !== expense.currency) return null
  const foreign = [...condition.matchAll(/美元|美金|港元|港币|欧元|日元|英镑|人民币|USD|CNY|RMB|HKD|EUR/giu)]
  const currencies = { ...units, '美金':'USD', '人民币':'CNY', USD:'USD', CNY:'CNY', RMB:'CNY', HKD:'HKD', EUR:'EUR' }
  if (foreign.some(m => currencies[m[0].toUpperCase()] !== income.currency)) return null
  return { amount: decimalString(income.exact - expense.exact, income.power + resolution), unit: income.unit,
    currency: income.currency, revenueQuote: revenue[1], costQuote: cost[1], condition }
}
