import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Answer, ApiResponse, AskResponse, AuditView, Conversation, ConversationSummary, Pin, Role, User } from '@analyst/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { ResilientPlanner } from '../src/planner/resilientPlanner.ts';
import { RulePlanner } from '../src/planner/rulePlanner.ts';
import type { QueryPlanner } from '../src/planner/types.ts';
import { openAppDatabase } from '../src/store/appDatabase.ts';
import { UserStore } from '../src/store/userStore.ts';
import { db, plan, profile, values } from './fixtures.ts';

const appDb = openAppDatabase(':memory:');
const users = new UserStore(appDb);
const brokenAi: QueryPlanner = { name: 'claude', plan: () => Promise.reject(new Error('AI is down')) };
const TOP_CUSTOMERS = 'Show the top five customers by transaction value';
let server: Server;

beforeAll(async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const planner = new ResilientPlanner({ rules: new RulePlanner(values), ai: brokenAi, dailyLimit: 10 });
  server = createApp({ bankDb: db, appDb, profile, planner, aiEnabled: true }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
});
afterAll(() => void server.close());

/** A client with its own signed-in user. */
function client(cookie: string) {
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api${path}`, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: response.status, cookie: response.headers.get('set-cookie') ?? '', body: (await response.json()) as ApiResponse<T> };
  };
  const ok = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const result = await call<T>(method, path, body);
    if (!result.body.ok) throw new Error(`${path}: ${result.body.error.message}`);
    return result.body.data;
  };
  return { call, ok };
}
const demo = (role: Role = 'analyst') => client(`session=${users.startDemo(role).token}`);
const answerOf = (response: AskResponse): Answer => {
  if (response.message.result.kind !== 'answer') throw new Error('expected an answer');
  return response.message.result.answer;
};

describe('accounts', () => {
  it('registers as an analyst, stores no readable secrets, and signs in and out', async () => {
    const account = { name: 'Asha', email: 'Asha@Example.com', password: 'correct horse battery' };
    const registered = await client('').call<User>('POST', '/auth/register', account);
    expect(registered.body).toMatchObject({ ok: true, data: { email: 'asha@example.com', role: 'analyst' } });
    expect(registered.cookie).toMatch(/HttpOnly.*SameSite=Strict/i);

    const token = /session=([\w-]+)/.exec(registered.cookie)![1]!;
    const stored = JSON.stringify([appDb.prepare('SELECT * FROM users').all(), appDb.prepare('SELECT * FROM sessions').all()]);
    expect(stored).not.toContain(account.password);
    expect(stored).not.toContain(token);

    expect((await client('').call('POST', '/auth/register', account)).status).toBe(409);
    expect((await client('').call('POST', '/auth/login', { email: account.email, password: 'wrong password' })).status).toBe(401);
    const asha = client(`session=${token}`);
    await asha.ok('POST', '/auth/logout');
    expect((await asha.call('GET', '/auth/me')).status).toBe(401);
  });

  it('refuses a role chosen by the person signing up, and any request without a session', async () => {
    const sneaky = { name: 'Eve', email: 'eve@example.com', password: 'long enough password', role: 'manager' };
    expect((await client('').call('POST', '/auth/register', sneaky)).status).toBe(400);
    for (const path of ['/catalogue', '/conversations', '/pins', '/audit']) expect((await client('').call('GET', path)).status).toBe(401);
  });

  it('removes expired demo accounts with everything they created', async () => {
    const guest = users.startDemo('analyst');
    await client(`session=${guest.token}`).ok('POST', '/ask', { question: 'Complaints by category' });
    appDb.prepare("UPDATE sessions SET expires_at = '2000-01-01' WHERE user_id = ?").run(guest.user.id);
    users.removeExpired();
    expect(appDb.prepare('SELECT COUNT(*) n FROM conversations WHERE user_id = ?').get(guest.user.id)!.n).toBe(0);
  });
});

describe('conversations', () => {
  it('remembers context on the server, so a follow-up refines the saved plan', async () => {
    const user = demo();
    const first = await user.ok<AskResponse>('POST', '/ask', { question: 'Which branches have the highest rejection rate?' });
    expect(answerOf(first).evidence.planner).toBe('rules'); // The AI is down in this test.
    const second = await user.ok<AskResponse>('POST', '/ask', { question: 'now only SME', conversationId: first.conversationId });
    expect(answerOf(second).plan).toMatchObject({ measure: 'rejection_rate', dimensions: ['branch'], filters: [{ dimension: 'segment', values: ['SME'] }] });

    const reopened = await user.ok<Conversation>('GET', `/conversations/${first.conversationId}`);
    expect(reopened.messages.map((message) => message.question)).toEqual(['Which branches have the highest rejection rate?', 'now only SME']);
  });

  it('finds conversations by any question in them, including other word forms', async () => {
    const user = demo();
    await user.ok('POST', '/ask', { question: 'Complaints by category' });
    await user.ok('POST', '/ask', { question: 'Overdue rate by loan product' });
    const search = async (text: string) => (await user.ok<ConversationSummary[]>('GET', `/conversations?search=${encodeURIComponent(text)}`)).map((c) => c.title);
    expect(await search('complaint')).toEqual(['Complaints by category']);
    expect(await search('"; DROP TABLE users; --')).toEqual([]);
  });

  it('never shows or changes another user\'s work', async () => {
    const owner = demo();
    const stranger = demo('manager');
    const { conversationId, message } = await owner.ok<AskResponse>('POST', '/ask', { question: 'Complaints by category' });
    const { id: pinId } = await owner.ok<{ id: string }>('POST', '/pins', { title: 'Mine', chart: 'bar', plan: plan({ dimensions: ['branch'] }) });

    expect(await stranger.ok('GET', '/conversations')).toEqual([]);
    expect(await stranger.ok('GET', '/pins')).toEqual([]);
    const attempts: [string, string, unknown?][] = [
      ['GET', `/conversations/${conversationId}`], ['DELETE', `/conversations/${conversationId}`],
      ['PATCH', `/conversations/${conversationId}`, { title: 'Taken' }], ['POST', '/ask', { question: 'now only SME', conversationId }],
      ['POST', '/run', { plan: plan(), messageId: message.id }], ['DELETE', `/pins/${pinId}`],
    ];
    for (const [method, path, body] of attempts) expect((await stranger.call(method, path, body)).status, `${method} ${path}`).toBe(404);
    expect(await owner.ok<Pin[]>('GET', '/pins')).toHaveLength(1);
  });

  it('saves no customer names, even for a manager who saw them', async () => {
    const answer = answerOf(await demo('manager').ok<AskResponse>('POST', '/ask', { question: TOP_CUSTOMERS }));
    const name = answer.rows[0]!.label.split(' (')[0]!;
    expect(name).not.toContain('•');
    for (const table of ['messages', 'conversations', 'audit_log']) expect(JSON.stringify(appDb.prepare(`SELECT * FROM ${table}`).all())).not.toContain(name);
  });

  it('does not let an analyst receive a manager\'s cached answer', async () => {
    await demo('manager').ok('POST', '/ask', { question: TOP_CUSTOMERS });
    const answer = answerOf(await demo('analyst').ok<AskResponse>('POST', '/ask', { question: TOP_CUSTOMERS }));
    expect(answer.rows.every((row) => row.label.includes('•••'))).toBe(true);
  });
});

describe('errors and audit', () => {
  it('returns structured errors without leaking internals', async () => {
    const cases: [string, unknown, string][] = [
      ['/ask', { question: 'x' }, 'INVALID_INPUT'],
      ['/ask', '{not json', 'INVALID_INPUT'],
      ['/run', { plan: { ...plan(), filters: [{ dimension: 'segment', values: ['Martians'] }] } }, 'INVALID_PLAN'],
    ];
    for (const [path, input, code] of cases) {
      const { status, body } = await demo().call('POST', path, input);
      expect(status).toBe(400);
      expect(body).toMatchObject({ ok: false, error: { code }, requestId: expect.any(String) });
      expect(JSON.stringify(body)).not.toMatch(/\.ts|node_modules|SELECT/);
    }
  });

  it('keeps an append-only audit log, private to each user, that reveals tampering', async () => {
    const user = demo();
    await user.ok('POST', '/ask', { question: 'Complaints by category' });
    expect(await user.ok<AuditView>('GET', '/audit')).toMatchObject({ intact: true, entries: [{ outcome: 'answered' }] });
    expect((await demo().ok<AuditView>('GET', '/audit')).entries).toEqual([]);

    expect(() => appDb.exec("UPDATE audit_log SET action = 'edited'")).toThrow(/append-only/);
    expect(() => appDb.exec('DELETE FROM audit_log')).toThrow(/append-only/);
    appDb.exec("DROP TRIGGER audit_log_no_update; UPDATE audit_log SET action = 'edited' WHERE seq = 1");
    expect((await user.ok<AuditView>('GET', '/audit')).intact).toBe(false);
  });
});
