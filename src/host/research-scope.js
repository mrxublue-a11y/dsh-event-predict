export const name = 'event-predict-research-scope'
export const inject = ['tools']

// Keep this preset entry independent of prediction implementations. An active
// preset can then keep its tool policy when the Host replaces a prediction tool.
export function apply(ctx) {
  ctx.tools.restrict({ allow: ['event_predict_scan', 'event_predict_result', 'event_predict_perspective'] })
}
