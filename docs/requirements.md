# Requirements and traceability

Each requirement maps to the code that implements it and the tests that verify it. PRs name the requirement they touch.

| ID | Requirement | Implemented in | Verified by |
|---|---|---|---|
| REQ-01 | Anyone can register. New accounts are always requesters. Emails are unique and case-insensitive. Passwords are at least 8 characters and stored only as bcrypt hashes. | `routes/auth.ts`, `auth/password.ts`, `migrations/001_init.sql` | integration: *registers a requester…*, *rejects duplicate emails and weak passwords*; unit: *password hashing* |
| REQ-02 | Users sign in with email and password and get a JWT. Tokens expire. Forged, expired, or malformed tokens are rejected. Login errors don't reveal which emails exist. | `routes/auth.ts`, `auth/jwt.ts`, `middleware/auth.ts` | unit: *jwt* suite; integration: *gives the same error for unknown email and wrong password* |
| REQ-03 | Access is role-based (requester, agent, admin) through one permission map. Missing token is 401, wrong role is 403. | `domain/roles.ts`, `middleware/auth.ts` | unit: *role permissions*, *authenticate + authorize middleware* |
| REQ-04 | Any signed-in user can open a ticket with a title (3 to 200 chars), optional description, and priority (low, medium, high). Bad input returns 400 with field-level details. | `routes/tickets.ts` (POST) | integration: *creates a ticket…*, *validates input* |
| REQ-05 | Tickets follow a fixed workflow. Only agents and admins move status. Illegal moves return 409 with the allowed next states. | `domain/status.ts`, `routes/tickets.ts` (PATCH status) | unit: *status workflow*; integration: *rejects illegal status moves…*, *blocks requesters from changing status…* |
| REQ-06 | Requesters see only their own tickets (404 for others). Agents and admins see all. Lists filter by status, priority, "assigned to me", and paginate. | `routes/tickets.ts` (`loadVisibleTicket`, GET list), `repositories/tickets.ts` | integration: *hides other people's tickets…*, *filters and paginates*, *filters by priority…* |
| REQ-07 | Every create, status change, assignment, and comment is written to an append-only event log in the same transaction, and shown in order on the ticket. | `repositories/tickets.ts` (`addEvent`), `migrations/001_init.sql` (`ticket_events`) | integration: *runs the full workflow and keeps an ordered audit trail* |
| REQ-08 | Admins list users and change roles. Admins can't demote themselves. Tickets can only be assigned to agents or admins. | `routes/users.ts`, `routes/tickets.ts` (PATCH assign) | integration: *lets admins promote users…*, *stops an admin from demoting themselves*, *only assigns to agents or admins* |
| REQ-09 | The service exposes liveness (`/health`) and readiness (`/health/ready`, checks the DB) for load balancers and deploy smoke tests. | `app.ts` | integration: *reports ready when the database is reachable*; deploy smoke test |
| REQ-10 | Every change runs typecheck, unit and integration tests, and builds before merge. Merges to main deploy automatically and stop if the new version isn't healthy. | `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` | GitHub Actions run history |

## Non-functional

- **Security:** helmet headers, CORS allow-list, JSON body size limit, parameterized SQL only, secrets from environment (AWS Secrets Manager in production), container runs as non-root, no AWS keys in the repo (OIDC).
- **Reliability:** graceful shutdown on SIGTERM, row locks on concurrent updates, migrations guarded by an advisory lock, ECS waits for stability before a deploy is marked done.
- **Maintainability:** domain rules have no I/O and are unit tested. SQL lives only in repositories. One error handler shapes every error response.
