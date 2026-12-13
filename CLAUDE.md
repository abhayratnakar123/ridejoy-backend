# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Run / build
npm run start:dev          # NestJS watch mode → http://localhost:3000, prefix /api/v1, Swagger at /api/docs
npm run build              # nest build → dist/
npm run start:prod         # node dist/src/main (Railway start command; migrations auto-run on boot via migrationsRun: true)

# Tests (Jest)
npm test                   # all unit specs (rootDir = src, *.spec.ts)
npm test -- path/to/file.spec.ts          # single file
npm test -- -t "describe or it name"      # single test by name
npm run test:watch
npm run test:cov
npm run test:e2e           # uses test/jest-e2e.json (rootDir = ., supertest)

# Lint / format
npm run lint               # eslint --fix on src/apps/libs/test
npm run format             # prettier write src/test

# DB — TypeORM (single ORM for everything)
npm run migration:generate -- src/migrations/<Name>   # diff-based, requires DATABASE_URL
npm run migration:run                                 # apply pending migrations
npm run migration:revert                              # revert last migration
npm run seed:roles                                    # scripts/seed-roles.ts (4 roles)
npm run seed:forms                                    # scripts/seed-forms.ts (host-onboarding form)

# One-shot scripts
npm run sync:parks         # scripts/sync-parks-now.ts (NPS sync without Redis/BullMQ)
```

Local infra: `docker-compose up -d` starts Postgres+PostGIS (5432) and Redis. **Redis is mapped to host port 6381, not 6379** — `REDIS_URL` must reflect that. Required env: `DATABASE_URL`, `NPS_API_KEY`, `ADMIN_JWT_SECRET` (≥32 chars). See `src/config/env.schema.ts` for the full Zod-validated env contract.

## Architecture

NestJS monolith (Nest 11, Node ≥20). Single `AppModule` composes ~20 feature modules. Bootstrap (`src/main.ts`) sets global prefix `api/v1`, global `ValidationPipe` (`whitelist + forbidNonWhitelisted + transform`), `ClassSerializerInterceptor` with `excludeExtraneousValues`, and three global custom artifacts: `HttpExceptionFilter`, `LoggingInterceptor`, `ResponseInterceptor` (under `src/common/`). CORS reads a comma-separated `CORS_ALLOWED_ORIGINS`.

### Single ORM: TypeORM

This codebase uses **TypeORM exclusively** against Postgres+PostGIS. Migrations live in `src/migrations/` (13 migrations on a fresh DB: PostGIS extension + 11 parks tables + 1 consolidated rich-schema migration covering all v1 domain tables). Entities are co-located with the modules that own them. Migrations apply automatically on boot via `migrationsRun: true` in `src/db/db.module.ts`.

When adding a feature: define the entity, generate a migration via `npm run migration:generate -- src/migrations/<Name>`, hand-review the generated DDL, run `npm run migration:run` locally, commit. The `start:prod` script runs `node dist/src/main` and migrations apply during app boot.

Enums in entities use the const-object + type alias pattern so they remain runtime-usable for `class-validator` `@IsEnum(X)` and `@nestjs/swagger` `@ApiProperty({ enum: X })`:

```typescript
export const HostType = { individual: 'individual', business: 'business', non_profit: 'non_profit' } as const;
export type HostType = typeof HostType[keyof typeof HostType];
```

The `dist/src/main` entrypoint (note the `src/` segment) is a quirk of `tsconfig.build.json`'s `rootDir` setting; safe to leave for now, can simplify in V1.1.

### Module composition (src/app.module.ts)

Two folder roots, both TypeORM-backed:
- **`src/<domain>/`** — parks, users, listings, bookings, verifications, reports, reviews, badges, admin, sync, db, config.
- **`src/modules/<domain>/`** — v1 modules (auth, host-profile, business-host, business-profile, forms, properties, cohosts). `src/services/` holds shared integrations (s3, cloudinary, checkr, twilio, email).

The split is historical (legacy vs ridejoy-v1) and may be unified in V1.1 cleanup.

**Two modules are currently commented out in `AppModule`: `SyncModule` and `AdminModule`** — both depend on BullMQ/Redis. Do not assume queue-driven sync runs in dev; for ad-hoc NPS sync use `npm run sync:parks` instead. Re-enable these imports only when the deploy target actually has Redis.

### Two JWT realms

Admin auth and user auth are deliberately separate:
- `ADMIN_JWT_SECRET` (required, ≥32 chars) — used by `src/admin/auth/`, audience `admin`.
- `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` + `JWT_ACCESS_TTL` / `JWT_REFRESH_TTL` — used by `src/modules/auth/` for travelers/hosts.

Don't unify them. Tokens minted in one realm must never validate in the other.

### Auth flows — pessimistic locking on refresh-token rotation

`src/modules/auth/auth.service.ts` wraps multi-write flows in `dataSource.transaction()`. Refresh-token rotation specifically uses `setLock('pessimistic_write')` on the stored token row to prevent the double-issue race that an unguarded rotation flow would have. Password reset (phone + email variants) and OTP-confirm flows also wrap in transactions so a partial failure can't leave the user in a half-reset state. When editing auth, preserve these transaction boundaries.

### Parks subsystem (active Phase 3 focus)

`src/parks/` exposes the read API (`/api/v1/parks`, `/parks/:parkCode`, `/parks/:parkCode/{campgrounds,trails,places,things-to-do,visitor-centers,webcams,alerts}`, `POST /parks/route` for route-based discovery). Eleven `*.entity.ts` files, all PostGIS-backed (`geometry(Point)` and `geometry(MultiPolygon)`).

`src/sync/` ingests them: `sync.scheduler.ts` (BullMQ schedules) → `jobs/sync-nps-*.processor.ts` (one processor per dataset) → upserts via TypeORM. External clients live in `sync/nps/` (NPS Data API + IRMA boundary client) and `sync/osm/` (Overpass + OSRM for routing).

Design spec: `../ridejoy-docs/docs/superpowers/specs/2026-04-16-full-parks-feature-design.md`. Client SOW: `../ridejoy-docs/client-sow/v1.0/31-01-parks-api.md`.

### Validation & DTOs

DTOs use `class-validator` + `class-transformer`; the global `ValidationPipe` rejects extra properties. Env is validated separately with **Zod** (`src/config/env.schema.ts`) — add new env vars there, not directly in `ConfigService` calls. Swagger is auto-built in `main.ts`; tag annotations on controllers feed into it.

### Tests

Jest is configured **inside `package.json`** with `rootDir: "src"` and `testRegex: ".*\\.spec\\.ts$"` — unit tests sit next to the code they cover. E2E tests live in `test/` with their own `test/jest-e2e.json`. `parks.e2e-spec.ts` is the existing pattern for HTTP-level coverage.

<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **ridejoy-backend** (8133 symbols, 16165 relationships, 260 execution flows). Use the GitNexus MCP tools to understand code, assess impact, and navigate safely.

> If any GitNexus tool warns the index is stale, run `npx gitnexus analyze` in terminal first.

## Always Do

- **MUST run impact analysis before editing any symbol.** Before modifying a function, class, or method, run `gitnexus_impact({target: "symbolName", direction: "upstream"})` and report the blast radius (direct callers, affected processes, risk level) to the user.
- **MUST run `gitnexus_detect_changes()` before committing** to verify your changes only affect expected symbols and execution flows.
- **MUST warn the user** if impact analysis returns HIGH or CRITICAL risk before proceeding with edits.
- When exploring unfamiliar code, use `gitnexus_query({query: "concept"})` to find execution flows instead of grepping. It returns process-grouped results ranked by relevance.
- When you need full context on a specific symbol — callers, callees, which execution flows it participates in — use `gitnexus_context({name: "symbolName"})`.

## Never Do

- NEVER edit a function, class, or method without first running `gitnexus_impact` on it.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis.
- NEVER rename symbols with find-and-replace — use `gitnexus_rename` which understands the call graph.
- NEVER commit changes without running `gitnexus_detect_changes()` to check affected scope.

## Resources

| Resource | Use for |
|----------|---------|
| `gitnexus://repo/ridejoy-backend/context` | Codebase overview, check index freshness |
| `gitnexus://repo/ridejoy-backend/clusters` | All functional areas |
| `gitnexus://repo/ridejoy-backend/processes` | All execution flows |
| `gitnexus://repo/ridejoy-backend/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
|------|---------------------|
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->
