import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './auth';
import { NewTicketForm } from './pages/Tickets';

function mockFetch(routes: Record<string, (init?: RequestInit) => { status: number; body: unknown }>) {
  return vi.fn(async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.split('?')[0]}`;
    const handler = routes[key];
    if (!handler) throw new Error(`Unmocked request: ${key}`);
    const { status, body } = handler(init);
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  });
}

function renderApp(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('login flow', () => {
  it('sends signed-out users to the login page', async () => {
    vi.stubGlobal('fetch', mockFetch({}));
    renderApp('/tickets');
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows the API error on bad credentials', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch({ 'POST /api/auth/login': () => ({ status: 401, body: { error: 'Invalid email or password' } }) }),
    );
    renderApp('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });

  it('logs in, stores the token, and lists tickets', async () => {
    const fetchMock = mockFetch({
      'POST /api/auth/login': () => ({
        status: 200,
        body: { token: 'tok123', user: { id: 1, email: 'a@b.com', name: 'Avery', role: 'agent' } },
      }),
      'GET /api/tickets': () => ({
        status: 200,
        body: {
          total: 1,
          page: 1,
          pageSize: 20,
          items: [
            {
              id: 9, title: 'VPN drops', description: '', priority: 'high', status: 'open',
              requester_id: 2, requester_name: 'Riley', assignee_id: null, assignee_name: null,
              created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z',
            },
          ],
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    renderApp('/login');
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.com');
    await userEvent.type(screen.getByLabelText('Password'), 'Password123!');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('link', { name: 'VPN drops' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'All tickets' })).toBeInTheDocument(); // agent view
    expect(localStorage.getItem('servicedesk.token')).toBe('tok123');

    const ticketsCall = fetchMock.mock.calls.find(([url]) => String(url).startsWith('/api/tickets'));
    expect((ticketsCall![1]!.headers as Record<string, string>).Authorization).toBe('Bearer tok123');
  });
});

describe('NewTicketForm', () => {
  it('posts the form and reports the created ticket', async () => {
    const fetchMock = mockFetch({
      'POST /api/tickets': (init) => ({ status: 201, body: { id: 5, ...JSON.parse(String(init!.body)) } }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const onCreated = vi.fn();
    render(<NewTicketForm onCreated={onCreated} />);

    await userEvent.type(screen.getByLabelText('Title'), 'Laptop will not boot');
    await userEvent.selectOptions(screen.getByLabelText('Priority'), 'high');
    await userEvent.click(screen.getByRole('button', { name: 'Submit ticket' }));

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(onCreated.mock.calls[0][0]).toMatchObject({ id: 5, title: 'Laptop will not boot', priority: 'high' });
  });
});
