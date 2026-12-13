import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Re-keys chat threads from one-per-listing to **one per traveler ↔ host**.
 *
 * Threads used to be unique on `(traveler_id, host_id, property_id)`, so a
 * traveler who booked five listings from the same business got five separate
 * conversations with the same people. Business hosts read that as five chats
 * with one guest. `business_hosts.user_id` is UNIQUE — a host account has at
 * most one business — so keying on the host account *is* keying on the
 * business, with no extra column and no split when a property carries no
 * `business_id`.
 *
 * `property_id` and `booking_id` stay on the row, but as context (which listing
 * or stay was last discussed) rather than identity.
 *
 * Existing duplicates are merged, not dropped. Per (traveler, host) group the
 * survivor is the most recently active thread; every message from the others
 * moves onto it and the empty shells are deleted. The merge rules err toward
 * not losing signal:
 *   - blocked wins — if any merged thread was blocked the survivor stays
 *     blocked, so a merge can never silently reopen someone's inbox;
 *   - archived/muted carry over only when *every* merged thread had them set,
 *     so a merge cannot silence a thread the user was still reading;
 *   - a NULL "last read" anywhere means NULL on the survivor, and unread counts
 *     are then recomputed from the messages themselves rather than summed, so
 *     the badge always matches the thread.
 *
 * The merge is one-way: `down()` restores the old indexes but cannot un-merge
 * threads, and says so rather than pretending otherwise.
 */
export class OneConversationPerHost1784900000000 implements MigrationInterface {
  name = 'OneConversationPerHost1784900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Survivor per (traveler, host): most recently active, oldest as tiebreak.
    await queryRunner.query(`
      CREATE TEMP TABLE conv_merge_map AS
      WITH ranked AS (
        SELECT id,
               first_value(id) OVER (
                 PARTITION BY traveler_id, host_id
                 ORDER BY last_message_at DESC NULLS LAST, created_at ASC
               ) AS survivor_id
        FROM conversations
      )
      SELECT id AS from_id, survivor_id FROM ranked WHERE id <> survivor_id
    `);

    // (conversation_id, client_message_id) is UNIQUE. Two threads would only
    // hold the same client id if the app reused one, but a collision here would
    // abort the whole migration, so drop the id on the incoming copy instead —
    // it is a send-retry guard, worthless once the message has landed.
    await queryRunner.query(`
      UPDATE messages m SET client_message_id = NULL
      FROM conv_merge_map map
      WHERE m.conversation_id = map.from_id
        AND m.client_message_id IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM messages o
          WHERE o.conversation_id = map.survivor_id
            AND o.client_message_id = m.client_message_id
        )
    `);

    await queryRunner.query(`
      UPDATE messages m SET conversation_id = map.survivor_id
      FROM conv_merge_map map WHERE m.conversation_id = map.from_id
    `);

    // Reports cite a conversation; re-point them or the delete below orphans them.
    await queryRunner.query(`
      UPDATE reports r SET conversation_id = map.survivor_id
      FROM conv_merge_map map WHERE r.conversation_id = map.from_id
    `);

    // Fold per-side state onto the survivor.
    await queryRunner.query(`
      WITH grp AS (
        SELECT map.survivor_id AS sid, c.*
        FROM conv_merge_map map JOIN conversations c ON c.id = map.from_id
        UNION ALL
        SELECT c.id AS sid, c.*
        FROM conversations c
        WHERE c.id IN (SELECT DISTINCT survivor_id FROM conv_merge_map)
      ), agg AS (
        SELECT sid,
               bool_or(status = 'blocked') AS any_blocked,
               (array_agg(blocked_by_user_id) FILTER (WHERE blocked_by_user_id IS NOT NULL))[1] AS blocker,
               bool_and(traveler_archived) AS t_archived,
               bool_and(host_archived) AS h_archived,
               bool_and(traveler_muted) AS t_muted,
               bool_and(host_muted) AS h_muted,
               CASE WHEN bool_or(traveler_last_read_at IS NULL) THEN NULL
                    ELSE min(traveler_last_read_at) END AS t_read,
               CASE WHEN bool_or(host_last_read_at IS NULL) THEN NULL
                    ELSE min(host_last_read_at) END AS h_read
        FROM grp GROUP BY sid
      )
      UPDATE conversations c SET
        status = CASE WHEN agg.any_blocked THEN 'blocked' ELSE c.status END,
        blocked_by_user_id = CASE WHEN agg.any_blocked
                                  THEN COALESCE(c.blocked_by_user_id, agg.blocker)
                                  ELSE c.blocked_by_user_id END,
        traveler_archived = agg.t_archived,
        host_archived = agg.h_archived,
        traveler_muted = agg.t_muted,
        host_muted = agg.h_muted,
        traveler_last_read_at = agg.t_read,
        host_last_read_at = agg.h_read
      FROM agg WHERE c.id = agg.sid
    `);

    // Re-derive the thread preview from the merged message stream.
    await queryRunner.query(`
      UPDATE conversations c SET
        last_message_at = m.created_at,
        last_message_preview = left(coalesce(m.body, ''), 160),
        last_sender_id = m.sender_id
      FROM (
        SELECT DISTINCT ON (conversation_id)
               conversation_id, created_at, body, sender_id
        FROM messages WHERE deleted_at IS NULL
        ORDER BY conversation_id, created_at DESC
      ) m
      WHERE c.id = m.conversation_id
        AND c.id IN (SELECT DISTINCT survivor_id FROM conv_merge_map)
    `);

    // Unread badges recomputed from messages, so they cannot drift from content.
    await queryRunner.query(`
      UPDATE conversations c SET
        traveler_unread_count = (
          SELECT count(*) FROM messages m
          WHERE m.conversation_id = c.id AND m.sender_side = 'host'
            AND m.deleted_at IS NULL
            AND (c.traveler_last_read_at IS NULL OR m.created_at > c.traveler_last_read_at)
        ),
        host_unread_count = (
          SELECT count(*) FROM messages m
          WHERE m.conversation_id = c.id AND m.sender_side = 'traveler'
            AND m.deleted_at IS NULL
            AND (c.host_last_read_at IS NULL OR m.created_at > c.host_last_read_at)
        )
      WHERE c.id IN (SELECT DISTINCT survivor_id FROM conv_merge_map)
    `);

    await queryRunner.query(
      `DELETE FROM conversations WHERE id IN (SELECT from_id FROM conv_merge_map)`,
    );

    await queryRunner.query(`DROP TABLE IF EXISTS conv_merge_map`);

    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_conversations_traveler_host_property"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_conversations_traveler_host_no_property"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "uq_conversations_traveler_host" ON "conversations" ("traveler_id", "host_id")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Threads that were merged stay merged — the old rows are gone. This only
    // restores the index shape so the previous code can run again.
    await queryRunner.query(
      `DROP INDEX IF EXISTS "uq_conversations_traveler_host"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_conversations_traveler_host_property"
        ON "conversations" ("traveler_id", "host_id", "property_id")
        WHERE "property_id" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "uq_conversations_traveler_host_no_property"
        ON "conversations" ("traveler_id", "host_id")
        WHERE "property_id" IS NULL`,
    );
  }
}
