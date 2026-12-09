import { spawnSync } from 'node:child_process'
import { accessSync, constants } from 'node:fs'

const suites = [
  'public-sources.test.mjs',
  'fact-review.test.mjs',
  'public-research-ui.test.mjs',
  'public-scan-flow.test.mjs',
  'result-arguments.test.mjs',
  'contract-gross-profit.test.mjs',
  'horizon.test.mjs',
  'review.test.mjs',
  'browser-history.test.mjs',
  'host-scan.test.mjs',
  'host-industry-map.test.mjs',
  'industry-map-view.test.mjs',
  'host-result.test.mjs',
  'host-review-ticket.test.mjs',
  'host-review-retries.test.mjs',
  'logic-review.test.mjs',
  'exposure-statement.test.mjs',
  'operating-inference.test.mjs',
  'client-session.test.mjs',
  'client-ui.test.mjs',
  'multi-agent.test.mjs',
  'market-returns.test.mjs',
  'market-cases.test.mjs',
  'market-view.test.mjs',
  'bundle.test.mjs',
  'integration.test.mjs',
  'host.test.mjs',
  'client.test.mjs',
  'v060.test.mjs',
  'price-claims.test.mjs',
  'error-copy.test.mjs',
  'metric-labels.test.mjs',
]

const directory = new URL('.', import.meta.url)
// Node 22 can skip an unmatched path when other test files exist.
for (const suite of suites) accessSync(new URL(suite, directory), constants.R_OK)

const run = spawnSync(process.execPath, ['--test', ...suites], {
  cwd: directory,
  stdio: 'inherit',
})
if (run.error) throw run.error
if (run.status === 0) {
  console.log('✓ all green')
} else {
  process.exitCode = run.status ?? 1
}
