# Environment Variables — Glass Atlas

## Security Rules

- **Never commit real secrets to version control.**
- All secret variables must be accessed server-side only via `$env/static/private` or `$env/dynamic/private`. Never import them from `$env/static/public` or `$env/dynamic/public`.
- `PUBLIC_*` variables are browser-visible. Never assign a secret to a `PUBLIC_*` name.
- `.env.local` is gitignored. `.env.example` is committed with placeholder values only.
- Rotate any secret that is accidentally exposed immediately.

---

## Variable Matrix

| Variable | Required | Environments | Default | SvelteKit Import | Description |
|---|---|---|---|---|---|
| `DATABASE_URL` | Yes | All | — | `$env/dynamic/private` | Neon PostgreSQL connection string. Must include `?sslmode=require`. Uses dynamic import so the dev server starts without a DB configured (queries will fail at runtime until set). |
| `OPENROUTER_API_KEY` | Yes | All | — | `$env/dynamic/private` | API key for OpenRouter (LLM + embeddings). Never expose client-side. |
| `OPENROUTER_BASE_URL` | No | All | `https://openrouter.ai/api/v1` | `$env/dynamic/private` | Override the OpenRouter base URL. Useful for test mocking. |
| `OPENROUTER_MODEL` | No | All | `nvidia/nemotron-3-ultra-550b-a55b:free` | `$env/dynamic/private` | Override the primary chat model. Leave unset in production so the default is used (RESOLVED-32). OpenRouter caps free requests for the whole account: 50 a day, or 1,000 a day once $10 of credit has ever been bought. |
| `OPENROUTER_FALLBACK_MODEL` | No | All | `nvidia/nemotron-3.5-super-vl:free` | `$env/dynamic/private` | Second chat model, asked when the primary one is rate-limited, unavailable or too slow. `openrouter/free` is always asked after it, so don't set it to that (RESOLVED-36). Keep it on a free model. The app consumes visible `delta.content` only and ignores reasoning fields some free providers emit. |
| `OPENROUTER_REVIEW_MODEL` | No | All | `openrouter/free` | `$env/dynamic/private` | Override the admin note critique model. Default uses OpenRouter's free-model router because individual free model endpoints can disappear. Keep this on a free model/router unless a decision explicitly changes the cost policy. |
| `OPENROUTER_DRAFT_REVIEW_MODEL` | No | All | `openrouter/free` | `$env/dynamic/private` | Override the `/write-post` draft-review scorer model (`src/lib/server/ai/draft-review.ts`). Separate from `OPENROUTER_REVIEW_MODEL` so the authoring voice/AI-tell scorer can be tuned independently of the in-editor critique. Keep on a free model/router unless a decision changes the cost policy. |
| `EMBEDDING_MODEL` | No | All | `text-embedding-3-small` | `$env/dynamic/private` | Override the default embedding model. |
| `AUTH_SECRET` | Yes | All | — | `$env/dynamic/private` | Random secret for Auth.js session signing. Generate: `openssl rand -hex 32`. Loaded at runtime so secrets are not baked into build artifacts. |
| `AUTH_GITHUB_ID` | Yes | All | — | `$env/dynamic/private` | GitHub OAuth app Client ID. Loaded at runtime so credentials rotate without rebuild. |
| `AUTH_GITHUB_SECRET` | Yes | All | — | `$env/dynamic/private` | GitHub OAuth app Client Secret. Loaded at runtime so credentials rotate without rebuild. |
| `AUTH_URL` | No | — | — | N/A (read by Auth.js core) | Keep unset on Railway for the installed `@auth/sveltekit@1.0.0` integration. The production GitHub OAuth callback is `https://glassatlas.dev/auth/callback/github`; Auth.js derives its origin from the request host. |
| `AUTH_BYPASS` | No | Local development only | `FALSE` | `$env/dynamic/private` | Dev-only auth bypass toggle for localhost testing. Set to `TRUE` to force an authenticated local admin session. Ignored outside `NODE_ENV=development` and non-local hosts. |
| `AUTH_TRUST_HOST` | No | — | — | N/A | Legacy/Vercel-specific workaround — not required on Railway. Do not set. |
| `CHAT_RATE_LIMIT_MAX` | No | All | `50` | `$env/dynamic/private` | Max chat messages allowed per anonymous browser session within one quota window. |
| `CHAT_RATE_LIMIT_WINDOW_MINUTES` | No | All | `1440` (one day) | `$env/dynamic/private` | Length of the anonymous chat quota window in minutes, counted from the visitor's first message in it. |
| `CHAT_SESSION_COOKIE_NAME` | No | All | `chat_session` | `$env/dynamic/private` | Cookie name used for anonymous visitor chat session identity. |
| `GUIDE_ALLOWED_ORIGINS` | No | All | `https://adenguo.com` | `$env/dynamic/private` | Sites whose pages may call `/api/guide`, separated by commas, each as an origin without a slash at the end. `*` means nothing here. Localhost is accepted only with `NODE_ENV=development`, whether it is listed or not. See [GUIDE_API.md](GUIDE_API.md). |
| `PORTFOLIO_CONTENT_URL` | No | All | `https://adenguo.com/guide-content.json` | `$env/dynamic/private` | The portfolio's content file, which the guide answers from. Set it to `http://localhost:3000/guide-content.json` to use a portfolio running on your machine; leave it unset in production. |
| `PUBLIC_SITE_URL` | Yes (production) | All | `http://localhost:5173` | `$env/dynamic/public` | Canonical site URL used for OG tags and sitemap generation. Runtime import allows safe local/build fallback, but set this in production. |
| `BUCKET` | Yes (if first-party media uploads enabled) | Production (Railway bucket env) | — | `$env/dynamic/private` | Railway bucket name for S3-compatible API calls. Use Railway bucket variable references. Runtime import avoids build-time failure when uploads are not configured. |
| `ENDPOINT` | Yes (if first-party media uploads enabled) | Production (Railway bucket env) | `https://storage.railway.app` | `$env/dynamic/private` | Railway bucket S3 endpoint. |
| `REGION` | Yes (if first-party media uploads enabled) | Production (Railway bucket env) | `auto` | `$env/dynamic/private` | Railway bucket region value for S3 client configuration. |
| `ACCESS_KEY_ID` | Yes (if first-party media uploads enabled) | Production (Railway bucket env) | — | `$env/dynamic/private` | Railway bucket S3 access key ID. |
| `SECRET_ACCESS_KEY` | Yes (if first-party media uploads enabled) | Production (Railway bucket env) | — | `$env/dynamic/private` | Railway bucket S3 secret access key. |

---

## Local Development Setup

1. Copy the example file:

   ```bash
   cp .env.example .env.local
   ```

2. Fill in `.env.local` with real values. This file is gitignored and will never be committed.

3. SvelteKit automatically loads `.env` and `.env.local`. Variables prefixed with `PUBLIC_` are available in both server and browser code. All others are server-only.

Minimum required values for local development:

```dotenv
# .env.local

# Database — use a Neon dev branch, not the production branch
# The glass_atlas Postgres schema is used; all tables are scoped to it via Drizzle pgSchema()
DATABASE_URL=postgresql://user:password@ep-xxx.us-east-2.aws.neon.tech/neondb?sslmode=require

# OpenRouter
OPENROUTER_API_KEY=sk-or-...

# Auth.js — create a GitHub OAuth app at https://github.com/settings/developers
# Callback URL for local dev: http://localhost:5173/auth/callback/github
AUTH_SECRET=<output of: openssl rand -hex 32>
AUTH_GITHUB_ID=your_github_client_id
AUTH_GITHUB_SECRET=your_github_client_secret
# Optional: local admin auth bypass (localhost + NODE_ENV=development only)
AUTH_BYPASS=TRUE

# Public
PUBLIC_SITE_URL=http://localhost:5173

# Optional (only if testing first-party uploads locally with a Railway bucket)
BUCKET=your-bucket-name
ENDPOINT=https://storage.railway.app
REGION=auto
ACCESS_KEY_ID=your_bucket_access_key_id
SECRET_ACCESS_KEY=your_bucket_secret
```

Optional overrides (only set if you need to change defaults):

```dotenv
OPENROUTER_BASE_URL=https://openrouter.ai/api/v1
OPENROUTER_MODEL=nvidia/nemotron-3-ultra-550b-a55b:free
OPENROUTER_FALLBACK_MODEL=nvidia/nemotron-3.5-super-vl:free
OPENROUTER_REVIEW_MODEL=openrouter/free
OPENROUTER_DRAFT_REVIEW_MODEL=openrouter/free
EMBEDDING_MODEL=text-embedding-3-small
CHAT_RATE_LIMIT_MAX=50
CHAT_RATE_LIMIT_WINDOW_MINUTES=1440
CHAT_SESSION_COOKIE_NAME=chat_session
GUIDE_ALLOWED_ORIGINS=https://adenguo.com
PORTFOLIO_CONTENT_URL=https://adenguo.com/guide-content.json
# Local-only toggle for auth bypass (disabled outside localhost development)
AUTH_BYPASS=TRUE
```

Optional upload variables (set only when implementing/testing first-party uploads):

```dotenv
BUCKET=your-bucket-name
ENDPOINT=https://storage.railway.app
REGION=auto
ACCESS_KEY_ID=your_bucket_access_key_id
SECRET_ACCESS_KEY=your_bucket_secret
```

With `ADMIN-07` implemented, admin uploads use `POST /api/admin/media/upload-url` and direct browser `PUT` requests to the returned presigned URL. Ensure bucket CORS allows `PUT` from your app origin and allows the `Content-Type` request header.

### Agent Draft Writer

`npm run create-note -- --file draft.json` is a local-only authoring utility. It loads `.env` values through Vite before importing SvelteKit server helpers, and it requires both `DATABASE_URL` and `OPENROUTER_API_KEY` so draft creation and semantic reindexing use the same database and OpenRouter boundaries as admin saves. The script always writes `status: draft`; no environment variable changes that.

`npm run review-draft -- --file draft.json` uses the same Vite/env loading pattern to invoke `src/lib/server/ai/draft-review.ts` and print the score object as JSON. It requires `OPENROUTER_API_KEY` for a live score, uses `OPENROUTER_DRAFT_REVIEW_MODEL` when set, and returns a marked failure score instead of writing anything or blocking draft persistence when scoring is unavailable.

### Railway Bucket CORS (required for browser uploads)

Railway Buckets are S3-compatible; CORS is configured on the bucket itself via S3 API calls (not via app-service env vars). In current Railway UX, this is managed via API/CLI rather than an in-dashboard CORS form.

Example command (run with your Railway bucket S3 credentials):

```bash
AWS_ACCESS_KEY_ID='<bucket-access-key-id>' \
AWS_SECRET_ACCESS_KEY='<bucket-secret-access-key>' \
aws s3api put-bucket-cors \
  --bucket '<bucket-name>' \
  --endpoint-url 'https://storage.railway.app' \
  --cors-configuration '{
    "CORSRules": [
      {
        "AllowedHeaders": ["*"],
        "AllowedMethods": ["PUT","POST","GET","HEAD"],
        "AllowedOrigins": [
          "http://localhost:5173",
          "https://localhost:5173",
          "https://glassatlas.dev"
        ],
        "MaxAgeSeconds": 3000
      }
    ]
  }'
```

Verify:

```bash
AWS_ACCESS_KEY_ID='<bucket-access-key-id>' \
AWS_SECRET_ACCESS_KEY='<bucket-secret-access-key>' \
aws s3api get-bucket-cors \
  --bucket '<bucket-name>' \
  --endpoint-url 'https://storage.railway.app'
```

The committed `.env.example` file contains all variable names with placeholder values. Keep it up to date whenever a new variable is added.

---

## Per-Environment Summary

### Local Development

Set in `.env.local` (gitignored).

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon dev branch connection string |
| `OPENROUTER_API_KEY` | Your OpenRouter key |
| `AUTH_SECRET` | Locally generated random hex |
| `AUTH_GITHUB_ID` | Dev GitHub OAuth app client ID |
| `AUTH_GITHUB_SECRET` | Dev GitHub OAuth app client secret |
| `PUBLIC_SITE_URL` | `http://localhost:5173` |

`AUTH_TRUST_HOST` is not needed locally.
`AUTH_BYPASS=TRUE` can be set for localhost-only auth bypass during local testing.

If testing uploads locally, also set: `BUCKET`, `ENDPOINT`, `REGION`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`.

### Production (Railway)

Set via Railway dashboard under Project > Service > Variables. Railway encrypts variables at rest and never exposes them in build logs.

| Variable | Value |
|---|---|
| `DATABASE_URL` | Neon production branch connection string |
| `OPENROUTER_API_KEY` | Production OpenRouter key |
| `AUTH_SECRET` | Production random hex (separate from local) |
| `AUTH_GITHUB_ID` | Production GitHub OAuth app client ID |
| `AUTH_GITHUB_SECRET` | Production GitHub OAuth app client secret |
| `PUBLIC_SITE_URL` | `https://glassatlas.dev` |
| `BUCKET` | Railway bucket name (variable reference) |
| `ENDPOINT` | Railway bucket endpoint (`https://storage.railway.app`) |
| `REGION` | Railway bucket region (`auto`) |
| `ACCESS_KEY_ID` | Railway bucket access key ID (variable reference) |
| `SECRET_ACCESS_KEY` | Railway bucket secret key (variable reference) |

`AUTH_TRUST_HOST` is not needed on Railway — do not set it.
`AUTH_URL` must also remain unset for this deployment; see `DECISIONS.md` RESOLVED-20.

The production GitHub OAuth app homepage is `https://glassatlas.dev` and its exact callback URL is `https://glassatlas.dev/auth/callback/github`. Keep the former Railway-domain callback temporarily during cutover if rollback access is required; GitHub OAuth apps support multiple callback URLs.

Use separate GitHub OAuth apps for local and production so callback URLs stay distinct and credentials can be rotated independently.

Optional variables (`CHAT_RATE_LIMIT_MAX`, `CHAT_RATE_LIMIT_WINDOW_MINUTES`, `CHAT_SESSION_COOKIE_NAME`, `GUIDE_ALLOWED_ORIGINS`, `PORTFOLIO_CONTENT_URL`, `OPENROUTER_MODEL`, `OPENROUTER_FALLBACK_MODEL`, `OPENROUTER_REVIEW_MODEL`, `OPENROUTER_DRAFT_REVIEW_MODEL`, `EMBEDDING_MODEL`, `OPENROUTER_BASE_URL`) only need to be set in Railway if you want to override the defaults in production. Bucket variables are required only when the first-party media upload path is enabled.
