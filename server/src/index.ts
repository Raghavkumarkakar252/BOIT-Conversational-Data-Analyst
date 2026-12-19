import { join } from 'node:path';
import { createApp } from './app.ts';
import { config } from './config.ts';
import { openBankDatabase } from './db/connection.ts';
import { ClaudePlanner } from './planner/claudePlanner.ts';
import { ResilientPlanner } from './planner/resilientPlanner.ts';
import { RulePlanner } from './planner/rulePlanner.ts';
import { openAppDatabase } from './store/appDatabase.ts';

const { db: bankDb, profile } = openBankDatabase(config.dataDir, config.dataScale);
const { values } = profile;
const ai = config.anthropicApiKey
  ? new ClaudePlanner({ apiKey: config.anthropicApiKey, model: config.anthropicModel, values })
  : null;
const planner = new ResilientPlanner({ rules: new RulePlanner(values), ai, dailyLimit: config.dailyAiLimit });
const appDb = openAppDatabase(join(config.appDataDir, 'app.db'));

createApp({ bankDb, appDb, profile, planner, aiEnabled: ai !== null }).listen(config.port, () => {
  console.log(`Server ready on http://localhost:${config.port} (planner: ${ai ? config.anthropicModel : 'rules'})`);
});
