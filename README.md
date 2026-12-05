# ServiceDesk

A full-stack service request tracker. People submit tickets, agents pick them up and move them through a workflow, and every change lands in an audit trail.

I built it to practice the whole path a feature takes: requirement, design, code, tests, container, pipeline, deploy. The app is small on purpose. The parts around it are the point.

**Stack:** React + TypeScript (Vite) · Node.js + Express + TypeScript · PostgreSQL · Docker · GitHub Actions · AWS (ECR, ECS Fargate, RDS, S3, CloudFront)

![CI](https://github.com/Bhoomikap1269/servicedesk/actions/workflows/ci.yml/badge.svg)

**Live demo:** https://d2yv8d7jf3ggmc.cloudfront.net (register to try it as a requester; I take it down between demos to save cost, so it may be offline)

| Ticket list | Ticket detail with history |
|---|---|
| ![Ticket list](docs/screenshots/tickets.png) | ![Ticket detail](docs/screenshots/ticket-detail.png) |

## What it does

| Role | Can do |
|---|---|
| **Requester** | Register, submit tickets, see and comment on their own tickets only |
| **Agent** | See every ticket, assign tickets, move them through the workflow |
| **Admin** | Everything an agent can do, plus manage user roles |

Ticket workflow (anything else returns `409` with the allowed moves):

```
open ──► in_progress ──► resolved ──► closed
  │          │  ▲            │
  │          ▼  └────────────┘ (reopen)
  │        open (hand back)
  └──► closed (duplicate / won't fix)
```

## Design choices worth calling out

- **Role-based access lives in one table.** `backend/src/domain/roles.ts` maps permissions to roles. Routes ask `authorize('ticket:assign')`, never `role === 'admin'`. Changing who can do what is a one-line edit with a test next to it.
- **Row-level access too.** Requesters get `404`, not `403`, for tickets that aren't theirs, so they can't probe which IDs exist.
- **The workflow is a state machine** in `domain/status.ts`, unit tested on every allowed and blocked move.
- **Audit trail by design.** Each change writes a row to `ticket_events` in the same transaction as the update. Status changes lock the ticket row (`SELECT … FOR UPDATE`) so two agents can't race each other.
- **Interfaces are documented.** Every endpoint, request shape, and error code is in [docs/api.md](docs/api.md). Input is validated with Zod and bad input comes back as `400` with field-level details.
- **Migrations are plain SQL**, applied in order, tracked in `schema_migrations`, and guarded by an advisory lock so two containers starting together don't collide.

## Run it locally

**With Docker (whole stack):**

```bash
docker compose up --build
docker compose exec api node dist/db/seed.js   # demo users
```

Open http://localhost:3000 and sign in as `admin@example.com`, `agent@example.com` or `requester@example.com` with `Password123!`.

**Without Docker (for development):**

```bash
# needs a local Postgres 16
cd backend
cp .env.example .env
npm install
npm run migrate && npm run seed
npm run dev            # API on :4000

cd ../frontend
npm install
npm run dev            # web on :5173, proxies /api to :4000
```

## Tests

```bash
cd backend
npm test                     # unit: permissions, workflow, JWT, middleware
npm run test:integration     # API against a real Postgres (set DATABASE_URL to a throwaway DB)

cd ../frontend
npm test                     # React Testing Library: login flow, ticket form
```

| Suite | What it covers | Count |
|---|---|---|
| Backend unit | Role permissions, status transitions, JWT tampering/expiry, auth middleware | 23 |
| Backend integration | Every endpoint end to end against Postgres: auth, row-level access, workflow, audit order, filters, pagination, admin rules | 15 |
| Frontend | Redirect when signed out, error display, login + token handling, ticket form | 4 |

## CI/CD

- **`ci.yml`** runs on every PR and push to `main`: typecheck, unit tests, integration tests against a Postgres service container, production builds, and Docker image builds. PRs can't merge red.
- **`deploy.yml`** runs after CI passes on `main`. It pushes the API image to ECR, rolls it out to ECS Fargate and waits for the service to be healthy, then ships the web build to S3 and invalidates CloudFront. It finishes with a smoke test on `/health/ready`. AWS access uses GitHub OIDC, so no AWS keys are stored in the repo.

Setup steps for the AWS side are in [docs/deployment-aws.md](docs/deployment-aws.md).

### Things I ran into deploying it

- **OIDC login refused.** The first deploy failed with `Not authorized to perform sts:AssumeRoleWithWebIdentity`. GitHub switched new repositories to an immutable `sub` claim format in 2026 that includes owner and repo IDs, and my trust policy only matched the old name-based format. I changed the condition to accept both, still pinned to my account ID, this repo, and the `production` environment.
- **Slow first rollout.** ECS kept replacing tasks with "Target is in an Availability Zone that is not enabled for the load balancer." The service spread tasks across every default subnet, but the ALB only had two zones enabled. Enabling all zones fixed it.
- **HTTPS page, HTTP API.** The front end on CloudFront is HTTPS and the ALB is HTTP, so browsers would block the calls. Routing `/api/*` through CloudFront to the ALB put everything on one HTTPS origin and made CORS a non-issue.
- **SPA routes vs. API errors.** I used a CloudFront Function to send extension-less paths to `index.html` instead of custom error pages, because error pages would also swallow the API's real 404s.

## Traceability

Requirements are numbered in [docs/requirements.md](docs/requirements.md). Each one points to the code that implements it and the tests that prove it, and PRs reference the requirement they touch (see the PR template). Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Project layout

```
backend/
  migrations/          plain SQL, applied in order
  src/
    domain/            roles + permissions, status workflow (no I/O, easy to unit test)
    middleware/        authenticate, authorize, error handler
    repositories/      all SQL lives here
    routes/            HTTP layer: validate, authorize, call repositories
  tests/unit, tests/integration
frontend/
  src/api.ts           typed API client
  src/auth.tsx         auth context
  src/pages/           Login, Tickets, TicketDetail, Users
docs/                  requirements + traceability, API reference, AWS deployment
.github/workflows/     ci.yml, deploy.yml
```
