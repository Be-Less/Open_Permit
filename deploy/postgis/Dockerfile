# syntax=docker/dockerfile:1
#
# PostgreSQL 17 with PostGIS 3, for both x86-64 and ARM servers (such as
# Oracle Cloud's free Ampere machines). The postgis/postgis image is published
# for x86-64 only.
#
# Built from the official postgres image, which already uses the PostgreSQL
# project's own apt repository (apt.postgresql.org); PostGIS comes from that
# same repository. The database migrations run CREATE EXTENSION themselves.
FROM postgres:17-bookworm

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
       postgresql-17-postgis-3 \
       postgresql-17-postgis-3-scripts \
  && rm -rf /var/lib/apt/lists/*
