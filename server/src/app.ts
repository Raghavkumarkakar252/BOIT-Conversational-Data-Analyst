import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import {
  askRequestSchema, DATASETS, DATE_PRESETS, demoRequestSchema, explainRequestSchema, loginRequestSchema, pinRequestSchema, registerRequestSchema, renameRequestSchema, runRequestSchema,
  type Answer, type ApiResponse, type AskResponse, type AskResult, type AuditView, type CatalogueView, type ChangeExplanation, type Conversation, type ConversationSummary,
  type DimensionId, type MeasureId, type Pin, type QueryPlan, type User,
} from '@analyst/shared';
import express, { type ErrorRequestHandler, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { z } from 'zod';
import { AnswerService, type PlannerInfo } from './answer/answerPlan.ts';
import { explainChange } from './answer/explain.ts';
import { AuditLog, type AuditRecord } from './audit/auditLog.ts';
import { CATALOGUE, EXAMPLE_QUESTIONS } from './catalogue/catalogue.ts';
import { DATE_LABELS } from './catalogue/dateRanges.ts';
import type { DataProfile } from './db/connection.ts';
import { AS_OF } from './db/schema.ts';
import { AppError } from './http/errors.ts';
import type { ResilientPlanner } from './planner/resilientPlanner.ts';
import { validatePlan } from './query/validatePlan.ts';
import { ConversationStore } from './store/conversationStore.ts';
import { PinStore } from './store/pinStore.ts';
import { UserStore, type NewSession } from './store/userStore.ts';

export interface AppDependencies {
  bankDb: DatabaseSync;
  appDb: DatabaseSync;
  profile: DataProfile;
  planner: ResilientPlanner;
  aiEnabled: boolean;
}

const WEB_DIST = fileURLToPath(new URL('../../web/dist', import.meta.url));
const SESSION_COOKIE = 'session';

const userOf = (res: Response): User => res.locals.user as User;
const sessionToken = (req: Request) => new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([\\w-]+)`).exec(req.get('cookie') ?? '')?.[1] ?? null;

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (!result.success) throw new AppError('INVALID_INPUT', result.error.issues[0]?.message ?? 'The request is not valid.');
  return result.data;
}

export function createApp({ bankDb, appDb, profile, planner, aiEnabled }: AppDependencies) {
  const users = new UserStore(appDb);
  const conversations = new ConversationStore(appDb);
  const pins = new PinStore(appDb);
  const audit = new AuditLog(appDb);
  const answers = new AnswerService(bankDb);
  const { values } = profile;
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:', 'blob:'] } } }));
  app.use((_req, res, next) => {
    res.locals.requestId = randomUUID();
    res.setHeader('x-request-id', res.locals.requestId);
    next();
  });
  app.use(express.json({ limit: '10kb' })); // After the request ID, so unreadable requests get one too.

  const send = <T>(res: Response, data: T) => {
    const body: ApiResponse<T> = { ok: true, data, requestId: res.locals.requestId };
    res.json(body);
  };

  const record = (res: Response, entry: Pick<AuditRecord, 'action' | 'outcome' | 'sql' | 'rowCount'>) => {
    const { id, role } = userOf(res);
    audit.record({ requestId: res.locals.requestId, userId: id, role, ...entry });
  };

  /** Answers a plan for the signed-in user and logs the access. */
  const answerFor = (res: Response, plan: QueryPlan, info: PlannerInfo, action: string): Answer => {
    const answer = answers.answer(plan, userOf(res).role, info);
    const { sql, params, rowCount } = answer.evidence;
    record(res, { action, outcome: 'answered', sql: `${sql}\n-- ${JSON.stringify(params)}`, rowCount });
    return answer;
  };

  const api = express.Router();
  api.use(rateLimit({
    windowMs: 60_000, limit: 60, standardHeaders: true, legacyHeaders: false,
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', 'Too many requests. Please wait a minute and try again.', 429)),
  }));

  api.get('/health', (_req, res) => send(res, { status: 'ok' }));

  // Sign-in. Cookies are SameSite=Strict and bodies must be JSON, so other sites cannot act for a signed-in user.
  const limitSignIn = rateLimit({
    windowMs: 60_000, limit: 10, standardHeaders: true, legacyHeaders: false, skipSuccessfulRequests: false,
    handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', 'Too many attempts. Please wait a minute and try again.', 429)),
  });
  const signIn = (req: Request, res: Response, { token, expiresAt, user }: NewSession) => {
    res.cookie(SESSION_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, expires: new Date(expiresAt) });
    send<User>(res, user);
  };
  api.post('/auth/register', limitSignIn, async (req, res) => {
    const { name, email, password } = parseBody(registerRequestSchema, req.body);
    signIn(req, res, await users.register(name, email, password));
  });
  api.post('/auth/login', limitSignIn, async (req, res) => {
    const { email, password } = parseBody(loginRequestSchema, req.body);
    signIn(req, res, await users.login(email, password));
  });
  api.post('/auth/demo', limitSignIn, (req, res) => {
    users.removeExpired();
    signIn(req, res, users.startDemo(parseBody(demoRequestSchema, req.body).role));
  });
  api.post('/auth/logout', (req, res) => {
    const token = sessionToken(req);
    if (token) users.logout(token);
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', secure: req.secure });
    send(res, null);
  });

  // Everything below needs a signed-in user.
  api.use((req, res, next) => {
    const token = sessionToken(req);
    const user = token && users.findBySession(token);
    if (!user) throw new AppError('UNAUTHENTICATED', 'Please sign in to continue.', 401);
    res.locals.user = user;
    next();
  });
  api.get('/auth/me', (_req, res) => send<User>(res, userOf(res)));

  const catalogue: CatalogueView = {
    asOf: AS_OF,
    aiEnabled,
    examples: EXAMPLE_QUESTIONS,
    rowCounts: profile.rowCounts,
    briefing: profile.briefing,
    datePresets: DATE_PRESETS.map((id) => ({ id, label: DATE_LABELS[id] })),
    datasets: DATASETS.map((id) => ({
      id,
      label: CATALOGUE[id].label,
      description: CATALOGUE[id].description,
      measures: Object.entries(CATALOGUE[id].measures).map(([key, m]) => ({ id: key as MeasureId, label: m.label, definition: m.definition })),
      dimensions: Object.entries(CATALOGUE[id].dimensions).map(([key, d]) => ({
        id: key as DimensionId, label: d.label, values: values[id][key as DimensionId] ?? [],
      })),
    })),
  };
  api.get('/catalogue', (_req, res) => send(res, catalogue));

  api.post('/ask', async (req, res) => {
    const { question, conversationId = null } = parseBody(askRequestSchema, req.body);
    const user = userOf(res);
    const previousPlan = conversationId ? conversations.latestPlan(user.id, conversationId) : null;
    const { outcome, planner: name, plannerMs } = await planner.plan(question, previousPlan);

    let result: AskResult;
    if (outcome.kind === 'plan') {
      const answer = answerFor(res, validatePlan(outcome.plan, values), { planner: name, plannerMs, notes: outcome.notes }, question);
      result = { kind: 'answer', answer };
    } else {
      record(res, { action: question, outcome: outcome.kind, sql: null, rowCount: null });
      result = outcome;
    }
    const saved = conversations.append(user.id, conversationId, {
      question,
      plan: result.kind === 'answer' ? result.answer.plan : null,
      reply: outcome.kind === 'plan' ? { kind: 'answer', planner: name, notes: outcome.notes } : outcome,
    });
    send<AskResponse>(res, { conversationId: saved.conversationId, message: { id: saved.messageId, question, result } });
  });

  // Runs a plan the user adjusted in the interface. It gets exactly the same validation as an AI plan.
  api.post('/run', (req, res) => {
    const body = parseBody(runRequestSchema, req.body);
    const plan = validatePlan(body.plan, values);
    if (body.messageId) conversations.updatePlan(userOf(res).id, body.messageId, plan);
    send<Answer>(res, answerFor(res, plan, { planner: 'edited', plannerMs: 0, notes: [] }, 'Adjusted an answer'));
  });

  api.post('/explain', (req, res) => {
    const plan = validatePlan(parseBody(explainRequestSchema, req.body).plan, values);
    const explanation = explainChange(bankDb, plan);
    record(res, {
      action: `Explained a change in ${explanation.measureLabel.toLowerCase()}`, outcome: 'answered',
      sql: `-- plan ${JSON.stringify(plan)}`, rowCount: explanation.drivers.length,
    });
    send<ChangeExplanation>(res, explanation);
  });

  api.get('/conversations', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 100) : '';
    send<ConversationSummary[]>(res, conversations.list(userOf(res).id, search));
  });
  api.get('/conversations/:id', (req, res) => {
    const { messages, ...summary } = conversations.get(userOf(res).id, req.params.id);
    send<Conversation>(res, {
      ...summary,
      messages: messages.map(({ id, question, plan, reply }) => ({
        id, question,
        result: reply.kind === 'answer'
          ? { kind: 'answer', answer: answerFor(res, validatePlan(plan, values), { planner: reply.planner, plannerMs: 0, notes: reply.notes }, `Reopened: ${question}`) }
          : reply,
      })),
    });
  });
  api.patch('/conversations/:id', (req, res) => {
    conversations.rename(userOf(res).id, req.params.id, parseBody(renameRequestSchema, req.body).title);
    send(res, null);
  });
  api.delete('/conversations/:id', (req, res) => {
    conversations.remove(userOf(res).id, req.params.id);
    send(res, null);
  });

  api.get('/pins', (_req, res) => {
    send<Pin[]>(res, pins.list(userOf(res).id).map(({ plan, ...pin }) => ({
      ...pin, answer: answerFor(res, validatePlan(plan, values), { planner: 'edited', plannerMs: 0, notes: [] }, `Opened on board: ${pin.title}`),
    })));
  });
  api.post('/pins', (req, res) => {
    const { title, plan, chart } = parseBody(pinRequestSchema, req.body);
    send(res, { id: pins.add(userOf(res).id, { title, chart, plan: validatePlan(plan, values) }) });
  });
  api.delete('/pins/:id', (req, res) => {
    pins.remove(userOf(res).id, req.params.id);
    send(res, null);
  });

  api.get('/audit', (_req, res) => send<AuditView>(res, audit.view(userOf(res).id)));

  api.use((_req, _res, next) => next(new AppError('NOT_FOUND', 'That address does not exist.', 404)));
  app.use('/api', api);

  if (existsSync(WEB_DIST)) {
    app.use(express.static(WEB_DIST));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: WEB_DIST }));
  }

  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    let known: AppError;
    if (error instanceof AppError) known = error;
    else if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') known = new AppError('INVALID_INPUT', 'The request could not be read.');
    else {
      console.error(JSON.stringify({ event: 'unhandled_error', requestId: res.locals.requestId, message: String(error?.stack ?? error) }));
      known = new AppError('INTERNAL', 'Something went wrong on our side. Please try again.', 500);
    }
    const body: ApiResponse<never> = { ok: false, error: { code: known.code, message: known.message }, requestId: res.locals.requestId };
    res.status(known.status).json(body);
  };
  app.use(handleError);
  return app;
}
