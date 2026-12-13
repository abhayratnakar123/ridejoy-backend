import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as XLSX from 'xlsx';
import { User } from '../../users/entities/user.entity';
import { Referral } from '../../users/entities/referral.entity';
import { ReferralPartner } from '../../referrals/entities/referral-partner.entity';
import { ReferralCodeService } from '../../referrals/referral-code.service';

export type ReferrerType = 'user' | 'partner';

export interface ReferralLeaderboardRow {
  referrerId: string;
  referrerType: ReferrerType;
  referralCode: string;
  name: string | null;
  email: string | null;
  count: number;
}

export interface ReferralEdgeRow {
  id: string;
  referrerId: string;
  referrerType: ReferrerType;
  referrerCode: string;
  referrerName: string | null;
  referrerEmail: string | null;
  referredUserId: string;
  referredName: string | null;
  referredEmail: string | null;
  codeUsed: string;
  createdAt: Date;
}

export interface ReferralPartnerRow {
  id: string;
  /** Which table this referrer lives in — see REFERRER_UNION_SQL. */
  referrerType: ReferrerType;
  name: string | null;
  email: string | null;
  referralCode: string;
  referredCount: number;
  createdAt: Date;
}

/** Shape returned by the raw union before counts/cursors are massaged. */
interface RawReferrerRow extends Omit<ReferralPartnerRow, 'referredCount'> {
  referredCount: string;
  cursorTs: string;
}

export interface ImportResultRow {
  email: string;
  name: string;
  code: string;
  type: ReferrerType;
  action: 'matched_user' | 'created_partner' | 'updated_partner';
}

export interface ImportIssue {
  row: number;
  email: string;
  reason: string;
}

export interface ImportSummary {
  totalRows: number;
  usersMatched: number;
  partnersCreated: number;
  partnersUpdated: number;
  codesGenerated: number;
  /** Rows that produced no referrer at all. */
  skipped: ImportIssue[];
  /** Rows that were imported, but not exactly as the sheet asked. */
  warnings: ImportIssue[];
  records: ImportResultRow[];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CODE_RE = /^[A-Z0-9]{3,16}$/;

/**
 * Everyone who owns a referral code, in one shape.
 *
 * Codes share a single namespace across `users` and `referral_partners`, so an
 * import row whose email already belongs to an app user attaches the code to
 * that user instead of creating a partner (see `importRow`). Listing only
 * `referral_partners` therefore hid every imported ambassador who already had
 * an account — this union is what makes them visible again.
 *
 * Users qualify on `referral_partner_since`, NOT on having a code.
 * AddReferrals1783400000000 backfilled a code onto every user that existed when
 * it ran, so "has a code" is true of nearly the whole user table and listing on
 * it turned this endpoint into a user directory. The marker is set only where an
 * admin deliberately made someone a referrer — see AddReferralPartnerMarker.
 */
const REFERRER_UNION_SQL = `
  SELECT
    p.id            AS id,
    'partner'::text AS referrer_type,
    p.name          AS name,
    p.email         AS email,
    p.referral_code AS referral_code,
    p.created_at    AS created_at,
    COUNT(rf.id)    AS referred_count
  FROM referral_partners p
  LEFT JOIN referrals rf ON rf.referrer_partner_id = p.id
  GROUP BY p.id
  UNION ALL
  SELECT
    u.id,
    'user'::text,
    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), u.email),
    u.email,
    u.referral_code,
    u.created_at,
    COUNT(rf.id)
  FROM users u
  LEFT JOIN referrals rf ON rf.referrer_user_id = u.id
  WHERE u.referral_partner_since IS NOT NULL AND u.deleted_at IS NULL
  GROUP BY u.id
`;

/**
 * `cursorTs` is the timestamp rendered by Postgres itself. Both `created_at`
 * columns are `timestamp` (no zone), so round-tripping through a JS Date and
 * `toISOString()` would shift the value whenever Node's TZ differs from the
 * session's and silently skip rows at the page boundary.
 */
const REFERRER_SELECT_SQL = `
  SELECT
    r.id             AS "id",
    r.referrer_type  AS "referrerType",
    r.name           AS "name",
    r.email          AS "email",
    r.referral_code  AS "referralCode",
    r.created_at     AS "createdAt",
    r.referred_count AS "referredCount",
    to_char(r.created_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS "cursorTs"
  FROM (${REFERRER_UNION_SQL}) r
`;

function encodeReferrerCursor(row: RawReferrerRow): string {
  return Buffer.from(`${row.cursorTs}|${row.id}`).toString('base64');
}

function decodeReferrerCursor(cursor: string): { ts: string; id: string } {
  const [ts, id] = Buffer.from(cursor, 'base64').toString('utf8').split('|');
  if (!ts || !id) throw new BadRequestException('Invalid cursor.');
  return { ts, id };
}

function toPartnerRow(row: RawReferrerRow): ReferralPartnerRow {
  return {
    id: row.id,
    referrerType: row.referrerType,
    name: row.name,
    email: row.email,
    referralCode: row.referralCode,
    referredCount: Number(row.referredCount),
    createdAt: row.createdAt,
  };
}

/** Normalize a header cell to a lookup key: lowercase, alphanumerics only. */
function headerKey(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Accepted spellings for each logical column.
const NAME_KEYS = new Set(['name', 'fullname', 'firstname']);
const EMAIL_KEYS = new Set(['email', 'emailaddress', 'mail']);
const CODE_KEYS = new Set([
  'code',
  'refercode',
  'refercode',
  'referralcode',
  'refcode',
]);

@Injectable()
export class AdminReferralsService {
  constructor(
    @InjectRepository(Referral)
    private readonly referrals: Repository<Referral>,
    @InjectRepository(ReferralPartner)
    private readonly partners: Repository<ReferralPartner>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly codeService: ReferralCodeService,
  ) {}

  /**
   * "Who brings the most users" — every referrer (user or partner) ranked by
   * how many people they've brought on. Top `limit` only.
   */
  /**
   * Referrers ranked by users brought on.
   *
   * Paged by offset rather than keyset: the ordering key is an aggregate
   * (`COUNT(*)`) computed by the same GROUP BY, so there's no stable row value
   * to anchor a keyset cursor on. The opaque cursor is the base64 of the next
   * row offset.
   */
  async leaderboard(
    limit = 50,
    cursor?: string,
  ): Promise<{
    data: ReferralLeaderboardRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const decoded = cursor
      ? parseInt(Buffer.from(cursor, 'base64').toString('utf8'), 10)
      : 0;
    const offset = Number.isFinite(decoded) && decoded > 0 ? decoded : 0;

    const rows = await this.referrals
      .createQueryBuilder('rf')
      .leftJoin('users', 'u', 'u.id = rf.referrer_user_id')
      .leftJoin('referral_partners', 'p', 'p.id = rf.referrer_partner_id')
      .select(
        'COALESCE(rf.referrer_user_id, rf.referrer_partner_id)',
        'referrerId',
      )
      .addSelect(
        "CASE WHEN rf.referrer_user_id IS NOT NULL THEN 'user' ELSE 'partner' END",
        'referrerType',
      )
      .addSelect('COALESCE(u.referral_code, p.referral_code)', 'referralCode')
      .addSelect('COALESCE(u.email, p.email)', 'email')
      .addSelect(
        "COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), p.name)",
        'name',
      )
      .addSelect('COUNT(*)', 'count')
      .groupBy('rf.referrer_user_id')
      .addGroupBy('rf.referrer_partner_id')
      .addGroupBy('u.referral_code')
      .addGroupBy('p.referral_code')
      .addGroupBy('u.email')
      .addGroupBy('p.email')
      .addGroupBy('u.first_name')
      .addGroupBy('u.last_name')
      .addGroupBy('p.name')
      .orderBy('count', 'DESC')
      // Tiebreaker on the referrer id expression itself — ordering by the
      // "referrerId" alias fails because Postgres folds the unquoted name to
      // lowercase and can't match the case-sensitive alias.
      .addOrderBy(
        'COALESCE(rf.referrer_user_id, rf.referrer_partner_id)',
        'ASC',
      )
      // Over-fetch by one to detect whether another page exists.
      .limit(limit + 1)
      .offset(offset)
      .getRawMany<Omit<ReferralLeaderboardRow, 'count'> & { count: string }>();

    // One leaderboard row per referrer, so the total is the number of distinct
    // referrers — the same grouping key the query above collapses on. Counted
    // separately rather than via getCount(), which strips the GROUP BY and
    // would return the referral count instead.
    const totalRow = await this.referrals
      .createQueryBuilder('rf')
      .select(
        'COUNT(DISTINCT COALESCE(rf.referrer_user_id, rf.referrer_partner_id))',
        'count',
      )
      .getRawOne<{ count: string }>();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const next_cursor = hasMore
      ? Buffer.from(String(offset + limit)).toString('base64')
      : null;

    return {
      data: page.map((r) => ({ ...r, count: Number(r.count) })),
      next_cursor,
      total: Number(totalRow?.count ?? 0),
    };
  }

  /**
   * The full who-referred-whom log, newest first, keyset-paginated on
   * `(created_at DESC, id DESC)`.
   */
  async list(
    cursor?: string,
    limit = 50,
  ): Promise<{
    data: ReferralEdgeRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const qb = this.referrals
      .createQueryBuilder('rf')
      .leftJoin('users', 'u', 'u.id = rf.referrer_user_id')
      .leftJoin('referral_partners', 'p', 'p.id = rf.referrer_partner_id')
      .innerJoin('users', 'du', 'du.id = rf.referred_user_id')
      .select('rf.id', 'id')
      .addSelect(
        'COALESCE(rf.referrer_user_id, rf.referrer_partner_id)',
        'referrerId',
      )
      .addSelect(
        "CASE WHEN rf.referrer_user_id IS NOT NULL THEN 'user' ELSE 'partner' END",
        'referrerType',
      )
      .addSelect('COALESCE(u.referral_code, p.referral_code)', 'referrerCode')
      .addSelect(
        "COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.first_name, u.last_name)), ''), p.name)",
        'referrerName',
      )
      .addSelect('COALESCE(u.email, p.email)', 'referrerEmail')
      .addSelect('rf.referred_user_id', 'referredUserId')
      .addSelect(
        "NULLIF(TRIM(CONCAT_WS(' ', du.first_name, du.last_name)), '')",
        'referredName',
      )
      .addSelect('du.email', 'referredEmail')
      .addSelect('rf.code_used', 'codeUsed')
      .addSelect('rf.created_at', 'createdAt')
      .orderBy('rf.created_at', 'DESC')
      .addOrderBy('rf.id', 'DESC')
      .limit(limit + 1);

    // Counted before the cursor clause so the total holds steady as the admin
    // pages forward.
    const total = await qb.clone().getCount();

    if (cursor) {
      const [createdAt, id] = Buffer.from(cursor, 'base64')
        .toString('utf8')
        .split('|');
      qb.andWhere(
        '(rf.created_at, rf.id) < (CAST(:ts AS timestamptz), CAST(:id AS uuid))',
        { ts: createdAt, id },
      );
    }

    const rows = await qb.getRawMany<ReferralEdgeRow>();
    const hasMore = rows.length > limit;
    const data = hasMore ? rows.slice(0, limit) : rows;
    const last = data[data.length - 1];
    const next_cursor =
      hasMore && last
        ? Buffer.from(
            `${new Date(last.createdAt).toISOString()}|${last.id}`,
          ).toString('base64')
        : null;

    return { data, next_cursor, total };
  }

  /**
   * Every code owner — imported ambassadors *and* app users the import matched
   * to an existing account — with a live count of users each has brought on.
   * Keyset-paginated on `(created_at DESC, id DESC)`. Pass `type` to narrow to
   * one side of the union.
   */
  async listPartners(
    search?: string,
    cursor?: string,
    limit = 50,
    type?: ReferrerType,
  ): Promise<{
    data: ReferralPartnerRow[];
    next_cursor: string | null;
    total: number;
  }> {
    const params: unknown[] = [];
    const conditions: string[] = [];

    if (type) {
      params.push(type);
      conditions.push(`r.referrer_type = $${params.length}`);
    }

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(r.email ILIKE $${params.length} OR r.name ILIKE $${params.length})`,
      );
    }

    // Snapshot the filter-only predicate: the cursor clause is appended next,
    // and the total must not shrink as the admin pages forward.
    const filterConditions = [...conditions];
    const filterParams = [...params];

    if (cursor) {
      const { ts, id } = decodeReferrerCursor(cursor);
      params.push(ts, id);
      conditions.push(
        `(r.created_at, r.id) < (CAST($${params.length - 1} AS timestamp), CAST($${params.length} AS uuid))`,
      );
    }

    params.push(limit + 1);

    const rows: RawReferrerRow[] = await this.partners.query(
      `${REFERRER_SELECT_SQL}
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT $${params.length}`,
      params,
    );

    const countRows: Array<{ count: string }> = await this.partners.query(
      `SELECT COUNT(*) AS count FROM (${REFERRER_SELECT_SQL}
       ${filterConditions.length ? `WHERE ${filterConditions.join(' AND ')}` : ''}) c`,
      filterParams,
    );

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];

    return {
      data: page.map(toPartnerRow),
      next_cursor: hasMore && last ? encodeReferrerCursor(last) : null,
      total: Number(countRows[0]?.count ?? 0),
    };
  }

  /**
   * Every referrer with their referred-user count, unpaginated, for a
   * "download the full list with codes" export. Capped to keep the response
   * bounded.
   */
  async exportPartners(): Promise<{ data: ReferralPartnerRow[] }> {
    const rows: RawReferrerRow[] = await this.partners.query(
      `${REFERRER_SELECT_SQL}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT 10000`,
    );

    return { data: rows.map(toPartnerRow) };
  }

  /**
   * Bulk-import referrers from an uploaded spreadsheet (`name, email, code`).
   * A row whose email matches an app user attaches the code to that user;
   * otherwise a referral_partner is upserted. Missing codes are auto-generated;
   * every code is kept unique across users and partners. Bad rows are skipped
   * and reported, never fatal.
   */
  async importFromFile(file?: Express.Multer.File): Promise<ImportSummary> {
    if (!file?.buffer?.length) {
      throw new BadRequestException('No file uploaded.');
    }

    let rows: Record<string, unknown>[];
    try {
      const workbook = XLSX.read(file.buffer, { type: 'buffer' });
      const sheetName = workbook.SheetNames[0];
      const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
      if (!sheet) throw new Error('empty');
      rows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
    } catch {
      throw new BadRequestException(
        'Could not read the spreadsheet. Upload a valid .xlsx, .xls, or .csv file.',
      );
    }

    const summary: ImportSummary = {
      totalRows: rows.length,
      usersMatched: 0,
      partnersCreated: 0,
      partnersUpdated: 0,
      codesGenerated: 0,
      skipped: [],
      warnings: [],
      records: [],
    };

    const seenEmails = new Set<string>();

    for (let i = 0; i < rows.length; i++) {
      const rowNum = i + 2; // 1-based, +1 for the header row
      const cells = this.mapRow(rows[i]);
      const email = cells.email.trim().toLowerCase();
      const name = cells.name.trim().slice(0, 120);
      const providedCode = cells.code.trim().toUpperCase();

      if (!email || !EMAIL_RE.test(email)) {
        summary.skipped.push({
          row: rowNum,
          email,
          reason: 'Missing or invalid email',
        });
        continue;
      }
      if (seenEmails.has(email)) {
        summary.skipped.push({
          row: rowNum,
          email,
          reason: 'Duplicate email in file',
        });
        continue;
      }
      seenEmails.add(email);

      if (providedCode && !CODE_RE.test(providedCode)) {
        summary.skipped.push({
          row: rowNum,
          email,
          reason: 'Invalid code (use 3–16 letters/numbers)',
        });
        continue;
      }

      try {
        await this.importRow(email, name, providedCode, rowNum, summary);
      } catch (err) {
        summary.skipped.push({
          row: rowNum,
          email,
          reason: (err as Error).message || 'Unexpected error',
        });
      }
    }

    return summary;
  }

  /** Process a single validated import row against the DB. */
  private async importRow(
    email: string,
    name: string,
    providedCode: string,
    rowNum: number,
    summary: ImportSummary,
  ): Promise<void> {
    const user = await this.users.findOne({ where: { email } });

    if (user) {
      const code = await this.resolveImportCode(
        providedCode,
        user.referralCode,
        { userId: user.id },
        rowNum,
        email,
        summary,
      );
      // Being in the sheet is what makes someone a partner — the code alone
      // doesn't, since every pre-existing user was backfilled one. Stamped only
      // on the first import so the date stays meaningful on re-import.
      const patch: Partial<User> = {};
      if (code !== user.referralCode) patch.referralCode = code;
      if (!user.referralPartnerSince) patch.referralPartnerSince = new Date();
      if (Object.keys(patch).length > 0) {
        await this.users.update(user.id, patch);
      }
      summary.usersMatched++;
      summary.records.push({
        email,
        name: name || [user.firstName, user.lastName].filter(Boolean).join(' '),
        code,
        type: 'user',
        action: 'matched_user',
      });
      return;
    }

    const existing = await this.partners.findOne({ where: { email } });

    const code = await this.resolveImportCode(
      providedCode,
      existing?.referralCode ?? null,
      { partnerId: existing?.id },
      rowNum,
      email,
      summary,
    );

    if (existing) {
      await this.partners.update(existing.id, {
        name: name || existing.name,
        referralCode: code,
      });
      summary.partnersUpdated++;
      summary.records.push({
        email,
        name: name || existing.name,
        code,
        type: 'partner',
        action: 'updated_partner',
      });
    } else {
      await this.partners.insert({
        name: name || email,
        email,
        referralCode: code,
      });
      summary.partnersCreated++;
      summary.records.push({
        email,
        name: name || email,
        code,
        type: 'partner',
        action: 'created_partner',
      });
    }
  }

  /**
   * Decide which code an import row ends up with: the requested one if it's
   * free, otherwise whatever the record already had, otherwise a fresh one.
   *
   * A collision used to skip the row entirely, which left that person with no
   * code at all — strictly worse than giving them a different one, since the
   * point of the import is to make everyone referable. The collision is
   * reported in `summary.warnings` so an admin can reconcile the sheet.
   *
   * `except` identifies the record itself so re-importing an unchanged sheet
   * doesn't count a record's own code as a collision.
   */
  private async resolveImportCode(
    requested: string,
    current: string | null,
    except: { userId?: string; partnerId?: string },
    rowNum: number,
    email: string,
    summary: ImportSummary,
  ): Promise<string> {
    if (requested) {
      if (!(await this.codeService.isCodeTaken(requested, except))) {
        return requested;
      }
      summary.warnings.push({
        row: rowNum,
        email,
        reason: current
          ? `Code ${requested} is already in use — kept existing code ${current}`
          : `Code ${requested} is already in use — generated a new code instead`,
      });
    }

    if (current) return current;

    const generated = await this.codeService.generateUniqueCode();
    summary.codesGenerated++;
    return generated;
  }

  /** Pull name/email/code out of a sheet row regardless of header spelling. */
  private mapRow(row: Record<string, unknown>): {
    name: string;
    email: string;
    code: string;
  } {
    const out = { name: '', email: '', code: '' };
    for (const [rawKey, value] of Object.entries(row)) {
      const key = headerKey(rawKey);
      const str = value == null ? '' : String(value);
      if (!out.email && EMAIL_KEYS.has(key)) out.email = str;
      else if (!out.name && NAME_KEYS.has(key)) out.name = str;
      else if (!out.code && CODE_KEYS.has(key)) out.code = str;
    }
    return out;
  }
}
