import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { AppPlatform } from '../dto/app-version-query.dto';

/**
 * One row per platform: the store version and force-update switch every mobile
 * client reads on launch. Replaces the old `config/app-version.json`, so ops can
 * flip `update_required` with a single UPDATE instead of a redeploy.
 *
 * `platform` is the primary key rather than a surrogate uuid. There are exactly
 * two rows, and a second 'android' row would make the read ambiguous with no
 * principled winner — the PK makes that state unrepresentable.
 */
@Entity('app_versions')
export class AppVersion {
  @PrimaryColumn({ type: 'varchar', length: 16 })
  platform!: AppPlatform;

  @Column({ type: 'varchar', length: 32, name: 'latest_version' })
  latestVersion!: string;

  /**
   * Kill switch. Forces every client on this platform to update regardless of
   * the version it reports, so treat an UPDATE here as a production change.
   */
  @Column({ type: 'boolean', name: 'update_required', default: false })
  updateRequired!: boolean;

  @Column({ type: 'text', name: 'store_url', nullable: true })
  storeUrl!: string | null;

  @Column({ type: 'text', name: 'release_notes', nullable: true })
  releaseNotes!: string | null;

  /**
   * Maintained by TypeORM on entity saves. A hand-written `UPDATE` via psql will
   * not refresh it — there is no trigger — so don't read it as a guaranteed
   * "last changed" audit value.
   */
  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
