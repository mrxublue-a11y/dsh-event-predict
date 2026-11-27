export const impactPeriods = { shortTerm: '短期 · 第 1–90 天', longTerm: '中长期 · 第 91–365 天' }

export function perspectiveSourceRefs(scan) {
  return new Map([
    ...(scan.publicResearch?.documents ?? []).map(row=>[row.id,row.url]),
    ...(scan.governanceDisclosures ?? []).map((row,index)=>['G'+(index+1),row.url]),
  ])
}

export function companyImpactPassages(row) {
  if (!Object.hasOwn(row,'shortTerm')) return [['why',row.why],['watch',row.watch]]
  return Object.keys(impactPeriods).flatMap(period => ['why','confidenceBasis','watch'].map(
    field => [period + '.' + field, row[period]?.[field]]))
}
