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
- Task definition family `servicedesk-api`, one container named `api`, port 4000. Env: `NODE_ENV=production`, `DB_SSL=true`, `RUN_MIGRATIONS_ON_START=true`, `CORS_ORIGIN=https://<cloudfront-domain>`. Pull `DATABASE_URL` and `JWT_SECRET` from the secrets above (`secrets` block, needs `secretsmanager:GetSecretValue` on the task execution role).
- Service `servicedesk-api` behind an Application Load Balancer. Target group health check path: `/health/ready`.
- Security groups: ALB → ECS on 4000, ECS → RDS on 5432. Nothing else.

### 5. Front end
- S3 bucket (block public access on), CloudFront distribution with Origin Access Control to the bucket.
- Default root object `index.html`. Custom error response 403/404 → `/index.html` with 200 (for client-side routes).
- Optional: add the ALB as a second origin for `/api/*` so the app and API share one domain and you can drop CORS.

### 6. GitHub → AWS without keys (OIDC)
Create the OIDC provider `token.actions.githubusercontent.com` in IAM, then a role trusted only by this repo's `main` branch:

```json
{
  "Effect": "Allow",
  "Principal": { "Federated": "arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com" },
  "Action": "sts:AssumeRoleWithWebIdentity",
  "Condition": {
    "StringEquals": { "token.actions.githubusercontent.com:aud": "sts.amazonaws.com" },
    "StringLike":   { "token.actions.githubusercontent.com:sub": "repo:<you>/servicedesk:*" }
  }
}
```

Attach a policy that allows only what the pipeline does: ECR push to `servicedesk-api`, `ecs:DescribeTaskDefinition`, `ecs:RegisterTaskDefinition`, `ecs:UpdateService`, `ecs:DescribeServices`, `iam:PassRole` on the task roles, `s3:PutObject`/`DeleteObject`/`ListBucket` on the web bucket, `cloudfront:CreateInvalidation`.

### 7. GitHub repo settings
**Secrets:** `AWS_DEPLOY_ROLE_ARN`
**Variables:** `AWS_DEPLOY_ENABLED=true`, `AWS_REGION`, `WEB_BUCKET`, `CLOUDFRONT_DISTRIBUTION_ID`, `API_PUBLIC_URL` (the ALB or `/api` domain, no trailing slash)
**Environment:** create `production`. Add yourself as a required reviewer if you want a manual approval gate before each deploy.

## What a deploy does

1. CI passes on `main` → `deploy.yml` starts.
2. Builds the API image, tags it with the short commit SHA, pushes to ECR.
3. Registers a new task definition revision with that image and updates the ECS service. Fargate starts the new task, it runs pending migrations at boot, and the ALB only sends traffic once `/health/ready` passes. The step waits until the service is stable. If the new task never gets healthy, the deploy fails and ECS keeps the old one running.
4. Builds the React app with `VITE_API_URL`, syncs to S3 (hashed assets cached a year, `index.html` no-cache), invalidates `index.html` in CloudFront.
5. Smoke test hits `/health/ready` on the public URL.

## Rollback

Every image is tagged by commit, so rolling back is pointing the service at the previous task definition revision:

```bash
aws ecs update-service --cluster servicedesk --service servicedesk-api \
  --task-definition servicedesk-api:<previous-revision>
```

Migrations only move forward. If a release needs a schema rollback, ship a new migration that reverses it.

## Teardown

Delete the ECS service and cluster, the ALB and target group, the RDS instance (skip the final snapshot for a demo), the ECR repo, the CloudFront distribution, and the S3 bucket.
