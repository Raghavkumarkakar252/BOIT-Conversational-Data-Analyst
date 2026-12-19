/** Creates the sample database ahead of time: `npm run seed`. */
import { config } from '../config.ts';
import { openBankDatabase } from './connection.ts';

const started = performance.now();
const { profile } = openBankDatabase(config.dataDir, config.dataScale);
console.log(`Sample data ready in ${((performance.now() - started) / 1000).toFixed(1)}s (${config.dataDir})`);
for (const { label, rows } of profile.rowCounts) console.log(`  ${label}: ${rows.toLocaleString('en-IN')}`);
