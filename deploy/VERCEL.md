# Deploying OpenPermit on Vercel

Everything runs on Vercel and its storage partners, on free plans:

| Part | Where | Notes |
|---|---|---|
| Website | Vercel (static files) | Built from `frontend/` |
| API | **Vercel Function** `api/index.js` | The same NestJS API (`backend/src/serverless.ts`), bundled into one file at build time; every `/api/*` request goes to it |
| Database | **Neon** Postgres (Vercel Marketplace) | PostGIS is supported; migrations run on production deployments |
| Documents | **Vercel Blob, private store** | Browsers upload straight to it; the API checks every file before accepting it |

The root `vercel.json` holds the build, routing, security headers and the region (`sin1`, Singapore: close to
Nepal and next to the database). Nothing else needs configuring in code.

> **Plan terms.** Vercel's free **Hobby** plan is for personal, **non-commercial** use, which fits a
> demonstration or student project. A municipality running this for the public needs a paid plan or its own
> server ([README.md](README.md)). Free-tier limits change; check Vercel's and Neon's pricing pages.

## Why documents are uploaded differently here

A Vercel Function request can carry at most 4.5 MB, less than one registration (up to 5 MB per file). So
on Vercel (`STORAGE_DRIVER=vercel-blob`):

1. For each file, the website asks the API for an **upload slot**: a storage location, a credential valid for
   that one upload (size ≤ 5 MB, PDF/JPG/PNG only, 15 minutes) and a **signed ticket**.
2. The browser uploads the file straight to the private Blob store.
3. The form is sent with the tickets only. The API checks each ticket's signature, reads the file back,
   checks its real type (from its content) and size, then moves it to permanent storage.
   Uploads for forms that are never sent delete themselves after a day.

On a normal server (`STORAGE_DRIVER=disk`, the default) files go with the form as before.

## Steps

**With the Vercel CLI** (what was used for the live deployment), from the repository folder:

```bash
npx vercel login
npx vercel link --yes --project open-permit
npx vercel blob create-store openpermit-documents --access private --region sin1 --yes \
  --environment production --environment preview
# Neon asks you to accept its Marketplace terms once, in the browser (the command prints the link):
npx vercel integration add neon --billing-plan free_v3 --meta region=sin1 --meta auth=false --name openpermit-db
printf '%s' "$(openssl rand -base64 48)" | npx vercel env add JWT_SECRET production
printf 'vercel-blob' | npx vercel env add STORAGE_DRIVER production
printf '3' | npx vercel env add DATABASE_POOL_MAX production
printf '1' | npx vercel env add TRUST_PROXY production
npx vercel deploy --prod
```

**Or in the dashboard:**

1. **Create the project.** On vercel.com: *Add New → Project*, import the `Open_Permit` GitHub repository,
   keep the root directory as it is (`vercel.json` takes care of the build). The first deployment will fail
   until the next steps are done. That is expected.
2. **Add the database.** In the project: *Storage → Create Database → Neon (Postgres)*, then connect it to
   the project for all environments. This adds `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. **Add document storage.** *Storage → Create → Blob*, set **Access: Private** (this cannot be changed
   later), and connect it to the project. This adds `BLOB_READ_WRITE_TOKEN`.
4. **Set the remaining environment variables** (*Settings → Environment Variables*, Production):

   | Name | Value |
   |---|---|
   | `JWT_SECRET` | output of `openssl rand -base64 48` |
   | `STORAGE_DRIVER` | `vercel-blob` |
   | `DATABASE_POOL_MAX` | `3` |
   | `TRUST_PROXY` | `1` |
   | `SERVICE_AREA_BBOX` | `80.0,26.3,88.3,30.5` (optional: rejects work sites outside Nepal) |
   | `VITE_PORTAL_NAME`, `VITE_PORTAL_NAME_NE`, `VITE_PORTAL_OWNER`, `VITE_PORTAL_HELPLINE`, `VITE_PORTAL_EMAIL` | optional branding |

5. **Deploy to production:** *Deployments → … → Redeploy* (or push to `main`). The build compiles the API,
   applies the database migrations, and builds the website. Then open `https://<project>.vercel.app/api/v1/health`:
   it should say `"status":"ok"` and show the PostGIS version.
6. **Create the first administrator** from your computer, against the same database:

   ```bash
   npx vercel link                              # once, in the repository folder
   npx vercel env pull backend/.env.vercel --environment=production
   cd backend
   set -a; . ./.env.vercel; set +a
   DATABASE_URL="$DATABASE_URL_UNPOOLED" npm run admin:create -- --email you@example.org --name "Your Name"
   rm .env.vercel                                # it contains secrets
   ```

7. Sign in and set up offices, boundaries and organizations as described in [README.md](README.md#3-create-the-first-administrator).

## Good to know

- **First request after a quiet period is slower.** Both the function and the free database sleep when idle.
- **Database migrations run only on production deployments.** Preview deployments share the database and skip
  them.
- **Why the API is bundled:** Vercel's Node runtime replaces the module loader and cannot `require()` ES
  modules, and NestJS 12 is published only as ES modules. `backend/scripts/bundle-serverless.mjs` (esbuild)
  converts and inlines everything into `backend/dist-vercel/serverless.cjs`; only the native `argon2` stays
  outside. If you add a dependency and the function fails with `ERR_REQUIRE_ESM`, check it is bundled. You can
  reproduce Vercel's behaviour locally with `node --no-experimental-require-module`.
- **Rate limits are per function instance** on serverless hosting, so they are weaker than on a single server.
- **Backups:** free plans keep little history. Export the database regularly (`pg_dump "$DATABASE_URL_UNPOOLED" -Fc > openpermit.dump`)
  and keep the copy safe: it contains personal data.
- **Free Blob limits:** if the monthly allowance is exceeded, Vercel blocks the store until the next month, and
  administrators cannot open documents meanwhile.
