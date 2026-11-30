# Open Road

Interactive road quality map and suspension-friendly routing engine for **Uralsk, West Kazakhstan** ([open-road.online](https://open-road.online)), built with Next.js 15, MapLibre GL JS, Prisma, and PostgreSQL 16.

Open Road maps street-level surface conditions across the city and computes routes that actively avoid potholes and severely degraded segments instead of blindly optimizing for raw distance.

## Features

- **4-Tier Road Condition Scoring**: Every street segment is scored from `0` to `100` and categorized into four visual tiers with interactive layer filtering:
  - **Excellent (`90–100%`, Green `#16a34a`)** — smooth, recently paved roads
  - **Good (`70–89%`, Yellow `#eab308`)** — minor wear or light patching
  - **Poor (`50–69%`, Red `#dc2626`)** — heavy rutting, frequent patches, or rough edges
  - **Critical (`0–49%`, Black `#27272a`)** — deep potholes, broken asphalt, or unpaved surfaces
- **Suspension-Aware A* Routing vs. Shortest Path**: Uses a compact directed CSR in-memory road graph with weighted A* pathfinding across three modes:
  - **Smooth Route (Green + Yellow)** — strongly penalizes poor/critical segments while keeping detours practical
  - **Ideal Roads Only (Green)** — maximizes suspension comfort by prioritizing excellent segments
  - **Shortest Path** — pure minimum-distance baseline ignoring road quality
  - Includes an optional **Strict Mode** (forbids poor/critical roads unless disconnected) and a live comparison card showing extra distance, meters of poor roads avoided, and overall quality gain.
- **Interactive Crowd-Sourced Condition Reporting**: Click any street segment on the map to view its classification, score, and surface note, submit a new `0–100` rating with a comment, record an entry in `RoadReport`, and automatically invalidate the server-side routing graph cache.
- **Zero-Extension PostgreSQL 16 Schema**: Relies exclusively on standard SQL types (`TEXT`, `INTEGER`, `DOUBLE PRECISION`, `BOOLEAN`, `JSONB`, `TIMESTAMP`) with no PostGIS or third-party extensions required—portable across any clean `postgres:16-alpine` instance and tuned for 1–2 GB RAM VPS deployments. Includes a bundled OpenStreetMap snapshot fallback (`prisma/data/uralsk-roads.json`) for offline seeding.

## Tech Stack

- **Framework**: Next.js 15 (App Router, TypeScript, Tailwind CSS v4, `output: "standalone"`)
- **Mapping & Road Data**: MapLibre GL JS, Carto Positron basemap (no API key required), OpenStreetMap Overpass API
- **Database & ORM**: PostgreSQL 16 (`postgres:16-alpine`), Prisma ORM
- **Infrastructure**: Docker Compose (`db`, `app`, `caddy`), Caddy 2 with automatic Let's Encrypt HTTPS

---

## Quick Start

### Option A: Docker Compose (Recommended)

1. Create `.env` from the example template and set a strong database password:
   ```bash
   cp .env.example .env
   ```
2. Build and start the stack (on startup, `app` automatically runs `prisma migrate deploy`):
   ```bash
   docker compose up -d --build
   ```
3. Seed the Uralsk road network from OpenStreetMap (automatically falls back to `prisma/data/uralsk-roads.json` if Overpass API is unreachable):
   ```bash
   docker compose exec app npm run seed
   ```
4. Verify the application and database health:
   - Map UI: `http://localhost`
   - Health check: `http://localhost/api/health`

### Option B: Local Development (Without Docker)

1. Start a PostgreSQL 16 instance and set `DATABASE_URL` in `.env`.
2. Install dependencies, apply migrations, and seed the database:
   ```bash
   npm install
   npx prisma migrate deploy
   npm run seed
   ```
3. Start the Next.js development server:
   ```bash
   npm run dev
   ```

---

## Production VPS Deployment (Ubuntu, 1–2 GB RAM)

1. Point the DNS `A` record for `open-road.online` (and optionally `www`) to your server's IPv4 address, and allow HTTP/HTTPS traffic:
   ```bash
   sudo ufw allow 80,443/tcp
   ```
2. Install Docker and the Compose plugin:
   ```bash
   curl -fsSL https://get.docker.com | sh
   ```
3. On a 1 GB RAM VPS, add a 1 GB swap file for smoother image builds:
   ```bash
   sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   ```
4. Clone the repository and configure `.env`:
   ```bash
   cp .env.example .env
   ```
   Update `.env` with production values:
   ```env
   POSTGRES_USER=openroad
   POSTGRES_PASSWORD=your_strong_password
   POSTGRES_DB=openroad
   DATABASE_URL=postgresql://openroad:your_strong_password@db:5432/openroad?schema=public&connection_limit=5
   SITE_ADDRESS=open-road.online
   NEXT_PUBLIC_SITE_URL=https://open-road.online
   ```
5. Build, start the containers, and seed the database:
   ```bash
   docker compose up -d --build
   docker compose exec app npm run seed
   ```
   Caddy will automatically issue and renew Let's Encrypt TLS certificates for `open-road.online`, and you can verify readiness at `https://open-road.online/api/health`.

### Maintenance Commands

- **Force re-seed from scratch** (deletes existing user ratings and reports):
  ```bash
  docker compose exec app npm run seed:force
  ```
- **Create a PostgreSQL backup**:
  ```bash
  docker compose exec -T db pg_dump -U openroad openroad > backup.sql
  ```
- **Restore into a clean `postgres:16-alpine` database**:
  ```bash
  cat backup.sql | docker compose exec -T db psql -U openroad -d openroad
  ```

---

## Environment Variables

| Variable | Description | Example / Default |
| --- | --- | --- |
| `POSTGRES_USER` | PostgreSQL user used by the `db` container | `openroad` |
| `POSTGRES_PASSWORD` | PostgreSQL password (must match `DATABASE_URL`) | `change_me_strong_password` |
| `POSTGRES_DB` | PostgreSQL database name | `openroad` |
| `DATABASE_URL` | Prisma PostgreSQL connection string (`connection_limit=5` recommended for 1–2 GB VPS) | `postgresql://openroad:change_me_strong_password@db:5432/openroad?schema=public&connection_limit=5` |
| `SITE_ADDRESS` | Caddy bind address or production domain for automatic HTTPS | `:80` (local) / `open-road.online` (prod) |
| `NEXT_PUBLIC_SITE_URL` | Canonical base URL used for Next.js metadata | `http://localhost` |

Optional seeder overrides: `OVERPASS_URL`, `OVERPASS_TIMEOUT_MS`, and `OSM_FALLBACK_FILE`.

---

## API Endpoints

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Verifies PostgreSQL connectivity and returns `{ status, db, segments, uptimeSec, timestamp }`. Returns `503` if the database is unreachable. |
| `GET /api/roads` | Returns the road network as a GeoJSON `FeatureCollection` with `X-Segments-Version` header. Supports optional filtering via `?tiers=EXCELLENT,GOOD,POOR,CRITICAL`. |
| `POST /api/route` | Computes a route between `start` and `end` (`[lng, lat]`) with `mode` (`"good_and_above"` \| `"green_only"` \| `"shortest"`) and optional `strict: boolean`. Returns the GeoJSON `LineString`, ordered segment list, tier breakdown summary, and shortest-path comparison. |
| `GET /api/roads/[id]` | Returns details for a single road segment along with its 5 most recent `RoadReport` entries and total report count. |
| `PATCH /api/roads/[id]` | Updates `qualityScore` (`0–100`), optional `surfaceNote` (up to 200 chars or `null`), and optional `comment` (up to 500 chars); recalculates `qualityTier`, appends a `RoadReport`, and invalidates the cached routing graph (rate-limited to 30 requests / 10 min per IP). |

---

## License

This project is licensed under the [MIT License](./LICENSE).  
Road network geometry © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL 1.0).
