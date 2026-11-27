import assert from 'node:assert/strict'
import test from 'node:test'
import { contractGrossProfit } from '../src/shared/contract-gross-profit.js'

const catl = '假设宁德时代与外部客户签订了一份新增电池销售合同，不挤占其他订单。如在未来90天内按期交付、客户验收并满足收入确认条件，不含税收入为300万元，新增营业成本为200万元。集团同期其他业务、费用和税项均未知。请判断这笔合同对毛利和集团净利润的影响，并说明如何核验。'
const shipping = (income, cost) => '假设航运企业签订一份新增运输合同。若按期履约并完成验收，不含税收入为' + income + '，对应营业成本为' + cost + '。'
test('真实合同原题独立得到条件毛利，仅传原文来源、条件和计算值', () => {
  const result = contractGrossProfit(catl)
  assert.deepEqual(result, {
    amount:'100',unit:'万元',currency:'CNY',revenueQuote:'不含税收入为300万元',costQuote:'新增营业成本为200万元',
    condition:catl.slice(0,catl.indexOf('请判断')),
  })
  for (const field of ['condition','revenueQuote','costQuote']) assert.ok(catl.includes(result[field]))
})

test('运输、工程、服务的单笔合同可亏损或持平；同币种换算千/万/亿与小数完全精确', () => {
  for(const [source,amount,unit,currency] of [
    [shipping('0.0301万元','5.9元'),'0.02951','万元','CNY'],
    [shipping('1.000001万元','1.000002万元'),'-0.000001','万元','CNY'],
    [shipping('1亿元','9,999.99万元'),'0.000001','亿元','CNY'],
    [shipping('500港元','0.5千港元'),'0','港元','HKD'],
    [shipping('300万美元','2,500千美元'),'50','万美元','USD'],
    [shipping('0欧元','0.25欧元'),'-0.25','欧元','EUR'],
    ['某单位签订一份新增工程合同，新增营业成本为25万元，不含税收入为30万元。','5','万元','CNY'],
    ['一份咨询服务合约：本合约的收入（不含税）为人民币100万元，本合约对应的营业成本为60万元。','40','万元','CNY'],
  ]) {
    const result=contractGrossProfit(source)
    assert.ok(result,source)
    assert.deepEqual([result.amount,result.unit,result.currency],[amount,unit,currency],source)
    assert.ok(source.includes(result.revenueQuote) && source.includes(result.costQuote))
  }
})

test('多主体、多笔、含税、范围、矛盾、备选、第三方口径及未知成本一律不算', () => {
  for (const source of [
    null, '', '一份合同，收入300元，成本200元。',catl.replace('不含税收入','含税收入'),
    catl.replace('新增营业成本','集团全年营业成本'),catl.replace('新增营业成本为200万元','新增营业成本尚不清楚'),
    catl.replace('签订了','未签订'),catl.replace('不含税收入为','不含税收入并非'),
    catl.replace('300万元','约300万元'),catl.replace('300万元','300至500万元'),
    catl.replace('200万元','200万元以上'),catl.replace('200万元','200万元，另计50万元'),
    catl.replace('300万元','300万美元'),catl.replace('300万元','3千瓦时'),
    catl.replace('200万元','200万元或250万元'),catl.replace('不含税收入','按另一家公司的合同，不含税收入'),
    catl.replace('不含税收入','乙公司披露：不含税收入'),catl.replace('新增营业成本','供应商的新增营业成本'),
    catl.replace('一份新增','两份新增'),catl.replace('200万元。','200万元，以上金额为买方口径。'),
    catl.replace('200万元。','200万元。该项成本未包括履约运费。'),
    catl.replace('不含税收入为300万元','不含税收入为300万元，若延迟则改为280万元'),
    catl.replace('200万元。','200万元。若提价则收入改为350万元。'),
    catl.replace('200万元','200万元左右'),catl.replace('200万元','-200万元'),
    catl.replace('200万元','200'),catl.replace('200万元','2,00万元'),
    '甲乙两家公司分别签订一份销售合同，不含税收入为300万元，新增营业成本为200万元。',
    '甲公司和乙公司签署一份供货合同，不含税收入为300万元，新增营业成本为200万元。',
    '码头接了一份服务合同，船东接一份航运合同。不含税收入为300万元，新增营业成本为200万元。',
    '甲公司承接一份施工合同。乙公司提供以下数据：不含税收入为300万元，新增营业成本为200万元。',
    '一份工程合同：客户的不含税收入为300万元，新增营业成本为200万元。',
    '一份工程合同，按美元结算，不含税收入为300万元，新增营业成本为200万元。',
    '两项若为一笔则可减；请问不含税收入300万元与新增营业成本200万元属于同一合同吗？',
  ]) assert.equal(contractGrossProfit(source),null,String(source))
})

test('逐字数字须属于同一合同；被撤回、转引、跨记录或仅待确认的数据均不计算', () => {
  const service = '假设甲方签订一份新增设备维护服务合同。若按期履约并验收，不含税服务收入为8.75万元，对应营业成本为6.5万元。'
  const replaceBridge = text => service.replace('若按期履约并验收', text)
  for (const bad of [
    '以下是一组已被否定的数据','报价模板（已作废）','银行报表中的实际数如下',
    '同期行业亏损样本报表如下','没有证据表明以下两个金额成立','前者的收入和后者的成本如下',
    '集团上年度预算摘录如下','其他项目的客户报价如下','预计未来市场均价如下',
  ]) assert.equal(contractGrossProfit(replaceBridge(bad)),null,bad)
  for (const bad of [
    service + '请判断。上述数字是假数据，合同真实金额尚未知。',
    service + '请判断影响，并说明上述金额是否属于同一合同。',
    service + '集团已确认以上两项数字无效，实际执行金额尚未知。',
    service.replace('假设甲方签订','研究员怀疑甲方签订'),
    service.replace('假设甲方签订','甲方未取得'),
    service.replace('一份新增','一份已作废的'),
  ]) assert.equal(contractGrossProfit(bad), null, bad)
  for (const [source,answer,unit] of [
    [service, '2.25','万元'],
    [service.replace('6.5万元','9.5万元'),'-0.75','万元'],
    [replaceBridge('如在2026年7月1日前完成交付、客户签收并满足收入确认条件'),'2.25','万元'],
    [replaceBridge('在2026-07-01前如期履约、验收').replaceAll('万元','万欧元'),'2.25','万欧元'],
    ['资料截至日：2026-07-01\n'+service,'2.25','万元'],
  ]) {
    const result=contractGrossProfit(source)
    assert.ok(result,source)
    assert.deepEqual([result.amount,result.unit],[answer,unit])
  }
})
