import type { ListingTraits } from './listing-traits';
import {
  buildTrips,
  driveWords,
  familyFit,
  funMatches,
  layoverOnly,
  providesHorses,
  ridesFromHere,
  scoreCandidate,
  isOpenEnded,
  openOn,
  whenWords,
  windowStart,
  type Candidate,
} from './trip-recommender';

const base: Candidate = {
  id: 'x',
  title: 'Cabin',
  description: null,
  city: 'York',
  state: 'PA',
  country: 'US',
  listingCategory: 'guest_listing',
  isPremium: false,
  horsesProvided: false,
  bigRig: false,
  basePrice: 100,
  priceUnit: 'night',
  coverImage: 'x.jpg',
  miles: 10,
  availabilityType: 'always_available',
  seasonStart: null,
  seasonEnd: null,
  seasonRecurring: true,
};
const c = (o: Partial<Candidate>): Candidate => ({ ...base, ...o });
const today = new Date('2026-11-23T12:00:00Z');

describe('isOpenEnded', () => {
  it.each([
    'recommend a trip for me',
    'Surprise me!',
    'where should we go this spring?',
    'help me plan a trip',
  ])('%s', (t) => expect(isOpenEnded(t)).toBe(true));
  it('is not open-ended for a real search', () => {
    expect(isOpenEnded('stalls near Ocala tonight')).toBe(false);
  });
});

describe('openOn', () => {
  const summer = c({
    availabilityType: 'seasonally_available',
    seasonStart: '2026-05-01',
    seasonEnd: '2026-09-30',
  });
  it('knows a summer-only place is closed in December', () => {
    expect(openOn(summer, new Date('2026-12-20'))).toBe(false);
    expect(openOn(summer, new Date('2027-06-20'))).toBe(true);
  });
  it('handles a winter season that wraps the new year', () => {
    const winter = c({
      ...summer,
      seasonStart: '2026-11-01',
      seasonEnd: '2027-03-31',
    });
    expect(openOn(winter, new Date('2027-01-10'))).toBe(true);
    expect(openOn(winter, new Date('2027-07-10'))).toBe(false);
  });
});

describe('whenWords', () => {
  it('names the months', () => {
    expect(whenWords('1-3m', windowStart('1-3m', today))).toBe(
      'December to February',
    );
    expect(whenWords('now', windowStart('now', today))).toBe(
      'ready when you are',
    );
  });
});

describe('buildTrips', () => {
  it('makes trips in different places, matching what sounds fun', () => {
    const trips = buildTrips(
      [
        c({
          id: 'a',
          title: 'Beach ride week',
          state: 'NC',
          miles: 400,
          listingCategory: 'all_inclusive',
        }),
        c({ id: 'b', title: 'Mountain cabin', state: 'TN', miles: 600 }),
        c({
          id: 'c',
          title: 'Ocean view stalls',
          state: 'NC',
          miles: 410,
          listingCategory: 'horse_accommodation',
        }),
        c({ id: 'd', title: 'Plain cabin', state: 'OH', miles: 300 }),
      ],
      { fun: ['beach'], distance: 'anywhere', length: 'week' },
      today,
    );
    expect(trips[0].title).toBe('Beach rides in North Carolina');
    expect(trips[0].stays.map((s) => s.id)).toEqual(['a', 'c']);
    expect(new Set(trips.map((t) => t.place)).size).toBe(trips.length);
  });

  it('keeps to the distance picked', () => {
    const trips = buildTrips(
      [c({ id: 'far', miles: 900, state: 'FL' }), c({ id: 'near', miles: 40 })],
      { distance: 'close' },
      today,
    );
    expect(trips.flatMap((t) => t.stays.map((s) => s.id))).toEqual(['near']);
  });

  it('skips places closed in the window', () => {
    const trips = buildTrips(
      [
        c({
          availabilityType: 'seasonally_available',
          seasonStart: '2026-05-01',
          seasonEnd: '2026-09-30',
        }),
      ],
      { when: 'now' },
      today,
    );
    expect(trips).toEqual([]);
  });

  it('needs a place for the horses when they bring their own', () => {
    const trips = buildTrips(
      [
        c({ id: 'cabin' }),
        c({ id: 'barn', state: 'MD', listingCategory: 'horse_accommodation' }),
      ],
      { horses: 'own', horseCount: 2 },
      today,
    );
    expect(trips.map((t) => t.stays[0].id)).toEqual(['barn']);
    expect(trips[0].why).toContain('room for your 2 horses');
  });
});

describe('riding levels', () => {
  it('puts all-levels places first for a mixed couple', () => {
    const trips = buildTrips(
      [
        c({
          id: 'fast',
          title: 'Fast gallops for experienced riders',
          state: 'WY',
          miles: 50,
        }),
        c({
          id: 'mixed',
          title: 'Trail rides for all levels',
          state: 'MT',
          miles: 60,
        }),
      ],
      { notes: "I'm experienced and he's a total beginner", length: 'weekend' },
      today,
    );
    expect(trips[0].stays[0].id).toBe('mixed');
    expect(trips[0].why).toContain('good for every riding level');
  });
});

describe('listing traits', () => {
  const traits = (o: Partial<ListingTraits>): ListingTraits => ({
    kidFriendly: 'unknown',
    minRiderAge: null,
    riderLevels: [],
    horsesProvided: null,
    bringYourOwnHorse: null,
    rideFromProperty: null,
    layoverOnly: null,
    lodging: [],
    themes: [],
    bigRig: null,
    keywords: [],
    ...o,
  });

  it("uses Claude's reading over the words for families", () => {
    const plain = c({ id: 'a', description: 'Quiet cabin.' });
    const kids = c({
      id: 'b',
      description: 'Quiet cabin.',
      traits: traits({ kidFriendly: 'yes' }),
    });
    const adults = c({
      id: 'c',
      description: 'Bring the kids!',
      traits: traits({ kidFriendly: 'no' }),
    });
    expect(familyFit(kids)).toBe('yes');
    expect(familyFit(adults)).toBe('no');
    const a = { who: 'family' as const, length: 'weekend' as const };
    expect(scoreCandidate(kids, a)).toBeGreaterThan(scoreCandidate(plain, a));
    expect(scoreCandidate(adults, a)).toBeLessThan(scoreCandidate(plain, a));
  });

  it('matches themes Claude found even when the words differ', () => {
    const lake = c({
      title: 'Hideaway',
      traits: traits({ themes: ['mountains'] }),
    });
    expect(funMatches(lake, ['mountains'])).toEqual(['mountains']);
  });

  it('fits a mixed-level group only where every level is welcome', () => {
    const all = c({
      traits: traits({ riderLevels: ['beginner', 'intermediate', 'advanced'] }),
    });
    const pro = c({ traits: traits({ riderLevels: ['advanced'] }) });
    const a = {
      length: 'weekend' as const,
      notes: "I'm experienced and he's a total beginner",
    };
    expect(scoreCandidate(all, a)).toBeGreaterThan(scoreCandidate(pro, a));
  });

  it('knows horses are provided from the reading', () => {
    expect(
      providesHorses(c({ traits: traits({ horsesProvided: true }) })),
    ).toBe(true);
    expect(providesHorses(c({}))).toBe(false);
  });

  it('treats a layover as a layover even with a pretty title', () => {
    expect(
      layoverOnly(
        c({ title: 'Willow Creek', traits: traits({ layoverOnly: true }) }),
      ),
    ).toBe(true);
    expect(
      ridesFromHere(c({ traits: traits({ rideFromProperty: true }) })),
    ).toBe(true);
  });
});

describe('bringing their own horses', () => {
  it('prefers places that take your horse over rides on theirs', () => {
    const ride = c({ listingCategory: 'all_inclusive', horsesProvided: true });
    const barn = c({ listingCategory: 'horse_accommodation' });
    const a = { horses: 'own' as const, length: 'week' as const };
    expect(scoreCandidate(barn, a)).toBeGreaterThan(scoreCandidate(ride, a));
  });
  it('never says a flight away when hauling', () => {
    expect(driveWords(2500, true)).toBe('a long haul');
    expect(driveWords(2500)).toBe('a flight away');
  });
});
