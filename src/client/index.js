import { PLUGIN_NAME, PANEL_ID, PANEL_KEY, PANEL_TITLE } from '../shared/contract.js'
import { createPanel } from './panel/index.js'
import { createPredictionSession } from './panel/session-controller.js'

window.__ModuleLoader__.load({
  id: PLUGIN_NAME,
  factory(require) {
    const React = require('react')
    const { PanelIcon, EventPredictPanel } = createPanel(React)
    return {
      inject: ['slots', 'sessions'],
      apply(ctx) {
        const session = createPredictionSession(ctx.sessions)
        ctx.effect?.(() => () => session.dispose())

        const LivePanel = props => React.createElement(EventPredictPanel, { ...props, session })
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: PANEL_ID, order: 15, label: PANEL_TITLE,
        }, PanelIcon))
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: PANEL_KEY }, LivePanel))
      },
    }
  },
})
