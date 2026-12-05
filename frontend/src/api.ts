import type { Priority, Status, Ticket, TicketEvent, User } from './types';

// Empty in dev (Vite proxies /api). Set VITE_API_URL at build time for a separate API host.
const BASE = import.meta.env.VITE_API_URL ?? '';
const TOKEN_KEY = 'servicedesk.token';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const tokenStore = {
  get: () => {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set: (t: string | null) => {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* storage unavailable, token lives in memory only */
    }
  },
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = tokenStore.get();
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) tokenStore.set(null);
    throw new ApiError(res.status, body?.error ?? `Request failed (${res.status})`, body?.details);
  }
  return body as T;
}

type AuthResponse = { user: User; token: string };

export const api = {
  login: (email: string, password: string) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),
  register: (email: string, name: string, password: string) =>
    request<AuthResponse>('/api/auth/register', { method: 'POST', body: JSON.stringify({ email, name, password }) }),
  me: () => request<{ user: User }>('/api/auth/me'),

  listTickets: (params: { status?: Status | ''; priority?: Priority | ''; page?: number; mine?: boolean }) => {
    const q = new URLSearchParams();
    if (params.status) q.set('status', params.status);
    if (params.priority) q.set('priority', params.priority);
    if (params.page) q.set('page', String(params.page));
    if (params.mine) q.set('mine', 'assigned');
    return request<{ items: Ticket[]; total: number; page: number; pageSize: number }>(`/api/tickets?${q}`);
  },
  getTicket: (id: number) =>
    request<{ ticket: Ticket; events: TicketEvent[]; allowedNextStatuses: Status[] }>(`/api/tickets/${id}`),
  createTicket: (data: { title: string; description: string; priority: Priority }) =>
    request<Ticket>('/api/tickets', { method: 'POST', body: JSON.stringify(data) }),
  changeStatus: (id: number, status: Status, note?: string) =>
    request<Ticket>(`/api/tickets/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status, note }) }),
  assign: (id: number, assigneeId: number | null) =>
    request<Ticket>(`/api/tickets/${id}/assign`, { method: 'PATCH', body: JSON.stringify({ assigneeId }) }),
  comment: (id: number, note: string) =>
    request<{ events: TicketEvent[] }>(`/api/tickets/${id}/comments`, { method: 'POST', body: JSON.stringify({ note }) }),

  listUsers: () => request<{ items: User[] }>('/api/users'),
  changeRole: (id: number, role: User['role']) =>
    request<User>(`/api/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
};
