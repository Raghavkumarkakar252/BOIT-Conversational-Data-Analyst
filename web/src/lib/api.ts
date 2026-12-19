import type {
  Answer, ApiResponse, AskResponse, AuditView, CatalogueView, ChangeExplanation, ChartType, Conversation, ConversationSummary, ErrorCode, Pin, QueryPlan, Role, User,
} from '@analyst/shared';

/** Carries a message that is always safe and useful to show. */
export class RequestError extends Error {
  readonly code: ErrorCode | 'OFFLINE';

  constructor(code: ErrorCode | 'OFFLINE', message: string) {
    super(message);
    this.code = code;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function request<T>(method: Method, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
  } catch {
    throw new RequestError('OFFLINE', 'The server could not be reached. Check your connection and try again.');
  }
  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;
  if (!payload) throw new RequestError('INTERNAL', 'The server sent a reply that could not be read. Please try again.');
  if (!payload.ok) throw new RequestError(payload.error.code, payload.error.message);
  return payload.data;
}

export const api = {
  me: () => request<User>('GET', '/auth/me'),
  register: (account: { name: string; email: string; password: string }) => request<User>('POST', '/auth/register', account),
  login: (account: { email: string; password: string }) => request<User>('POST', '/auth/login', account),
  demo: (role: Role) => request<User>('POST', '/auth/demo', { role }),
  logout: () => request<null>('POST', '/auth/logout'),
  catalogue: () => request<CatalogueView>('GET', '/catalogue'),
  ask: (question: string, conversationId: string | null) => request<AskResponse>('POST', '/ask', { question, conversationId }),
  run: (plan: QueryPlan, messageId: string | null) => request<Answer>('POST', '/run', { plan, messageId }),
  explain: (plan: QueryPlan) => request<ChangeExplanation>('POST', '/explain', { plan }),
  conversations: (search: string) => request<ConversationSummary[]>('GET', `/conversations?search=${encodeURIComponent(search)}`),
  conversation: (id: string) => request<Conversation>('GET', `/conversations/${id}`),
  renameConversation: (id: string, title: string) => request<null>('PATCH', `/conversations/${id}`, { title }),
  deleteConversation: (id: string) => request<null>('DELETE', `/conversations/${id}`),
  pins: () => request<Pin[]>('GET', '/pins'),
  pin: (title: string, plan: QueryPlan, chart: ChartType) => request<{ id: string }>('POST', '/pins', { title, plan, chart }),
  unpin: (id: string) => request<null>('DELETE', `/pins/${id}`),
  audit: () => request<AuditView>('GET', '/audit'),
};

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong. Please try again.');
