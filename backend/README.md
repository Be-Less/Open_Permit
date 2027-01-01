# OpenPermit backend

NestJS + PostgreSQL/PostGIS API for OpenPermit. See the [main README](../README.md) for what it does,
setup, configuration and the API overview.

```bash
cp .env.example .env     # set JWT_SECRET
npm install
npm run db:deploy        # apply migrations
npm run db:seed          # optional demo data (empty database only)
npm run start:dev        # http://localhost:3000, docs at /api/docs
```

| Command | What it does |
|---|---|
| `npm run start:dev` | API with auto-reload |
| `npm test` | Unit tests |
| `npm run test:e2e` | Integration tests (rebuilds the `openpermit_test` database each run) |
| `npm run lint` / `npm run format` | Static checks / formatting |
| `npm run db:deploy` | Apply migrations |
| `npm run db:migrate` | Create a migration after editing `prisma/schema.prisma` |
| `npm run db:drift` | Check that the database matches the schema |
| `npm run db:seed` | Load demo data into an empty database |
| `npm run db:reset` | Drop and recreate the development database (asks first) |
| `npm run admin:create -- --email … --name "…"` | Create an administrator |

Migrations contain hand-written SQL for what Prisma cannot express (CHECK constraints, GIST and
expression indexes, the append-only audit trigger). Read `prisma/schema.prisma` before changing them.
