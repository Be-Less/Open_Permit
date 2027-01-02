# OpenPermit

**Right-of-Way permit management for roads and public spaces. Dig Once, Restore Once.**

Utility companies, contractors and city authorities use OpenPermit to apply for, review, approve and
track permits for work that opens up roads. Its core job is to spot when two organizations plan to dig
up the **same place at the same time**, so they can coordinate and the road is excavated and restored
only once.

- **Spatial conflict detection (PostGIS):** finds work sites that overlap or lie within 5 m of each
  other, and tells crossings, shared alignments and overlapping areas apart.
- **Scheduling conflicts:** overlapping work periods, and near misses that are chances to coordinate.
- **Full permit workflow:** draft, submitted, under review, then approved, rejected or changes
  requested. After approval come in progress and completed. Cancellation is possible until work starts.
- **Execution tracking:** contractor assignment, progress reports, completion with road-restoration
  details, and verification by the authority.
- **Tamper-proof audit trail, in-app notifications, role-based access.**

---

> **Deploying to a server?** See [deploy/README.md](deploy/README.md): Docker images, automatic HTTPS,
> backups and restore, updates and a security checklist.
>
> **On Vercel?** See [deploy/VERCEL.md](deploy/VERCEL.md): website, API as a Vercel Function, Neon
> database and private Vercel Blob for documents.

## Quick start

Requirements: **Node.js 22+**, **Docker** (for PostgreSQL + PostGIS).

```bash
# 1. Database
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env               # then set JWT_SECRET (openssl rand -base64 48)
npm install                        # also generates the Prisma client
npm run db:deploy                  # create the tables
npm run db:seed                    # optional: demo organizations, users and permits
npm run start:dev                  # http://localhost:3000

# 3. Frontend (see frontend/README.md)
cd ../frontend
npm install
npm run dev                        # http://localhost:5173
```

- **Interactive API docs:** <http://localhost:3000/api/docs>. Sign in with `POST /auth/login`, click
  **Authorize** and paste the token.
- **Health check:** <http://localhost:3000/api/v1/health>

### Demo accounts (`npm run db:seed`)

All accounts use the password **`OpenPermit-Demo-2027`** (override with `DEMO_PASSWORD`). The seed only
runs on an empty database and refuses `NODE_ENV=production`.

The demo is set in the Kathmandu Valley. Its municipal boundaries are **approximate boxes, for
demonstration only**.

| Email | Who | What to try |
|---|---|---|
| `water@openpermit.demo` | Khanepani (KUKL), utility | Apply for a pipeline in Budhanilkantha and see who will approve it |
| `budhanilkantha@openpermit.demo` | Budhanilkantha Municipality | Review the pipeline (a serious clash must be handled first) |
| `ward3@openpermit.demo` | Budhanilkantha Ward No. 3 | Informed of work in the ward; can respond, cannot approve |
| `tokha@openpermit.demo` | Tokha Municipality | Give the second approval for the pipeline crossing into Tokha |
| `telecom@openpermit.demo` | Nepal Telecom, utility | Working at the same spot; has responded to Khanepani |
| `electricity@openpermit.demo` | Nepal Electricity Authority, utility | A cable 3 m from the water pipeline |
| `kathmandu@openpermit.demo` | Kathmandu Metropolitan City | Approved jobs under way in Kathmandu |
| `contractor@openpermit.demo` | Himal Builders, contractor | Report progress on a job under way |
| `admin@openpermit.demo` | Administrator | Approve the pending user; manage offices and boundaries |
| `newcomer@openpermit.demo` | Pending user | Cannot sign in until the admin approves |

### The first administrator (real deployments)

Registration can never grant admin rights. Create the first administrator from the command line:

```bash
cd backend
npm run admin:create -- --email you@example.org --name "Your Name"   # asks for the password
```

---

## How it works

### Roles

Every user belongs to one or more organizations. **The organization's type decides the role**, so
nobody can pick their own role:

| Organization type | Role | Can |
|---|---|---|
| Platform | **ADMIN** | Manage organizations and users, approve join requests, see everything |
| Utility provider | **UTILITY_PROVIDER** | Create, edit, submit and cancel their organization's permits; assign contractors |
| Authority (municipality, road agency or ward) | **AUTHORITY** | Municipalities and road agencies approve work inside their boundary; wards are informed and can respond |
| Contractor | **CONTRACTOR** | See assigned projects, start work, report progress, complete with restoration details |

New users register, choose an organization, and can sign in once an administrator approves them.

### New organizations: registering with documents

An organization that is not yet in the system registers itself at **Register your organization**
(linked from the sign-in and register pages):

1. It gives its details (name, proposed short code, PAN, registration number, address, phone, official
   email), names a **contact person** and chooses their password.
2. It uploads the required documents:

   | Kind | Required | Optional |
   |---|---|---|
   | Utility / service provider | Registration certificate, PAN/VAT certificate, authorization letter, contact person's ID | Operating licence, other |
   | Contractor | Registration certificate, PAN/VAT certificate, authorization letter, contact person's ID | Contractor licence, other |
   | Government office | Official letter from the head of office, contact person's ID | PAN/VAT certificate, other |

   The list lives in one place, `backend/src/organization-requests/registration-rules.ts`; change it to match
   the adopting municipality's requirements.
3. It receives a **reference number** (e.g. `OR-7KQ2XM`) and can check the status at **Check a request I sent**.
4. An administrator reviews the request and its documents under **Offices & users**, then **approves** it
   (the organization and the contact person's account are created; they can sign in straight away) or
   **declines** it with a reason the applicant can read.

Documents are PDF, JPG or PNG up to 5 MB each. The type is checked from the file's content, not its name.
They are stored under random names in a private folder (`UPLOAD_DIR`, default `backend/storage/uploads`)
that is never served to the web, and can only be opened by administrators. **Back this folder up with the
database**, and treat it as personal data.

### Who approves a permit?

**The municipality whose roads are dug up.** Each authority organization has a **jurisdiction**
(a level and a boundary on the map):

| Level | Role in a permit |
|---|---|
| `MUNICIPALITY` (metropolitan / sub-metropolitan / municipality / rural municipality) | **Must approve** work inside its boundary |
| `ROAD_AGENCY` (e.g. Department of Roads, for the roads it manages) | **Must approve** work inside its corridor |
| `WARD` (belongs to a municipality) | **Is informed**, can see the permit and respond; does not approve |

When a permit is submitted, it is routed automatically by where the work is drawn:

- **Approvers:** every municipality or road agency whose area the work touches must approve it.
  Across a boundary (e.g. Budhanilkantha into Tokha), **all of them must approve**. One rejecting,
  or asking for changes, decides.
- **Wards:** the wards it touches are told.
- **Nobody else:** authorities elsewhere cannot see it.
- **Uncovered locations:** if no registered municipality covers the location, submission is refused
  with a clear message.
- **Before sending:** `POST /jurisdictions/lookup` tells the applicant who will decide.
- **Departments with clashing work** at the same spot are notified and can **respond with a note**
  on the permit (`/permits/:id/comments`), as can the ward. The approving municipality sees the notes
  and coordinates, e.g. one trench shared by two utilities.

**Boundaries:** administrators set them with `PUT /organizations/:id/jurisdiction`, using a GeoJSON
Polygon or MultiPolygon. Load official boundaries from the Survey Department or OpenStreetMap.

### Permit lifecycle

```
DRAFT -> SUBMITTED -> UNDER_REVIEW -> APPROVED -> IN_PROGRESS -> COMPLETED
             ^              |   \
             |              |    -> REJECTED
             +---- REQUESTED_MODIFICATION

CANCELLED is possible from any state before work starts.
```

- **Submitting** runs conflict detection in the same transaction and refuses a start date in the past.
- **Approving** re-runs detection. While a **CRITICAL** conflict is still open, approval is refused
  unless the reviewer acknowledges or resolves it, or writes an override reason (which is audited).
- **Several responsible municipalities:** the permit is approved only once each of them has
  approved it.
- **Rejecting** or requesting changes requires comments.
- **Rejected, cancelled and completed permits** release the road: their open conflicts are cleared.

### Conflict classification

|                      | Work periods overlap | Within 90 days (no overlap) |
|----------------------|---------------------|-----------------------------|
| **Sites intersect**  | CRITICAL            | COORDINATION (dig once together) |
| **Within 5 m**       | WARNING             | INFO                        |

Each conflict records:

- the kind of overlap (crossing point, shared line, overlapping area)
- the distance in metres
- the length of work running within 5 m of the other
- the overlapping dates or the gap between them
- its location on the map

Only active permits are compared: drafts, rejected, cancelled and completed permits are ignored.

Other organizations' permits are shown with their permit number, organization, work type and dates,
never their project details.

---

## API overview

All routes are under `/api/v1` and, except health, login and registration, need
`Authorization: Bearer <token>`. List endpoints support `page`, `limit` (max 100), `sortBy`,
`sortOrder` and filters.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/profile`, `GET /auth/organizations` |
| Organizations | `POST/GET /organizations`, `GET/PATCH /organizations/:id`, `GET/POST /organizations/:id/members` |
| Users & memberships | `GET /users`, `GET/PATCH /users/:id`, `PATCH /memberships/:id` |
| Permits | `POST/GET /permits`, `GET/PATCH/DELETE /permits/:id` (filters include a map `bbox`) |
| Workflow | `POST /permits/:id/submit`, `start-review`, `approve`, `reject`, `request-modification`, `cancel`; `GET /permits/:id/history` |
| Jurisdictions | `GET /jurisdictions` (boundaries for maps), `POST /jurisdictions/lookup` (who would approve), `PUT /organizations/:id/jurisdiction` (admin) |
| Coordination notes | `GET /permits/:id/comments`, `POST /permits/:id/comments` |
| Organization registration | `GET /organization-requests/requirements`, `POST /organization-requests` (multipart), `GET /organization-requests/status` (public); `GET /organization-requests`, `GET /organization-requests/:id`, `GET /organization-requests/:id/documents/:documentId`, `POST /organization-requests/:id/approve`, `POST /organization-requests/:id/decline` (admin) |
| Conflicts | `POST /conflicts/check` (preview), `GET /conflicts`, `GET/PATCH /conflicts/:id`, `GET /permits/:id/conflicts`, `POST /permits/:id/conflicts/detect` |
| Projects | `GET /projects`, `GET /projects/:id`, `POST/DELETE /projects/:id/assignments`, `POST /projects/:id/start`, `PATCH /projects/:id/progress`, `POST /projects/:id/complete`, `POST /projects/:id/verify-restoration` |
| Notifications | `GET /notifications`, `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all` |
| Audit | `GET /audit-logs` (admin) |

Geometries are **GeoJSON in WGS 84, `[longitude, latitude]`**: `LineString` for trenches, `Polygon`
for excavation areas (or their `Multi*` forms), up to 20 work sites per permit.

Single permits and projects include **`availableActions`**: the actions the caller may take right
now, so a client knows which buttons to show.

---

## Architecture

| Layer | Technology |
|---|---|
| API | NestJS 12, TypeScript (strict), REST, Swagger |
| Database | PostgreSQL 17 + PostGIS 3.5, Prisma 7 (geometry via parameterised raw SQL) |
| Auth | JWT (HS256, pinned issuer/audience), Argon2id password hashing |
| Tests | Jest: unit tests plus integration tests against a real PostGIS database |
| Frontend | React + Vite + Leaflet (beta) |

```
backend/src/
  auth/            login, registration, JWT guard, roles, first-admin bootstrap
  organizations/   users/   memberships/
  permits/         permits, access rules, the lifecycle rule table and transitions
  spatial/         all PostGIS SQL, GeoJSON validation
  scheduling/      work-period overlap logic
  conflicts/       the detection engine, storage, reviewer decisions
  jurisdictions/   municipal / ward / road-agency boundaries and routing
  approval/        submit / review / approve / reject / cancel
  projects/        contractors, progress, completion, restoration
  notifications/   audit-logs/   common/   config/
backend/prisma/    schema and migrations (CHECK constraints, GIST indexes, append-only audit trigger)
backend/test/      integration tests (each run rebuilds the openpermit_test database)
frontend/          beta web interface
```

**Design principles**

- **Rules live in the database as well as the code.** Dates, geometry validity, conflict pairs and
  append-only audit logs are all enforced by CHECK constraints and triggers.
- **Every state change is atomic.** The change, its status history, audit entry, conflict detection and
  notifications commit together or not at all.
- **Race-safe.** Status transitions are conditional updates. Conflict detection takes a global advisory
  lock so simultaneous submissions cannot miss each other. Critical invariants (the last admin, the last
  contractor) use row locks, with tests that fail if a lock is removed.
- **Metres, not degrees.** Distances and buffers use PostGIS `geography`. Overlay operations use
  whichever of geometry or geography is numerically reliable for each step.

---

## Configuration (`backend/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | (required) | PostgreSQL connection string |
| `JWT_SECRET` | (required) | At least 32 characters |
| `JWT_EXPIRES_IN_SECONDS` | `3600` | Access-token lifetime |
| `PORT` | `3000` | HTTP port |
| `CORS_ORIGINS` | (off) | Comma-separated browser origins allowed to call the API |
| `SWAGGER_ENABLED` | on unless production | Serve `/api/docs` |
| `AUTH_THROTTLE_LIMIT` / `AUTH_THROTTLE_TTL_SECONDS` | `10` / `60` | Login and registration attempts per IP |
| `CONFLICT_BUFFER_METERS` | `5` | Proximity distance for conflicts |
| `COORDINATION_WINDOW_DAYS` | `90` | Gap still reported as a coordination opportunity (`0` disables) |
| `SERVICE_AREA_BBOX` | (off) | `minLon,minLat,maxLon,maxLat`; rejects geometries outside it (catches swapped lat/lon) |
| `APP_TIMEZONE` | `Asia/Kathmandu` | Defines "today" for date rules |
| `TRUST_PROXY` | (off) | Set behind a reverse proxy so rate limits and audit logs see real client IPs |

---

## Development

```bash
cd backend
npm test             # unit tests
npm run test:e2e     # integration tests against PostGIS (Docker must be running)
npm run lint
npm run build
npm run db:drift     # exits 0 when the database matches the Prisma schema
npm run db:migrate   # create a new migration after changing prisma/schema.prisma
```

Integration tests use a separate **`openpermit_test`** database that is dropped and rebuilt from the
migrations on every run, so they never touch your development data.

## Before going to production

- [ ] Set a strong `JWT_SECRET`, `NODE_ENV=production`, `CORS_ORIGINS` and, behind a proxy, `TRUST_PROXY`.
- [ ] Run `npm run db:deploy` (never `db:reset` or `db:seed`).
- [ ] Put the API behind HTTPS.
- [ ] Back up the database (the audit log is append-only by design).
- [ ] Known gaps in this version:
  - no password reset or email delivery
  - tokens cannot be revoked before they expire (suspending a user takes effect immediately regardless)
  - municipal boundaries must be loaded from official data (the demo uses approximate boxes)
  - no document or photo uploads
