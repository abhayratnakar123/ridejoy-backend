# Changelog

All notable changes to the RideJoy backend API. Versions follow
[Semantic Versioning](https://semver.org/): `MAJOR.MINOR.PATCH`. While pre-launch we stay
on `0.x`; `1.0.0` is the public launch.

Each release is a git tag (`vX.Y.Z`) on `main` with a matching GitHub Release.

When a release changes an API the mobile app or website uses, say so under **Changed**
and name the app or website version that needs it.

## How to cut a release

1. Merge `staging` into `main` once QA passes.
2. Move the items under **Unreleased** into a new version heading below.
3. On `main`:

   ```bash
   git checkout main && git pull
   npm version minor        # or patch / major: bumps package.json, commits, tags
   git push origin main --follow-tags
   gh release create vX.Y.Z --generate-notes
   ```

Use **patch** for bug fixes only, **minor** for new features or endpoints, **major** for
breaking API changes (removed or renamed fields or endpoints).

## [Unreleased]

### Added
-

### Changed
-

### Fixed
-

## [0.2.0] - 2026-10-16

### Added
- Admin permanent delete for suspended users: `GET admin/users/:id/erasure` (preview of what
  is deleted, kept and blocking) and `POST admin/users/:id/erase` (body `{ reason }`).
  Deletes everything only the user owns and keeps shared records (bookings, reviews,
  conversations, payouts, referrals) with the user's personal data wiped. Refused with 409
  while bookings, disputes, refunds or payouts are still in progress. Writes an audit entry
  `admin.user.erase`. Needed by website v0.3.0.
- Migration `1791200000000-AddUserErasedAt`: `users.erased_at`.
- SMS via Twilio when someone gets a new chat message (person-to-person only; booking
  system messages are not texted). Best-effort; users without a phone are skipped.
- Conversation list: `blockedByUserId` and `blockedByMe` on each conversation, so the app
  can show Unblock only to the person who blocked.

### Changed
- `DELETE /users/me` and host-profile `DELETE /me` now share the admin delete routine: same
  data removed and kept, and both return 409 while something is in progress. The mobile app
  must handle that 409 and show "Deleted user" where a name is now null.
- `GET /parks` lists newest first by default. New `sort=newest`; `sort=name` and
  `sort=distance` work as before.
- Admin parks list is ordered newest first instead of by park code.

### Removed
- `docs/fairgrounds-app-handoff.md`.

## [0.1.0] - 2026-10-13

### Added
- Admin bulk edit by spreadsheet for Parks and Fairgrounds:
  `GET admin/{parks,fairgrounds}/bulk-edit/export` and
  `POST admin/{parks,fairgrounds}/bulk-edit` (multipart `file`; `commit=true` to save).
  One transaction per apply, an audit-log entry per record plus a summary entry. Editing an
  NPS-owned field on an NPS park locks that park against the nightly sync.
- `docs/fairgrounds-app-handoff.md`: Fairgrounds API guide for the mobile app.
- `CHANGELOG.md` and the release process.

### Changed
- Admin parks and fairgrounds list filters moved into a shared `filteredQuery()`, used by
  both the list and the bulk-edit export. No change to the list API.

## [0.0.1] - 2026-10-13

Baseline: the first tagged release, covering everything on `main` as of this date.

- Auth, host onboarding, listings, availability, bookings and Stripe checkout/refunds.
- Parks API: list, detail, sub-resources, `POST /parks/route` route discovery.
- Fairgrounds API: list, detail, `POST /fairgrounds/route` route discovery.
- Admin API: parks, fairgrounds, listings, bookings, users, verifications, support tickets,
  referrals, early access, settings, audit log.
