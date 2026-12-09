// Plain-language copy for failed runs. The raw host/validator message is kept as
// `detail` so the panel can fold it into 技术详情 and let the user copy it.
const RESTART_HINT = '如果刚更新过插件，请从应用菜单完整退出 DeepSeek Harness，重新打开后再提交。'

function pick(kind, raw, { hasPartial, canRerun }) {
  const partial = hasPartial ? '已完成的分析保留在下方。' : ''
  const next = canRerun ? '可以点「只重跑主裁决」，不必重新检索和分析。' : '可以直接重新开始预测。'
  switch (kind) {
    case 'EP_INPUT': return { title: raw || '输入内容有问题，请修改后再提交。', plainOnly: true }
    case 'EP_CANCEL': return { title: '已取消等待。', hint: '后台已经开始的分析可能还会跑完，但结果不会显示在这里。', plainOnly: true }
    case 'EP_TIMEOUT': return { title: '等待超时：模型长时间没有新进展。', hint: '可能是模型服务繁忙或输出太长。' + partial + next, rerun: true }
    case 'EP_REVIEW_UNRESOLVED': return { title: '复核没有通过，所以没有发布正式报告。', hint: '有些推论缺少公司级依据。' + partial + '补充公司敞口材料或缩小事件范围后重新提交。' }
    case 'EP_CUTOFF': return { title: '资料日期对不上：本次扫描没有确认你指定的资料截至日。', hint: RESTART_HINT }
    case 'EP_SESSION':
    case 'EP_SESSION_SEND': return { title: '连接不上研究会话。', hint: '请确认 DeepSeek Harness 已启用「事件预测」插件；必要时在插件管理里重新加载，或完整退出应用后重开。' }
    case 'EP_UNIVERSE': return { title: '分析引用了本轮扫描范围之外的公司。', hint: partial + next, rerun: true }
    default: break
  }
  if (/主裁决|研报|终稿|草稿|复核|第 3 步/u.test(raw)) {
    return { title: '总结报告没有生成：汇总五路分析时没有通过格式校验。', hint: partial + next, rerun: true }
  }
  if (/第 1 步|检索|扫描/u.test(raw)) return { title: '资料检索没有完成。', hint: '请检查网络后重新开始预测。' }
  if (/【[^】]{1,20}】未能/u.test(raw)) return { title: '有一路分析没有按要求完成。', hint: '可以直接重新开始预测；多次失败请复制技术详情反馈给开发者。' }
  return { title: '这次分析没有完成。', hint: partial + '可以直接重试；多次失败请复制技术详情反馈给开发者。' }
}

export function explainError({ kind, message, hasPartial = false, canRerun = false } = {}) {
  const raw = typeof message === 'string' ? message.trim() : ''
  const base = pick(kind, raw, { hasPartial, canRerun })
  const restart = /完整退出|重新打开应用|刚更新插件/u.test(raw) && !String(base.hint || '').includes('完整退出') ? RESTART_HINT : ''
  return {
    title: base.title,
    hint: [base.hint, restart].filter(Boolean).join(''),
    detail: base.plainOnly ? '' : raw,
    rerun: Boolean(base.rerun && canRerun),
  }
}
