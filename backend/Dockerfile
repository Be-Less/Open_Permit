# syntax=docker/dockerfile:1

# ---- build: all dependencies, generated Prisma client, compiled code --------
FROM node:24-bookworm-slim AS build
# Prisma's migration engine needs OpenSSL.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# `npm ci` also runs `prisma generate` (postinstall).
RUN npm ci
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ---- migrate: one-off job that brings the database schema up to date --------
FROM build AS migrate
CMD ["npx", "prisma", "migrate", "deploy"]

# ---- runtime: production dependencies and compiled code only ----------------
FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
# Scripts are skipped: the Prisma client is already compiled into dist, and
# argon2 loads its bundled prebuilt binary without an install step.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
# Uploaded documents live here (mounted as a volume); owned by the app user.
RUN mkdir -p storage/uploads && chown -R node:node storage && chmod 700 storage/uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
