import { existsSync } from 'node:fs'
import { loadExperiment, preventOverwrite, writeJson } from './workflow.mjs'

if (process.argv.length !== 3 || process.argv[2] !== '--confirm') {
  console.error('Only after human review and approval, run node scripts/approve.mjs --confirm')
  process.exit(1)
}
preventOverwrite()
if (existsSync('.recording-progress.json')) {
  throw new Error('Recording is underway. Preserve the existing approval and resume recording.')
}
const { hashes } = loadExperiment()
writeJson('data/approval.json', { approvedAt: new Date().toISOString(), hashes })
console.log('Approval recorded for 30 reviewed labels. No predictions were generated.')
