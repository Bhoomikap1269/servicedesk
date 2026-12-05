import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import { PriorityBadge, StatusBadge } from '../components/Badges';
import { Status, STATUS_LABEL, Ticket, TicketEvent } from '../types';

function describe(e: TicketEvent): string {
  switch (e.action) {
    case 'created':
      return 'opened the ticket';
    case 'status_changed':
      return `moved it from ${STATUS_LABEL[e.from_status!]} to ${STATUS_LABEL[e.to_status!]}`;
    case 'assigned':
      return e.note ? e.note.charAt(0).toLowerCase() + e.note.slice(1) : 'changed the assignee';
    case 'commented':
      return 'commented';
  }
}

export function TicketDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [next, setNext] = useState<Status[]>([]);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .getTicket(Number(id))
      .then((r) => {
        setTicket(r.ticket);
        setEvents(r.events);
        setNext(r.allowedNextStatuses);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(load, [load]);

  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      setNote('');
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error && !ticket) return <p className="error">{error}</p>;
  if (!ticket) return <p>Loading…</p>;

  const isStaff = user?.role === 'agent' || user?.role === 'admin';

  return (
    <div>
      <Link to="/tickets">← Back to tickets</Link>
      <div className="card">
        <div className="toolbar">
          <h1>
            #{ticket.id} {ticket.title}
          </h1>
          <div>
            <PriorityBadge priority={ticket.priority} /> <StatusBadge status={ticket.status} />
          </div>
        </div>
        <p className="meta">
          Opened by {ticket.requester_name} · Assignee: {ticket.assignee_name ?? 'unassigned'}
        </p>
        {ticket.description && <p className="description">{ticket.description}</p>}

        {isStaff && ticket.status !== 'closed' && (
          <div className="actions">
            {ticket.assignee_id !== user!.id && (
              <button onClick={() => run(() => api.assign(ticket.id, user!.id))}>Assign to me</button>
            )}
            {next.map((s) => (
              <button key={s} onClick={() => run(() => api.changeStatus(ticket.id, s, note || undefined))}>
                Move to {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        )}
      </div>

      <h2>History</h2>
      <ol className="timeline">
        {events.map((e) => (
          <li key={e.id}>
            <strong>{e.actor_name}</strong> {describe(e)}
            <span className="when"> · {new Date(e.created_at).toLocaleString()}</span>
            {e.note && e.action !== 'assigned' && <blockquote>{e.note}</blockquote>}
          </li>
        ))}
      </ol>

      {ticket.status !== 'closed' && (
        <form
          className="card"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (note.trim()) run(() => api.comment(ticket.id, note));
          }}
        >
          <label>
            Add a comment{isStaff ? ' (also used as the note on a status change)' : ''}
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
          </label>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <button type="submit" disabled={!note.trim()}>
            Comment
          </button>
        </form>
      )}
    </div>
  );
}
