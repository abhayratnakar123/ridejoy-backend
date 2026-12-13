import 'dotenv/config';
import { DataSource } from 'typeorm';
import dataSource from '../ormconfig';
import { Badge } from '../src/badges/entities/badge.entity';
import { BadgeCriteria } from '../src/badges/badge-criteria';

/**
 * Seeds the badge catalog from the client's badge docs.
 *
 * `active: true`  → earning logic works with data we have today; the engine
 *                   awards it automatically.
 * `active: false` → seeded so the catalog is complete, but awaiting source data
 *                   (activity taxonomy, trail miles, elevation, availability &
 *                   response metrics, referral tracking, trip mileage, park
 *                   contributions) or admin/manual award. To turn one on later:
 *                   add its evaluator branch in badges.service.ts, flip `is_active`.
 *
 * Idempotent: upserts on `code`.
 */

interface BadgeSeed {
  code: string;
  name: string;
  audience: 'traveler' | 'host' | 'both';
  earnCriteria: string; // human-readable rule from the doc
  criteria: BadgeCriteria;
  active: boolean;
}

const TRAVELER_BADGES: BadgeSeed[] = [
  // ── Reviews / journal (computable now) ──────────────────────────────────
  {
    code: 'first_entry',
    name: 'First Entry',
    audience: 'traveler',
    earnCriteria: 'Leaves their first review (also posts to travel journal).',
    criteria: { kind: 'review_count', threshold: 1 },
    active: true,
  },
  {
    code: 'joy_journaler',
    name: 'Joy Journaler',
    audience: 'traveler',
    earnCriteria: 'After 10 reviews / journal entries.',
    criteria: { kind: 'review_count', threshold: 10 },
    active: true,
  },
  {
    code: 'community_contributor',
    name: 'Community Contributor',
    audience: 'traveler',
    earnCriteria: 'After their 25th review.',
    criteria: { kind: 'review_count', threshold: 25 },
    active: true,
  },
  {
    code: 'ridejoy_laureate',
    name: 'RideJoy Laureate',
    audience: 'traveler',
    earnCriteria: 'After their 50th review.',
    criteria: { kind: 'review_count', threshold: 50 },
    active: true,
  },

  // ── Unique states (computable now) ──────────────────────────────────────
  {
    code: 'map_marker',
    name: 'Map Marker',
    audience: 'traveler',
    earnCriteria: 'Completes stays in 5 unique states.',
    criteria: { kind: 'unique_states', threshold: 5 },
    active: true,
  },
  {
    code: 'state_strider',
    name: 'State Strider',
    audience: 'traveler',
    earnCriteria: 'Completes stays in 10 unique states.',
    criteria: { kind: 'unique_states', threshold: 10 },
    active: true,
  },
  {
    code: 'border_breaker',
    name: 'Border Breaker',
    audience: 'traveler',
    earnCriteria: 'Completes stays in 25 unique states.',
    criteria: { kind: 'unique_states', threshold: 25 },
    active: true,
  },
  {
    code: 'coastline_collector',
    name: 'Coastline Collector',
    audience: 'traveler',
    earnCriteria: 'Completes stays in 35 unique states.',
    criteria: { kind: 'unique_states', threshold: 35 },
    active: true,
  },
  {
    code: 'urban_legend',
    name: 'Urban Legend',
    audience: 'traveler',
    earnCriteria: 'Completes stays in 50 unique states.',
    criteria: { kind: 'unique_states', threshold: 50 },
    active: true,
  },

  // ── Weekends (computable now) ───────────────────────────────────────────
  {
    code: 'weekend_wanderer',
    name: 'Weekend Wanderer',
    audience: 'traveler',
    earnCriteria: 'Completes 3 stays/experiences on weekends.',
    criteria: { kind: 'weekend_stays', threshold: 3 },
    active: true,
  },

  // ── Received rating (evaluator ready; needs host→traveler reviews to fire) ─
  {
    code: 'host_favorite',
    name: 'Host Favorite',
    audience: 'traveler',
    earnCriteria: 'Their rating by hosts stays 4.4 stars and above.',
    criteria: {
      kind: 'received_rating_average',
      threshold: 4.4,
      minRatings: 3,
    },
    active: true,
  },

  // ── Awaiting activity taxonomy on listings ──────────────────────────────
  {
    code: 'trail_seeker',
    name: 'Trail Seeker',
    audience: 'traveler',
    earnCriteria: 'Completes 3 "trail" experiences.',
    criteria: { kind: 'completed_stay_count', threshold: 3, activity: 'trail' },
    active: false,
  },
  {
    code: 'trail_explorer',
    name: 'Trail Explorer',
    audience: 'traveler',
    earnCriteria: 'Completes 10 "trail" experiences/stays.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 10,
      activity: 'trail',
    },
    active: false,
  },
  {
    code: 'trail_blazer',
    name: 'Trail Blazer',
    audience: 'traveler',
    earnCriteria: 'Completes 25th "trail" experience/stay.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 25,
      activity: 'trail',
    },
    active: false,
  },
  {
    code: 'bucket_list_club',
    name: 'Bucket List Club',
    audience: 'traveler',
    earnCriteria: 'Completes 5+ "bucket list" experiences.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 5,
      activity: 'bucket_list',
    },
    active: false,
  },
  {
    code: 'mountain_climber',
    name: 'Mountain Climber',
    audience: 'traveler',
    earnCriteria: 'Completes a "high elevation" experience/stay.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'high_elevation',
    },
    active: false,
  },
  {
    code: 'river_rider',
    name: 'River Rider',
    audience: 'traveler',
    earnCriteria: 'Completes a stay with river riding.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'river_riding',
    },
    active: false,
  },
  {
    code: 'beach_bum',
    name: 'Beach Bum',
    audience: 'traveler',
    earnCriteria: 'Completes an experience/stay that is beach riding.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'beach_riding',
    },
    active: false,
  },
  {
    code: 'orienteering',
    name: 'Orienteering',
    audience: 'traveler',
    earnCriteria: 'Completes a stay/experience with orienteering as activity.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'orienteering',
    },
    active: false,
  },
  {
    code: 'brave_heart',
    name: 'Brave Heart',
    audience: 'traveler',
    earnCriteria: 'Completes a stay/experience labeled for advanced riding.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'advanced_riding',
    },
    active: false,
  },
  {
    code: 'stargazer',
    name: 'Stargazer',
    audience: 'traveler',
    earnCriteria: 'Completes a stay that is camping grounds.',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'camping_grounds',
    },
    active: false,
  },
  {
    code: 'boondocking',
    name: 'Boondocking',
    audience: 'traveler',
    earnCriteria: 'Completes a stay labeled with "boondocking".',
    criteria: {
      kind: 'completed_stay_count',
      threshold: 1,
      activity: 'boondocking',
    },
    active: false,
  },

  // ── Awaiting referral tracking ──────────────────────────────────────────
  {
    code: 'social_butterfly',
    name: 'Social Butterfly',
    audience: 'traveler',
    earnCriteria: 'Invites a friend 10 times.',
    criteria: { kind: 'invite_count', threshold: 10 },
    active: false,
  },
  {
    code: 'community_builder',
    name: 'Community Builder',
    audience: 'traveler',
    earnCriteria: 'Invites a friend 20 times.',
    criteria: { kind: 'invite_count', threshold: 20 },
    active: false,
  },
  {
    code: 'community_cornerstone',
    name: 'Community Cornerstone',
    audience: 'traveler',
    earnCriteria: 'Invites a friend 50 or more times.',
    criteria: { kind: 'invite_count', threshold: 50 },
    active: false,
  },

  // ── Awaiting trip mileage ───────────────────────────────────────────────
  {
    code: 'road_warrior',
    name: 'Road Warrior',
    audience: 'traveler',
    earnCriteria: 'Travels a combined total of 500 miles from booking trips.',
    criteria: { kind: 'miles_total', threshold: 500 },
    active: false,
  },

  // ── Founder window (open until client sets the launch cutoff) ───────────
  {
    code: 'founder',
    name: 'Founder',
    audience: 'traveler',
    earnCriteria:
      'Downloads the app before full application launch (window open until an end date is set).',
    criteria: { kind: 'signup_window', endsAt: null },
    active: true,
  },
];

// Host badges — earning rules from badges-docs/"Host Badge with Logic" (42 pages).
// active: true → evaluator computes it today; false → awaiting source data
// (activity taxonomy, trail miles, elevation, availability/response metrics,
// referral tracking, park contributions) or admin/manual award.
const HOST_BADGES: BadgeSeed[] = [
  // ── Founder window (page 1) ──────────────────────────────────────────────
  {
    code: 'host_founder',
    name: 'Founder (Host)',
    audience: 'host',
    earnCriteria:
      'All users receive this badge until the full app is released or an end date is set.',
    criteria: { kind: 'signup_window', endsAt: null },
    active: true,
  },

  // ── Invite-a-friend ladder (pages 2–4; awaiting referral tracking) ───────
  {
    code: 'host_social_butterfly',
    name: 'Social Butterfly (Host)',
    audience: 'host',
    earnCriteria: 'Clicks "invite a friend" 10 times.',
    criteria: { kind: 'invite_count', threshold: 10 },
    active: false,
  },
  {
    code: 'host_community_builder',
    name: 'Community Builder (Host)',
    audience: 'host',
    earnCriteria: 'Clicks "invite a friend" 20 times.',
    criteria: { kind: 'invite_count', threshold: 20 },
    active: false,
  },
  {
    code: 'host_community_cornerstone',
    name: 'Community Cornerstone (Host)',
    audience: 'host',
    earnCriteria: 'Clicks "invite a friend" 50 or more times.',
    criteria: { kind: 'invite_count', threshold: 50 },
    active: false,
  },

  // ── Nomination (page 5; needs the post-review "once-in-a-lifetime?" prompt) ─
  {
    code: 'host_bucket_list_destination',
    name: 'Bucket List Destination (Host)',
    audience: 'host',
    earnCriteria:
      'Nominated as a "Bucket List Destination" by RideJoy or by travelers (post-review prompt).',
    criteria: { kind: 'manual' },
    active: false,
  },

  // ── Property attributes (pages 6, 12; awaiting trail-miles / elevation data) ─
  {
    code: 'host_trail_blazer',
    name: 'Trail Blazer (Host)',
    audience: 'host',
    earnCriteria: 'Has 25 or more miles of trails available to travelers.',
    criteria: { kind: 'host_trail_miles', threshold: 25 },
    active: false,
  },
  {
    code: 'host_high_elevation',
    name: 'High Elevation Host',
    audience: 'host',
    earnCriteria:
      'Property sits at 6,500 ft above sea level or higher (pairs with the "Mountain Climber" traveler badge).',
    criteria: { kind: 'property_elevation_ft', threshold: 6500 },
    active: false,
  },

  // ── Guest home-state ladder (pages 7–11; computable now) ─────────────────
  {
    code: 'host_porch_light_on',
    name: 'Porch Light On',
    audience: 'host',
    earnCriteria: 'Welcomes travelers from 5 unique states.',
    criteria: { kind: 'unique_guest_states', threshold: 5 },
    active: true,
  },
  {
    code: 'host_lantern_lit',
    name: 'Lantern Lit',
    audience: 'host',
    earnCriteria: 'Welcomes travelers from 10 unique states.',
    criteria: { kind: 'unique_guest_states', threshold: 10 },
    active: true,
  },
  {
    code: 'host_hearth_and_home',
    name: 'Hearth & Home',
    audience: 'host',
    earnCriteria: 'Welcomes travelers from 25 unique states.',
    criteria: { kind: 'unique_guest_states', threshold: 25 },
    active: true,
  },
  {
    code: 'host_house_of_warmth',
    name: 'House of Warmth',
    audience: 'host',
    earnCriteria: 'Welcomes travelers from 35 unique states.',
    criteria: { kind: 'unique_guest_states', threshold: 35 },
    active: true,
  },
  {
    code: 'host_great_american_host',
    name: 'Great American Host',
    audience: 'host',
    earnCriteria: 'Welcomes travelers from all 50 states.',
    criteria: { kind: 'unique_guest_states', threshold: 50 },
    active: true,
  },

  // ── Open Door ladder (pages 13–15; awaiting availability + response metrics) ─
  {
    code: 'host_open_door',
    name: 'Open Door Host',
    audience: 'host',
    earnCriteria:
      '180+ available days (rolling 12 months), 75%+ acceptance rate, response time ≤ 1.5 hours.',
    criteria: {
      kind: 'open_door',
      minAvailableDays: 180,
      minAcceptanceRate: 0.75,
      maxResponseHours: 1.5,
    },
    active: false,
  },
  {
    code: 'host_door_wide_open',
    name: 'Door Wide Open',
    audience: 'host',
    earnCriteria:
      '240+ available days (rolling 12 months), 75%+ acceptance rate, response time ≤ 1.5 hours.',
    criteria: {
      kind: 'open_door',
      minAvailableDays: 240,
      minAcceptanceRate: 0.75,
      maxResponseHours: 1.5,
    },
    active: false,
  },
  {
    code: 'host_always_open',
    name: 'Always Open',
    audience: 'host',
    earnCriteria:
      '300+ available days (rolling 12 months), 75%+ acceptance rate, response time ≤ 1.5 hours.',
    criteria: {
      kind: 'open_door',
      minAvailableDays: 300,
      minAcceptanceRate: 0.75,
      maxResponseHours: 1.5,
    },
    active: false,
  },

  // ── Review / journal ladder (pages 16–19; computable now) ────────────────
  {
    code: 'host_first_entry',
    name: 'First Entry (Host)',
    audience: 'host',
    earnCriteria:
      'Leaves their first review (auto-linked to the traveler review in the guest book/travel journal).',
    criteria: { kind: 'review_count', threshold: 1 },
    active: true,
  },
  {
    code: 'host_joy_journaler',
    name: 'Joy Journaler (Host)',
    audience: 'host',
    earnCriteria: 'After 10 reviews / journal entries.',
    criteria: { kind: 'review_count', threshold: 10 },
    active: true,
  },
  {
    code: 'host_community_contributor',
    name: 'Community Contributor (Host)',
    audience: 'host',
    earnCriteria: 'After their 25th review.',
    criteria: { kind: 'review_count', threshold: 25 },
    active: true,
  },
  {
    code: 'host_ridejoy_laureate',
    name: 'RideJoy Laureate (Host)',
    audience: 'host',
    earnCriteria: 'After their 50th review.',
    criteria: { kind: 'review_count', threshold: 50 },
    active: true,
  },

  // ── Guest Favorite (page 20; computable now) ─────────────────────────────
  {
    code: 'host_guest_favorite',
    name: 'Guest Favorite',
    audience: 'host',
    earnCriteria:
      'Rating by travelers stays 4.5 stars and above for a rolling 12 months.',
    criteria: {
      kind: 'received_rating_average',
      threshold: 4.5,
      minRatings: 3,
      windowMonths: 12,
    },
    active: true,
  },

  // ── Activity offerings (pages 21–26, 33–34; awaiting activity taxonomy) ──
  {
    code: 'host_river_rider',
    name: 'River Rider (Host)',
    audience: 'host',
    earnCriteria: 'Offers a stay with river riding.',
    criteria: { kind: 'host_activity_offering', activity: 'river_riding' },
    active: false,
  },
  {
    code: 'host_beach_bum',
    name: 'Beach Bum (Host)',
    audience: 'host',
    earnCriteria: 'Offers an experience/stay that is beach riding.',
    criteria: { kind: 'host_activity_offering', activity: 'beach_riding' },
    active: false,
  },
  {
    code: 'host_orienteering',
    name: 'Orienteering (Host)',
    audience: 'host',
    earnCriteria: 'Offers a stay/experience with orienteering as activity.',
    criteria: { kind: 'host_activity_offering', activity: 'orienteering' },
    active: false,
  },
  {
    code: 'host_brave_heart',
    name: 'Brave Heart (Host)',
    audience: 'host',
    earnCriteria:
      'Offers a stay/experience labeled for advanced/extreme riding.',
    criteria: { kind: 'host_activity_offering', activity: 'advanced_riding' },
    active: false,
  },
  {
    code: 'host_stargazer',
    name: 'Stargazer (Host)',
    audience: 'host',
    earnCriteria: 'Offers a stay that is horse camping.',
    criteria: { kind: 'host_activity_offering', activity: 'horse_camping' },
    active: false,
  },
  {
    code: 'host_boondocking',
    name: 'Boondocking (Host)',
    audience: 'host',
    earnCriteria: 'Offers a stay labeled with "boondocking".',
    criteria: { kind: 'host_activity_offering', activity: 'boondocking' },
    active: false,
  },
  {
    code: 'host_safety_and_care',
    name: 'Horse Safety & Care',
    audience: 'host',
    earnCriteria: 'Offers farrier and vet recommendations for their guests.',
    criteria: {
      kind: 'host_activity_offering',
      activity: 'farrier_vet_recommendations',
    },
    active: false,
  },
  {
    code: 'host_obstacle_course_fun',
    name: 'Obstacle Course Fun',
    audience: 'host',
    earnCriteria: 'Offers obstacle challenges to their guests.',
    criteria: {
      kind: 'host_activity_offering',
      activity: 'obstacle_challenges',
    },
    active: false,
  },

  // ── Partner program (page 27; RideJoy awards by hand) ────────────────────
  {
    code: 'host_founding_barn_partner',
    name: 'Founding Barn Partner',
    audience: 'host',
    earnCriteria:
      'Awarded by RideJoy to hosts who signed up for the founding barn program.',
    criteria: { kind: 'manual' },
    active: false,
  },

  // ── Park contribution ladder (pages 28–31, host OR traveler; awaiting park contributions feature) ─
  {
    code: 'host_pioneer_contributor',
    name: 'Pioneer Contributor',
    audience: 'both',
    earnCriteria: '1st community contribution to a state or national park.',
    criteria: { kind: 'park_contribution_count', threshold: 1 },
    active: false,
  },
  {
    code: 'host_trail_guide',
    name: 'Trail Guide',
    audience: 'both',
    earnCriteria: '10th review or contribution to a state or national park.',
    criteria: { kind: 'park_contribution_count', threshold: 10 },
    active: false,
  },
  {
    code: 'host_state_steward',
    name: 'State Steward',
    audience: 'both',
    earnCriteria: '25 reviews or contributions to state or national parks.',
    criteria: { kind: 'park_contribution_count', threshold: 25 },
    active: false,
  },
  {
    code: 'host_public_park_conservator',
    name: 'Public Park Conservator',
    audience: 'both',
    earnCriteria: '50 reviews or contributions to state or national parks.',
    criteria: { kind: 'park_contribution_count', threshold: 50 },
    active: false,
  },

  // ── Location (page 32; computable later via PostGIS parks boundaries) ────
  {
    code: 'host_friend_of_national_park',
    name: 'Friend of the National Park',
    audience: 'host',
    earnCriteria: 'Property is 30 miles or less from a National Park.',
    criteria: { kind: 'near_national_park_miles', threshold: 30 },
    active: false,
  },

  // ── Birthday (page 35; needs temporary-badge expiry support) ─────────────
  {
    code: 'happy_birthday',
    name: 'Happy Birthday',
    audience: 'both',
    earnCriteria: "Temporary badge shown on the user's birthday.",
    criteria: { kind: 'birthday' },
    active: false,
  },

  // ── Account anniversaries (pages 36–38; computable now, all users) ───────
  {
    code: 'anniversary_1_year',
    name: 'One Year Anniversary',
    audience: 'both',
    earnCriteria:
      'Awarded on the 1st anniversary of the account creation date.',
    criteria: { kind: 'account_age_years', threshold: 1 },
    active: true,
  },
  {
    code: 'anniversary_5_year',
    name: '5 Year Anniversary',
    audience: 'both',
    earnCriteria:
      'Awarded on the 5th anniversary of the account creation date.',
    criteria: { kind: 'account_age_years', threshold: 5 },
    active: true,
  },
  {
    code: 'anniversary_10_year',
    name: '10 Year Anniversary',
    audience: 'both',
    earnCriteria:
      'Awarded on the 10th anniversary of the account creation date.',
    criteria: { kind: 'account_age_years', threshold: 10 },
    active: true,
  },

  // ── Qualifications / self-identification (pages 38–42; admin-awarded) ────
  {
    code: 'host_trauma_informed_care',
    name: 'Trauma-Informed Care',
    audience: 'host',
    earnCriteria: 'Awarded to hosts qualified/trained in trauma-informed care.',
    criteria: { kind: 'manual' },
    active: false,
  },
  {
    code: 'host_disability_friendly',
    name: 'Disability Friendly',
    audience: 'host',
    earnCriteria: 'Disability-friendly host (admin-verified).',
    criteria: { kind: 'manual' },
    active: false,
  },
  {
    code: 'host_minority_friendly',
    name: 'Minority Friendly',
    audience: 'host',
    earnCriteria: 'Minority-friendly host (admin-verified).',
    criteria: { kind: 'manual' },
    active: false,
  },
  {
    code: 'host_lgbtq_friendly',
    name: 'LGBTQ Friendly',
    audience: 'host',
    earnCriteria: 'LGBTQ-friendly host (admin-verified).',
    criteria: { kind: 'manual' },
    active: false,
  },
];

const ALL: BadgeSeed[] = [...TRAVELER_BADGES, ...HOST_BADGES];

async function seed(ds: DataSource) {
  const repo = ds.getRepository(Badge);
  let created = 0;
  let updated = 0;

  for (let i = 0; i < ALL.length; i++) {
    const s = ALL[i];
    const existing = await repo.findOne({ where: { code: s.code } });
    const fields: Partial<Badge> = {
      code: s.code,
      name: s.name,
      audience: s.audience,
      earnCriteria: s.earnCriteria,
      criteria: s.criteria,
      isActive: s.active,
      sortOrder: i,
    };

    if (existing) {
      await repo.update({ id: existing.id }, fields);
      updated++;
    } else {
      await repo.save(repo.create(fields));
      created++;
    }
  }

  console.log(
    `Badges seeded: ${created} created, ${updated} updated (${ALL.length} total; ` +
      `${ALL.filter((b) => b.active).length} active).`,
  );
}

(async () => {
  const ds = await dataSource.initialize();
  try {
    await seed(ds);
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
