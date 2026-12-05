# API reference

Base path: `/api`. All bodies are JSON. Authenticated routes need `Authorization: Bearer <token>`.

## Errors

Every error has the same shape:

```json
{ "error": "Human-readable message", "details": "optional, depends on the error" }
```

| Status | When |
|---|---|
| 400 | Validation failed. `details` is a list of `{ path, message }` |
| 401 | Missing, invalid, or expired token, or wrong login |
| 403 | Signed in, but your role can't do this |
| 404 | Not found, or a ticket you aren't allowed to see |
| 409 | Conflict: duplicate email, illegal status move (`details.allowed` lists valid moves), closed ticket |
| 422 | Assignee isn't an agent or admin |

## Auth

### `POST /api/auth/register`
Body: `{ email, name, password }` (password 8 to 128 chars). Creates a **requester**.
`201` → `{ user, token }`

### `POST /api/auth/login`
Body: `{ email, password }`
`200` → `{ user, token }`

### `GET /api/auth/me` 🔒
`200` → `{ user }`

## Tickets 🔒

### `GET /api/tickets`
Query: `status` (open, in_progress, resolved, closed), `priority` (low, medium, high), `mine=assigned`, `page` (default 1), `pageSize` (1 to 100, default 20).
Requesters only get their own tickets.
`200` → `{ items: Ticket[], total, page, pageSize }`

### `POST /api/tickets`
Body: `{ title, description?, priority? }` (priority: low, medium, high. Default medium)
`201` with `Location` header → `Ticket`

### `GET /api/tickets/:id`
`200` → `{ ticket, events: TicketEvent[], allowedNextStatuses: Status[] }`
`allowedNextStatuses` is empty for requesters.

### `PATCH /api/tickets/:id/status` (agent, admin)
Body: `{ status, note? }`
`200` → `Ticket` · `409` if the move isn't allowed

### `PATCH /api/tickets/:id/assign` (agent, admin)
Body: `{ assigneeId: number | null }` (`null` unassigns)
`200` → `Ticket`

### `POST /api/tickets/:id/comments`
Body: `{ note }`
`201` → `{ events: TicketEvent[] }`

## Users 🔒 (admin)

### `GET /api/users`
`200` → `{ items: User[] }`

### `PATCH /api/users/:id/role`
Body: `{ role }` (requester, agent, admin)
`200` → `User` · `409` if an admin tries to demote themselves

## Health (no auth)

- `GET /health` → `{ status: "ok" }` (process is up)
- `GET /health/ready` → `{ status: "ready" }` or `503` (database reachable)

## Shapes

```ts
User        { id, email, name, role, created_at }
Ticket      { id, title, description, priority, status, requester_id, requester_name,
              assignee_id, assignee_name, created_at, updated_at }
TicketEvent { id, ticket_id, actor_id, actor_name, action, from_status, to_status, note, created_at }
              // action: created | status_changed | assigned | commented
```

## Example

```bash
TOKEN=$(curl -s -X POST localhost:4000/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"agent@example.com","password":"Password123!"}' | jq -r .token)

curl -s -X PATCH localhost:4000/api/tickets/1/status \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"status":"in_progress","note":"Looking into it"}'
```
