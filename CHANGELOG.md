# Changelog

## 1.2.0

- `promote.js` script to set a user's role from the command line, for creating the first admin in an environment
- Deployment guide updated with what the real AWS deploy needed: OIDC immutable `sub` claims, all ALB zones enabled, CloudFront routing for `/api`, SPA routing with a CloudFront Function
- README: live demo link, screenshots, deploy notes

## 1.1.0

- Filter the ticket list by priority, on its own or with status (REQ-06)

## 1.0.0

- Auth: register, login, JWT, `/me` (REQ-01, REQ-02)
- Role-based access with a single permission map, plus row-level access for requesters (REQ-03, REQ-06)
- Tickets: create, list with filters and pagination, detail with history (REQ-04, REQ-06)
- Status workflow with 409 on illegal moves, row locking on updates (REQ-05)
- Append-only ticket event log (REQ-07)
- Admin user management and assignment rules (REQ-08)
- Health and readiness endpoints (REQ-09)
- React front end: login/register, ticket list, ticket detail with actions, user admin
- Unit, integration, and front-end tests
- Docker images, docker compose, GitHub Actions CI and AWS deploy (REQ-10)
