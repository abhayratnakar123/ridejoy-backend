/**
 * Travel journal queries against a real Postgres. Skipped unless
 * JOURNAL_TEST_DB_URL is set (a throwaway database — tables are created here):
 *
 *   JOURNAL_TEST_DB_URL=postgres://postgres@localhost:5432/journaltest npx jest journal.db
 */
import { DataSource } from 'typeorm';
import { Review } from '../reviews/entities/review.entity';
import { JournalPhoto } from './entities/journal-photo.entity';
import { JournalService } from './journal.service';
import { ReviewsService } from '../reviews/reviews.service';
import { JournalMemoriesCron } from './journal-memories.cron';
import { TravelJournal1792900000000 } from '../migrations/1792900000000-TravelJournal';

const url = process.env.JOURNAL_TEST_DB_URL;
const maybe = url ? describe : describe.skip;

const T = '00000000-0000-0000-0000-00000000000a'; // traveler
const H = '00000000-0000-0000-0000-00000000000b'; // host
const P = '00000000-0000-0000-0000-0000000000c1';
const B1 = '00000000-0000-0000-0000-0000000000b1';
const B2 = '00000000-0000-0000-0000-0000000000b2';

maybe('JournalService (database)', () => {
  let ds: DataSource;
  let journal: JournalService;
  let reviews: ReviewsService;
  const pushes: { to: string; title: string }[] = [];

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres',
      url,
      entities: [Review, JournalPhoto],
    });
    await ds.initialize();
    await ds.query(
      `DROP SCHEMA public CASCADE; CREATE SCHEMA public; CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`,
    );
    await ds.query(`
      CREATE TABLE users (id uuid PRIMARY KEY, first_name varchar, last_name varchar, preferred_name varchar,
        profile_photo_url varchar);
      CREATE TABLE properties (id uuid PRIMARY KEY, owner_id uuid, title varchar, city varchar, state varchar,
        country varchar, latitude numeric, longitude numeric);
      CREATE TABLE property_media (id uuid DEFAULT uuid_generate_v4(), property_id uuid, media_type varchar,
        url varchar, is_cover boolean DEFAULT false, display_order int DEFAULT 0);
      CREATE TYPE booking_status AS ENUM ('pending','confirmed','completed','cancelled');
      CREATE TABLE bookings (id uuid PRIMARY KEY, property_id uuid, traveler_id uuid, status booking_status,
        check_in_date date, check_out_date date, created_at timestamp DEFAULT now());
      CREATE TYPE reviews_status_enum AS ENUM ('pending','sealed','published','flagged','removed');
      CREATE TABLE reviews (id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), author_id uuid NOT NULL,
        recipient_id uuid NOT NULL, property_id uuid, booking_id uuid, rating smallint NOT NULL, text text,
        photos jsonb, big_rig_friendly boolean, women_felt_safe boolean, lgbtq_affirming boolean,
        status reviews_status_enum NOT NULL DEFAULT 'pending', flag_reasons jsonb, admin_notes text,
        published_at timestamp, created_at timestamp NOT NULL DEFAULT now(), updated_at timestamp NOT NULL DEFAULT now());
    `);
    await new TravelJournal1792900000000().up(ds.createQueryRunner());
    await ds.query(`
      INSERT INTO users VALUES ('${T}','Mars','Machenet',NULL,NULL,NULL), ('${H}','Whitney','Warner','Kitty',NULL,NULL);
      INSERT INTO properties VALUES ('${P}','${H}','Bedded Overnight Stalls','Waynesboro','PA','US',39.75,-77.58);
      INSERT INTO property_media (property_id, media_type, url, is_cover) VALUES ('${P}','photo','https://x/cover.jpg',true);
      INSERT INTO bookings VALUES ('${B1}','${P}','${T}','completed','2026-11-01','2026-11-02', now()),
                                  ('${B2}','${P}','${T}','completed','2026-11-20','2026-11-21', now());
      INSERT INTO reviews (author_id, recipient_id, property_id, booking_id, rating, text, stickers, status)
        VALUES ('${T}','${H}','${P}','${B1}',5,'Dolly settled right in','["shoe","flower"]','sealed');
    `);
    const fakeUsers = {
      findOne: async ({ where: { id } }: { where: { id: string } }) => {
        const [u] = await ds.query(
          `SELECT id, first_name AS "firstName", preferred_name AS "preferredName", journal_theme AS "journalTheme" FROM users WHERE id = $1`,
          [id],
        );
        return u ?? null;
      },
      update: async ({ id }: { id: string }, v: { journalTheme: unknown }) =>
        ds.query(`UPDATE users SET journal_theme = $2 WHERE id = $1`, [
          id,
          JSON.stringify(v.journalTheme),
        ]),
    };
    journal = new JournalService(
      ds,
      ds.getRepository(JournalPhoto),
      fakeUsers as never,
      ds.getRepository(Review),
    );
    reviews = new ReviewsService(
      ds.getRepository(Review),
      {} as never,
      {} as never,
      {} as never,
      { evaluateForUser: async () => undefined } as never,
      {} as never,
      {
        sendToUser: async (to: string, p: { title: string }) => {
          pushes.push({ to, title: p.title });
          return 1;
        },
      } as never,
      {} as never,
    );
  });

  afterAll(async () => ds?.destroy());

  it('shows my sealed note in my journal and hides it from the host until opened', async () => {
    const j = await journal.travelerJournal(T);
    expect(j.theme.colors).toEqual(['#F28DA6', '#7FD1C7']);
    expect(j.entries.map((e) => e.bookingId)).toEqual([B2, B1]);
    const e1 = j.entries[1];
    expect(e1.listing.coverImage).toBe('https://x/cover.jpg');
    expect(e1.host?.name).toBe('Kitty W.');
    expect(e1.myNote?.text).toBe('Dolly settled right in');
    expect(e1.myNote?.sealed).toBe(true);
    expect(e1.myNote?.opensOn).toBe('2026-11-16');
    expect(e1.canSign).toBe(false);
    expect(j.entries[0].canSign).toBe(true);

    const g = await journal.hostGuestBook(H);
    const n = g.entries.find((e) => e.bookingId === B1)!.guestNote!;
    expect(n.sealed).toBe(true);
    expect(n.text).toBeNull();
    expect(n.stickers).toEqual([]);
  });

  it('nudges on day 12 and reveals after 14 days', async () => {
    expect(await reviews.nudgeSealed(new Date('2026-11-14T13:30:00Z'))).toBe(1);
    expect(pushes[0]).toEqual({ to: H, title: "Mars's note opens in 2 days" });
    expect(await reviews.nudgeSealed(new Date('2026-11-15T13:30:00Z'))).toBe(0);
    expect(await reviews.revealExpired(new Date('2026-11-15T13:30:00Z'))).toBe(
      0,
    );
    expect(await reviews.revealExpired(new Date('2026-11-16T13:30:00Z'))).toBe(
      1,
    );
    const g = await journal.hostGuestBook(H);
    const n = g.entries.find((e) => e.bookingId === B1)!.guestNote!;
    expect(n.sealed).toBe(false);
    expect(n.text).toBe('Dolly settled right in');
    expect(n.stickers).toEqual(['shoe', 'flower']);
  });

  it('saves journal colors and trip photos', async () => {
    await journal.setTheme(T, ['#f28da6', '#7fd1c7', '#f4d27a']);
    const photo = await journal.addPhoto(T, {
      bookingId: B2,
      url: 'https://res.cloudinary.com/x/a.jpg',
      caption: 'me & Dolly',
    });
    await expect(
      journal.addPhoto(H, {
        bookingId: B2,
        url: 'https://res.cloudinary.com/x/b.jpg',
      }),
    ).rejects.toThrow('own stays');
    const j = await journal.travelerJournal(T);
    expect(j.theme.colors).toEqual(['#F28DA6', '#7FD1C7', '#F4D27A']);
    expect(j.entries[0].photos.map((p) => p.caption)).toEqual(['me & Dolly']);
    await journal.removePhoto(T, photo.id);
    expect((await journal.travelerJournal(T)).entries[0].photos).toEqual([]);
  });
  it('sends one on-this-day push per rider on the anniversary', async () => {
    const cron = new JournalMemoriesCron(ds, {
      sendToUser: async (to: string, p: { title: string }) => {
        pushes.push({ to, title: p.title });
        return 1;
      },
    } as never);
    pushes.length = 0;
    expect(await cron.sendFor(new Date('2027-11-20T15:20:00Z'))).toBe(1);
    expect(pushes).toEqual([{ to: T, title: 'A year ago today 💖' }]);
    expect(await cron.sendFor(new Date('2027-11-21T15:20:00Z'))).toBe(0);
    expect(await cron.sendFor(new Date('2026-11-20T15:20:00Z'))).toBe(0);
  });
});
