# Deploying to AWS

```
             ┌──────────────┐         ┌──────────────────────┐
 browser ───►│  CloudFront  │──S3────►│ React build (static) │
     │       └──────────────┘         └──────────────────────┘
     │       ┌──────────────┐         ┌──────────────────────┐        ┌───────────────┐
     └──────►│     ALB      │────────►│ ECS Fargate: API     │───────►│ RDS Postgres  │
             └──────────────┘         │ (image from ECR)     │        │ (private)     │
                                      └──────────────────────┘        └───────────────┘
 GitHub Actions ──OIDC──► IAM role ──► push to ECR, update ECS, sync S3, invalidate CloudFront
```

The deploy workflow skips itself until you finish this setup and set `AWS_DEPLOY_ENABLED=true`. Everything here fits in a small free-tier-friendly footprint (one `db.t4g.micro`, one Fargate task at 0.25 vCPU / 0.5 GB). **Tear it down when you're done demoing** so it doesn't bill you.

## One-time setup

Region below is `us-east-1`. Replace `<ACCOUNT_ID>` and `<you>`.

### 1. Database (RDS)
Create a PostgreSQL 16 instance, `db.t4g.micro`, in private subnets, not publicly accessible. Database name `servicedesk`. Note the endpoint.

### 2. Secrets
Store two secrets in Secrets Manager:
- `servicedesk/DATABASE_URL` → `postgres://USER:PASS@<rds-endpoint>:5432/servicedesk`
- `servicedesk/JWT_SECRET` → output of `openssl rand -hex 32`

### 3. Container registry
```bash
aws ecr create-repository --repository-name servicedesk-api
```

### 4. ECS
- Cluster: `servicedesk` (Fargate).
- Task execution role with `AmazonECSTaskExecutionRolePolicy`, plus an inline policy allowing `secretsmanager:GetSecretValue` on `secret:servicedesk/*` and `logs:CreateLogGroup` (the console turns on log-group auto-creation, and the managed policy doesn't include it).
- Task definition family `servicedesk-api`, one container named `api`, port 4000, 0.25 vCPU / 0.5 GB, Linux/X86_64. Env: `NODE_ENV=production`, `DB_SSL=true`, `RUN_MIGRATIONS_ON_START=true`, `PORT=4000`. `DATABASE_URL` and `JWT_SECRET` come from Secrets Manager (`ValueFrom` with the full secret ARN).
- Service `servicedesk-api`, public IP on (so tasks can pull from ECR without a NAT gateway), circuit breaker with rollback on. Create it with **0 desired tasks**: the image doesn't exist until the first pipeline run, and `deploy.yml` sets `desired-count: 1`.
- Application Load Balancer, target group of type **IP** on port 4000, health check path `/health/ready`.
- **Enable every Availability Zone on the ALB** that the service's subnets cover. Otherwise a task placed in a missing zone shows "Target is in an Availability Zone that is not enabled for the load balancer", fails its health check, and gets replaced until one happens to land in an enabled zone.
- Security groups: internet → ALB on 80, ALB SG → ECS SG on 4000, ECS SG → RDS SG on 5432. Nothing else. Remove the "my IP" rule RDS adds to its group.

### 5. Front end and routing (one HTTPS domain)
- S3 bucket with public access blocked. CloudFront distribution with Origin Access Control to the bucket, default root object `index.html`.
- Second origin: the ALB over HTTP. Behaviors `/api/*` and `/health*` go to the ALB with `CachingDisabled`, `AllViewerExceptHostHeader`, and all HTTP methods allowed. This is required, not optional: the site is served over HTTPS, and browsers block an HTTPS page from calling a plain-HTTP API. It also makes the app and API same-origin, so CORS never comes into play.
- Client-side routes (`/tickets/5`) use a CloudFront Function on the default behavior's viewer request that rewrites any path without a file extension to `/index.html`. Don't use custom error pages for this: they apply to every behavior and would turn the API's real 403/404 responses into the home page.

### 6. GitHub → AWS without keys (OIDC)
Create the OIDC provider `token.actions.githubusercontent.com` (audience `sts.amazonaws.com`) in IAM, then a role trusted only by this repo's `production` environment.

GitHub changed the default `sub` claim in 2026: repositories created after mid-July 2026 get an immutable format that includes the owner and repository IDs (`repo:owner@OWNER_ID/repo@REPO_ID:...`). A trust policy written for the old `repo:owner/repo:...` format fails with `Not authorized to perform sts:AssumeRoleWithWebIdentity`. This trust policy accepts both:

```json
{
  "Effect": "Allow",
  "Principal": { "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com" },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
    "StringLike": {
      "token.actions.githubusercontent.com:sub": [
        "repo:<owner>@<OWNER_ID>/servicedesk@*:environment:production",
        "repo:<owner>/servicedesk:environment:production"
      ]
    }
  }
}
```

Your owner ID is the number in your GitHub noreply email (`<OWNER_ID>+<owner>@users.noreply.github.com`).

Attach an inline policy that allows only what the pipeline does: `ecr:GetAuthorizationToken`, push actions on the `servicedesk-api` repository, `ecs:DescribeTaskDefinition`, `ecs:RegisterTaskDefinition`, `ecs:UpdateService` and `ecs:DescribeServices` on the service, `iam:PassRole` on the task execution role (conditioned on `ecs-tasks.amazonaws.com`), `s3:ListBucket`/`PutObject`/`DeleteObject` on the web bucket, and `cloudfront:CreateInvalidation` on the distribution.

### 7. GitHub repo settings
**Secrets:** `AWS_DEPLOY_ROLE_ARN`
**Variables:** `AWS_DEPLOY_ENABLED=true`, `AWS_REGION`, `WEB_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`, `API_PUBLIC_URL` (the CloudFront URL, `https://dxxxx.cloudfront.net`, no trailing slash)
**Environment:** create `production`. Add yourself as a required reviewer if you want a manual approval gate before each deploy.

## What a deploy does

1. CI passes on `main` → `deploy.yml` starts.
2. Builds the API image, tags it with the short commit SHA, pushes to ECR.
3. Registers a new task definition revision with that image and updates the ECS service. Fargate starts the new task, it runs pending migrations at boot, and the ALB only sends traffic once `/health/ready` passes. The step waits until the service is stable. If the new task never gets healthy, the deploy fails and ECS keeps the old one running.
4. Builds the React app with `VITE_API_URL`, syncs to S3 (hashed assets cached a year, `index.html` no-cache), invalidates `index.html` in CloudFront.
5. Smoke test hits `/health/ready` on the public URL.

## Make someone an admin in production

Self-registration only creates requesters. To promote an account, run a one-off task from the same task definition, so it gets the same secrets and network access as the API:

ECS → cluster `servicedesk` → **Tasks** → **Run new task** → Launch type FARGATE, task definition `servicedesk-api` (latest), same subnets, security group `servicedesk-api-sg`, public IP on. Under **Container overrides** → `api` → **Command override**:

```
node,dist/db/promote.js,you@example.com,admin
```

The task runs, prints `you@example.com is now admin` to the logs, and exits.

## Rollback

Every image is tagged by commit, so rolling back is pointing the service at the previous task definition revision:

```bash
aws ecs update-service --cluster servicedesk --service servicedesk-api \
  --task-definition servicedesk-api:<previous-revision>
```

Migrations only move forward. If a release needs a schema rollback, ship a new migration that reverses it.

## Teardown

Delete the ECS service and cluster, the ALB and target group, the RDS instance (skip the final snapshot for a demo), the ECR repo, the CloudFront distribution, and the S3 bucket.
