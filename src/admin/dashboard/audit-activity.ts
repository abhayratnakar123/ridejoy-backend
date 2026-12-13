import { DataSource } from 'typeorm';
import { AdminAuditLog } from '../audit/audit-log.entity';

/**
 * Turns raw audit rows into something a reviewer can read.
 *
 * The log stores `(targetType, targetId)` because that's what survives a record
 * being renamed or deleted — but "id_verification 3f2a8c91-…" tells an admin
 * nothing. This resolves each target to the name behind it (the person, the
 * listing, the park) in one batched query per type, so a ten-row feed costs a
 * handful of queries rather than ten round-trips.
 */

export interface ActivityEntry {
  id: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  /** Name of the thing acted on — user, listing, park. Null when it's gone or unnamed. */
  targetLabel: string | null;
  /** Who did it. */
  adminUserId: string;
  adminEmail: string | null;
  /**
   * What changed, as the action recorded it — a `{ from, to }` transition, the
   * fields a settings patch carried, the user a badge moved to. The column was
   * written on every action and read back by nothing, so "what exactly did that
   * admin change?" had an answer in the database and none in the console.
   * Shape is per-action; the audit-log page renders the common ones and falls
   * back to the raw object.
   */
  payload: unknown;
  reason: string | null;
  ipAddress: string | null;
  created_at: string;
}

interface PersonRow {
  email: string | null;
  first_name: string | null;
  last_name: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "Jane Rider", falling back to the email, then nothing. */
function personLabel(row: Partial<PersonRow> | undefined): string | null {
  if (!row) return null;
  const name = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
  return name || row.email || null;
}

/**
 * SQL per target type. Each returns `key` (matching the stored `targetId`) and
 * the columns `label` needs. Types absent from here fall back to the raw
 * `targetId` only when it is already human-readable — see `resolveActivity`.
 */
const RESOLVERS: Record<
  string,
  {
    /** Ids are UUIDs unless this says otherwise (parks key on `park_code`). */
    textKey?: boolean;
    sql: string;
    label: (row: Record<string, string | null>) => string | null;
  }
> = {
  user: {
    sql: `SELECT id AS key, email, first_name, last_name FROM users WHERE id = ANY($1::uuid[])`,
    label: (r) => personLabel(r as Partial<PersonRow>),
  },
  id_verification: {
    sql: `SELECT v.id AS key, u.email, u.first_name, u.last_name
          FROM id_verifications v LEFT JOIN users u ON u.id = v.user_id
          WHERE v.id = ANY($1::uuid[])`,
    label: (r) => personLabel(r as Partial<PersonRow>),
  },
  business_profile: {
    // The business name lives on business_hosts; bp.business_name is legacy and
    // usually null, so fall through it to the owner.
    sql: `SELECT bp.id AS key,
                 COALESCE(bh.business_name, bp.business_name) AS business_name,
                 u.email, u.first_name, u.last_name
          FROM business_profiles bp
          LEFT JOIN business_hosts bh ON bh.user_id = bp.user_id
          LEFT JOIN users u ON u.id = bp.user_id
          WHERE bp.id = ANY($1::uuid[])`,
    label: (r) => r.business_name || personLabel(r as Partial<PersonRow>),
  },
  listing: {
    sql: `SELECT id AS key, title FROM listings WHERE id = ANY($1::uuid[])`,
    label: (r) => r.title,
  },
  fairground: {
    sql: `SELECT id AS key, name FROM fairgrounds WHERE id = ANY($1::uuid[])`,
    label: (r) => r.name,
  },
  cancellation_policy: {
    // `host_id` is on the row for both scopes, so the host is reachable even on
    // an account-wide policy, which has no property to join through.
    sql: `SELECT p.id AS key, p.scope::text AS scope, pr.title, u.email, u.first_name, u.last_name
          FROM cancellation_policies p
          LEFT JOIN properties pr ON pr.id = p.property_id
          LEFT JOIN users u ON u.id = p.host_id
          WHERE p.id = ANY($1::uuid[])`,
    label: (r) => {
      const host = personLabel(r as Partial<PersonRow>);
      if (r.scope === 'host') {
        return host ? `Account default — ${host}` : 'Account default';
      }
      if (r.title && host) return `${r.title} — ${host}`;
      return r.title || host;
    },
  },
  refund_adjudication: {
    sql: `SELECT a.id AS key, l.title, u.email, u.first_name, u.last_name
          FROM booking_refund_adjudications a
          LEFT JOIN bookings b ON b.id = a.booking_id
          LEFT JOIN listings l ON l.id = b.listing_id
          LEFT JOIN users u ON u.id = b.traveler_id
          WHERE a.id = ANY($1::uuid[])`,
    label: (r) => {
      const traveler = personLabel(r as Partial<PersonRow>);
      if (r.title && traveler) return `${r.title} — ${traveler}`;
      return r.title || traveler;
    },
  },
  booking: {
    sql: `SELECT b.id AS key, l.title, u.email, u.first_name, u.last_name
          FROM bookings b
          LEFT JOIN listings l ON l.id = b.listing_id
          LEFT JOIN users u ON u.id = b.traveler_id
          WHERE b.id = ANY($1::uuid[])`,
    label: (r) => {
      const traveler = personLabel(r as Partial<PersonRow>);
      if (r.title && traveler) return `${r.title} — ${traveler}`;
      return r.title || traveler;
    },
  },
  review: {
    sql: `SELECT r.id AS key, u.email, u.first_name, u.last_name
          FROM reviews r LEFT JOIN users u ON u.id = r.author_id
          WHERE r.id = ANY($1::uuid[])`,
    label: (r) => {
      const author = personLabel(r as Partial<PersonRow>);
      return author ? `review by ${author}` : null;
    },
  },
  contact_ticket: {
    // Had no resolver, so every support-ticket entry in the audit log rendered
    // the literal text "Not found" — while /admin/contact/{id} existed and
    // would have opened it.
    sql: `SELECT id AS key, ticket_number, subject
          FROM contact_queries WHERE id = ANY($1::uuid[])`,
    label: (r) => {
      if (r.ticket_number && r.subject)
        return `${r.ticket_number} — ${r.subject}`;
      return r.ticket_number || r.subject;
    },
  },
  report: {
    sql: `SELECT rp.id AS key, u.email, u.first_name, u.last_name
          FROM reports rp LEFT JOIN users u ON u.id = rp.reported_user_id
          WHERE rp.id = ANY($1::uuid[])`,
    label: (r) => {
      const reported = personLabel(r as Partial<PersonRow>);
      return reported ? `report against ${reported}` : null;
    },
  },
  badge: {
    sql: `SELECT id AS key, name FROM badges WHERE id = ANY($1::uuid[])`,
    label: (r) => r.name,
  },
  property: {
    sql: `SELECT id AS key, title FROM properties WHERE id = ANY($1::uuid[])`,
    label: (r) => r.title,
  },
  park: {
    textKey: true,
    sql: `SELECT park_code AS key, full_name FROM parks WHERE park_code = ANY($1::text[])`,
    label: (r) => r.full_name,
  },
};

/**
 * Target types whose id is already a name rather than an opaque key — the parks
 * sync stores the job name ("parks-sync-photos"), which reads fine as-is.
 */
const READABLE_IDS = new Set(['sync_job']);

/**
 * Types with exactly one record, where the stored id is a marker rather than a
 * key — platform settings audit as `platform_settings:singleton`. There is
 * nothing to look up, so the type itself is the label. Without this the rows
 * rendered as "Not found", which reads like a deleted record rather than the
 * fee change it actually was.
 */
const SINGLETON_LABELS: Record<string, string> = {
  platform_settings: 'Marketplace settings',
};

export async function resolveActivity(
  dataSource: DataSource,
  rows: AdminAuditLog[],
): Promise<ActivityEntry[]> {
  // Group the ids we need, per type, so each type costs one query.
  const idsByType = new Map<string, Set<string>>();
  for (const row of rows) {
    if (!row.targetType || !row.targetId) continue;
    const resolver = RESOLVERS[row.targetType];
    if (!resolver) continue;
    // A non-UUID id would blow up the `::uuid[]` cast rather than miss.
    if (!resolver.textKey && !UUID.test(row.targetId)) continue;
    const ids = idsByType.get(row.targetType) ?? new Set<string>();
    ids.add(row.targetId);
    idsByType.set(row.targetType, ids);
  }

  const labels = new Map<string, string>();
  const adminEmails = new Map<string, string>();

  await Promise.all([
    ...[...idsByType].map(async ([type, ids]) => {
      const resolver = RESOLVERS[type];
      const found: Array<Record<string, string | null>> =
        await dataSource.query(resolver.sql, [[...ids]]);
      for (const row of found) {
        const label = resolver.label(row);
        if (row.key && label) labels.set(`${type}:${row.key}`, label);
      }
    }),
    (async () => {
      const adminIds = [
        ...new Set(
          rows.map((r) => r.adminUserId).filter((id) => UUID.test(id)),
        ),
      ];
      if (adminIds.length === 0) return;
      const found: Array<{ id: string; email: string | null }> =
        await dataSource.query(
          `SELECT id, email FROM users WHERE id = ANY($1::uuid[])`,
          [adminIds],
        );
      for (const row of found)
        if (row.email) adminEmails.set(row.id, row.email);
    })(),
  ]);

  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    targetLabel:
      (row.targetType && row.targetId
        ? (labels.get(`${row.targetType}:${row.targetId}`) ??
          SINGLETON_LABELS[row.targetType] ??
          (READABLE_IDS.has(row.targetType) ? row.targetId : null))
        : null) ?? null,
    adminUserId: row.adminUserId,
    adminEmail: adminEmails.get(row.adminUserId) ?? null,
    payload: row.payload ?? null,
    reason: row.reason,
    ipAddress: row.ipAddress,
    created_at: row.createdAt.toISOString(),
  }));
}
