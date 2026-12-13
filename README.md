# ridejoy-backend

RideJoy V1 backend API.

## Stack

- **Runtime:** Node 20+ (use `.nvmrc` / Volta once added)
- **Language:** TypeScript
- **Framework:** [NestJS](https://nestjs.com/) — opinionated module/DI/guards/DTO structure
- **Database:** Postgres + **PostGIS** extension (host: Render / Railway / Fly / Supabase — TBD; must support PostGIS)
- **Cache / queue:** Redis + **BullMQ** (powers all Parks sync jobs)
- **Key integrations:** Stripe Connect, Stripe PaymentIntents, Twilio, Checkr, Google Places, Firebase Cloud Messaging
- **Parks integrations:** NPS Data API, OpenStreetMap (Overpass), NPS IRMA shapefiles, **OSRM** (self-hosted, ~$10/mo for route-based discovery), **Cloudflare R2 + Workers** (park photo cache + image resizing)

## Bootstrap

This repo is currently empty. To scaffold NestJS into it:

```bash
npm i -g @nestjs/cli       # one-time, global
nest new . --package-manager npm
```

The `.gitignore` is already set up for a typical NestJS + Postgres project.

## Parks workstream (parallel from Month 1)

The Parks feature ships on `ridejoy-web` first (web is the V1 launch surface for Parks), with mobile parity as fast-follow. The backend builds a single `/api/v1/parks/*` API consumed by web, mobile, and the admin panel. Eleven new Postgres tables (PostGIS-backed), eleven scheduled BullMQ sync jobs, and twelve REST endpoints. Full design and field schemas:

- Internal design spec: `../ridejoy-docs/docs/superpowers/specs/2026-04-16-full-parks-feature-design.md`
- Client-facing build plan: `../ridejoy-docs/client-sow/v1.0/31-01-parks-api.md`
- Roadmap timing: `../ridejoy-docs/client-sow/v1.0/24-roadmap.md` §24.1.1

## Related

- Product specs, milestones, and brand system live in the sibling `ridejoy-docs/` repo
- Mobile client: `ridejoy-mobile/`
- Web (marketing + Parks product surface): `ridejoy-web/`
