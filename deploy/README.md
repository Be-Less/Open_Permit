# Deploying OpenPermit (one server)

This folder runs the whole system on one Linux server: the PostGIS database, the API, and the
website behind **Caddy**, which obtains and renews the HTTPS certificate automatically.

```
Internet ──443/80──▶ web (Caddy: HTTPS, website, /api → backend)
                         │
                         ▼
                      backend (NestJS API, uploaded documents volume)
                         │
                         ▼
                      db (PostgreSQL 17 + PostGIS 3, data volume) ── not reachable from outside
```

| Container | What it does |
|---|---|
| `db` | The database (built from the official PostgreSQL image plus PostGIS; runs natively on x86-64 and ARM). No published port. |
| `migrate` | Runs once on every start: applies pending database migrations, then exits. The API waits for it. |
| `backend` | The API, as an unprivileged user. Keeps uploaded documents in the `uploads` volume. |
| `web` | Serves the website, forwards `/api`, and handles HTTPS and security headers. |

Data lives in Docker volumes: `db_data` (database), `uploads` (registration documents) and
`caddy_data` (certificates). **Back up the first two** (see [Backups](#backups)).

## 1. What you need

- **A server:** Ubuntu 24.04 LTS (or another Linux with Docker), x86-64 or ARM. 2 to 4 CPU cores, 4 to
  8 GB of memory and 40 GB or more of disk is plenty for a municipality pilot. No server yet? See
  [Free hosting on Oracle Cloud](#free-hosting-on-oracle-cloud).
- **A domain name** such as `permits.example.gov.np`, with its DNS **A record** pointing at the server.
- **Open ports 80 and 443** to the internet (80 is needed to obtain the certificate), plus SSH for you.
- **Docker Engine with the Compose plugin:** https://docs.docker.com/engine/install/ubuntu/

## 2. First deployment

```bash
# On the server
sudo mkdir -p /opt/openpermit && sudo chown "$USER" /opt/openpermit
git clone https://github.com/Be-Less/Open_Permit.git /opt/openpermit
cd /opt/openpermit/deploy

cp .env.example .env
chmod 600 .env
openssl rand -hex 24      # paste as POSTGRES_PASSWORD
openssl rand -base64 48   # paste as JWT_SECRET
nano .env                 # also set DOMAIN, ACME_EMAIL and the portal name

docker compose up -d --build
docker compose ps         # db, backend and web should say "healthy" / "running"; migrate "exited (0)"
```

Open `https://<your domain>`. The first certificate takes a few seconds. If the site does not load,
see [Troubleshooting](#troubleshooting).

## 3. Create the first administrator

```bash
docker compose exec backend node dist/cli/create-admin.js --email you@municipality.gov.np --name "Your Name"
```

It asks for the password twice (hidden). Then sign in on the website and, under **Offices & users**:

1. add the municipality (and its wards) as **Government office** organizations and upload each
   office's official boundary (GeoJSON) with **Set area**, because without an area an office receives no
   applications;
2. add the utilities and contractors, or let them register themselves with their documents.

Do **not** run the demo seed on a production server.

## 4. Backups

`backup.sh` saves the database **and** the uploaded documents, checks both can be read, writes
checksums, and deletes backups older than `KEEP_DAYS` (default 14):

```bash
./backup.sh
ls backups/    # db-YYYYMMDD-HHMMSS.dump, uploads-YYYYMMDD-HHMMSS.tar.gz, checksums-….sha256
```

Run it every night with cron (`crontab -e`):

```
30 2 * * * /opt/openpermit/deploy/backup.sh >> /var/log/openpermit-backup.log 2>&1
```

**Copy the backups off the server** as well (another machine, or object storage with a tool like
`rclone`). A backup on the same disk does not survive losing the server. The documents are personal
data: keep the copies encrypted and access-controlled.

### Restoring

```bash
./restore.sh backups/db-20270102-023000.dump backups/uploads-20270102-023000.tar.gz
```

It asks you to type `RESTORE`, stops the site, replaces the database and the documents, and starts
everything again. **Practise a restore once** (for example on a test server) before you rely on it.

## 5. Updating to a new version

```bash
cd /opt/openpermit
./deploy/backup.sh                    # always back up first
git pull
cd deploy && docker compose up -d --build
docker compose ps
```

Migrations run automatically before the new API starts. To keep the previous images for a quick
rollback, set `TAG` in `.env` to a new value (e.g. the date) before building. To roll back, set it back,
run `docker compose up -d`, and restore the backup if a migration changed data.

## 6. Keeping an eye on it

- **Uptime:** point a monitor (e.g. UptimeRobot, or your own) at `https://<domain>/api/v1/health`. It
  returns `{"status":"ok","database":"up",…}` and fails if the database is down.
- **Status:** `docker compose ps`
- **Logs:** `docker compose logs -f backend` (API), `docker compose logs -f web` (access log, JSON)
- **Disk:** watch free space; the database, documents and backups all grow.

## 7. Security checklist

- [ ] `.env` is `chmod 600` and never committed; secrets were generated with `openssl rand`.
- [ ] Only ports 22, 80 and 443 are open (`sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable`).
- [ ] SSH uses keys, not passwords; the OS gets security updates (`unattended-upgrades`).
- [ ] Nightly backups run, are copied off the server, and a restore has been tested.
- [ ] `SWAGGER_ENABLED` stays `false` unless you need the API docs.
- [ ] The administrator account uses a long passphrase; remove accounts of people who leave.

## Free hosting on Oracle Cloud

Oracle's **Always Free** tier includes an ARM (Ampere A1) server with, at the time of writing, up to
**2 CPU cores and 12 GB of memory**, which is enough for this whole stack. It suits demonstrations and
pilots. Free tiers come with no uptime guarantee and Oracle changes them, so check
[oracle.com/cloud/free](https://www.oracle.com/cloud/free/) for the current terms. For a real public
service, use a server the municipality controls.

1. **Create the account** at oracle.com/cloud/free. A card is needed to verify your identity. Choose a
   **home region** close to Nepal (for example Mumbai, Hyderabad or Singapore); it cannot be changed later.
2. **Create the server:** *Compute → Instances → Create instance*
   - Image: **Canonical Ubuntu 24.04**
   - Shape: **Ampere → VM.Standard.A1.Flex**, 2 OCPUs and 12 GB of memory
   - SSH keys: upload your public key, or let Oracle generate a pair and **download the private key**
   - If you see *"Out of host capacity"*, try another availability domain, or try again later.
3. **Open ports 80 and 443 in Oracle's network:** *Networking → Virtual cloud networks → (your VCN) →
   Security Lists → Default Security List → Add Ingress Rules*: source `0.0.0.0/0`, IP protocol TCP,
   destination port `80`; add a second rule for `443`.
4. **Get a free web address** (skip if you have a domain): sign in at [duckdns.org](https://www.duckdns.org),
   add a subdomain (e.g. `openpermit-demo`) and set its IP to the server's **public IP** (shown on the
   instance page). Your `DOMAIN` is then `openpermit-demo.duckdns.org`.
5. **Connect and prepare the server:**

   ```bash
   ssh ubuntu@<public-ip>            # or: ssh -i <downloaded-key> ubuntu@<public-ip>

   # Oracle's Ubuntu images block every port except SSH in the server's own firewall. Open 80 and 443:
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   sudo netfilter-persistent save

   # Install Docker (official script), then log out and back in so the group applies
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker "$USER"
   exit
   ```

   On Oracle, manage ports with these `iptables` rules rather than `ufw` (the security checklist's `ufw` line does not apply).
6. **Deploy:** follow [First deployment](#2-first-deployment) with `DOMAIN` set to your address. The first
   build on the ARM server takes a few minutes. Then [create the first administrator](#3-create-the-first-administrator)
   and [schedule backups](#4-backups).

**Keep it from being reclaimed.** Oracle may reclaim Always Free servers that stay almost idle (very low CPU,
network and memory use) for about a week, which a quiet demo site can be. Upgrading the account to
*Pay As You Go* keeps Always Free resources free and, according to Oracle's terms at the time of
writing, exempts them from idle reclamation. It also means usage **beyond** the free allowance is
charged, so stay on the 2-core / 12 GB shape and set a budget alert (*Billing → Budgets*). Keep
off-server copies of your backups either way.

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Browser cannot connect / certificate error | DNS does not point at the server yet, or ports 80/443 are closed. Check `docker compose logs web`. |
| `migrate` exited with an error | Read `docker compose logs migrate`. The API does not start until migrations succeed. |
| `backend` restarting | `docker compose logs backend`; usually a missing or short `JWT_SECRET`, or a wrong `POSTGRES_PASSWORD`. |
| Password with symbols breaks the database connection | Use letters and digits only (`openssl rand -hex 24`). |

## Trying it on a laptop

Set `DOMAIN=localhost`, `HTTP_PORT=8080`, `HTTPS_PORT=8443` and `COMPOSE_PROJECT_NAME=openpermit-test`
in `.env`, run `docker compose up -d --build`, and open `https://localhost:8443` (accept the local
certificate warning). `docker compose down -v` removes the test stack **and its data**.
