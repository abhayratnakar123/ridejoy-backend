import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import dataSource from '../ormconfig';
import { BadgesService } from '../src/badges/badges.service';
import { Badge } from '../src/badges/entities/badge.entity';
import { UserBadge } from '../src/badges/entities/user-badge.entity';
import { Review } from '../src/reviews/entities/review.entity';
import { Booking } from '../src/bookings/entities/booking.entity';
import { Property } from '../src/modules/properties/entities/property.entity';
import { User } from '../src/users/entities/user.entity';
import { PushService } from '../src/services/push/push.service';
import { DeviceToken } from '../src/services/push/entities/device-token.entity';
import { Notification } from '../src/notifications/entities/notification.entity';
import { NotificationsService } from '../src/notifications/notifications.service';

/**
 * Badge engine smoke test — runs the REAL BadgesService against the DB in
 * DATABASE_URL for one user, exactly like the app does when they open their
 * badge screen (GET /me/badges).
 *
 *   npx ts-node scripts/smoke-badges.ts user@example.com   # by email
 *   npx ts-node scripts/smoke-badges.ts                    # oldest account
 *   npx ts-node scripts/smoke-badges.ts --dry              # progress only, no awards
 *
 * Without --dry it AWARDS any badge the user has actually earned (idempotent —
 * same as the app would do on their next badge-screen visit).
 */
(async () => {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const email = args.find((a) => !a.startsWith('--'));

  const ds = await dataSource.initialize();
  try {
    const users = ds.getRepository(User);
    const user = await users.findOne({
      where: email ? { email } : {},
      order: { createdAt: 'ASC' },
    });
    if (!user) throw new Error(`No user found${email ? ` for ${email}` : ''}`);

    // Same wiring the app does; PushService mocks to console when
    // FIREBASE_SERVICE_ACCOUNT_JSON is unset (onModuleInit not called here).
    const push = new PushService(
      new ConfigService(),
      ds.getRepository(DeviceToken),
      new NotificationsService(ds.getRepository(Notification)),
    );
    const svc = new BadgesService(
      ds.getRepository(Badge),
      ds.getRepository(UserBadge),
      ds.getRepository(Review),
      ds.getRepository(Booking),
      ds.getRepository(Property),
      users,
      push,
    );

    console.log(
      `User: ${user.email ?? user.phone} (${user.id})  created ${user.createdAt.toISOString().slice(0, 10)}`,
    );

    if (!dry) {
      const awarded = await svc.evaluateForUser(user.id);
      console.log(
        awarded.length
          ? `NEWLY AWARDED: ${awarded.map((b) => b.code).join(', ')}`
          : 'No new awards this pass.',
      );
    }

    const list = await svc.listForUser(user.id);
    console.log(`\nBadge screen for this user (${list.length} visible):`);
    for (const b of list) {
      const status = b.earned
        ? `EARNED ${b.awardedAt?.toISOString().slice(0, 10) ?? ''}`
        : b.progress
          ? `${b.progress.current}/${b.progress.target}`
          : 'manual/blocked';
      console.log(
        `  [${b.audience.padEnd(8)}] ${(b.code ?? b.name).padEnd(32)} ${status}`,
      );
    }
  } finally {
    await ds.destroy();
  }
})().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
