# syntax=docker/dockerfile:1

# ---- build: the static website ---------------------------------------------
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Portal branding is baked in at build time (see .env.example).
ARG VITE_PORTAL_NAME
ARG VITE_PORTAL_NAME_NE
ARG VITE_PORTAL_OWNER
ARG VITE_PORTAL_HELPLINE
ARG VITE_PORTAL_EMAIL
ARG VITE_PORTAL_DEMO=false
RUN npm run build

# ---- web: Caddy serves the site, proxies /api and manages HTTPS --------------
FROM caddy:2-alpine AS web
COPY --from=build /app/dist /srv
