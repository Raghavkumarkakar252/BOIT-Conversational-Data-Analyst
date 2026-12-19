import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const env = z
  .object({
    ANTHROPIC_API_KEY: z.string().optional(),
    ANTHROPIC_MODEL: z.string().min(1).default('claude-opus-5-5'),
    DAILY_AI_LIMIT: z.coerce.number().int().min(0).default(300),
    PORT: z.coerce.number().int().default(3001),
    DATA_DIR: z.string().default(fileURLToPath(new URL('../data', import.meta.url))),
    APP_DATA_DIR: z.string().optional(),
    DATA_SCALE: z.coerce.number().min(1).max(50).default(4),
  })
  .parse(process.env);

export const config = {
  anthropicApiKey: env.ANTHROPIC_API_KEY?.trim() || null,
  anthropicModel: env.ANTHROPIC_MODEL,
  dailyAiLimit: env.DAILY_AI_LIMIT,
  port: env.PORT,
  dataDir: env.DATA_DIR,
  /** Accounts and conversations. Point this at a persistent disk when hosting. */
  appDataDir: env.APP_DATA_DIR || env.DATA_DIR,
  dataScale: env.DATA_SCALE,
};
