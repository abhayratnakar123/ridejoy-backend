import {
  readTraits,
  sanitizeTraits,
  traitHash,
  type TraitSource,
} from './listing-traits';

const src: TraitSource = {
  title: 'Barn',
  description: 'Stalls and trails',
  highlight: null,
  listingCategory: 'horse_accommodation',
  listingSubType: null,
  propertyType: null,
  city: 'York',
  state: 'PA',
  guestCapacity: null,
  numberOfStalls: 4,
  numberOfPaddocks: null,
  maxTrailerLength: null,
  horseSpace: null,
  amenities: { water: true },
  rules: null,
  details: null,
};

describe('sanitizeTraits', () => {
  it('keeps only known values', () => {
    const t = sanitizeTraits({
      kidFriendly: 'maybe',
      minRiderAge: 7,
      riderLevels: ['beginner', 'pro', 'beginner'],
      themes: ['beach', 'space'],
      lodging: ['cabin'],
      horsesProvided: 'yes',
      keywords: ['  Lake ', 3, ''],
    });
    expect(t.kidFriendly).toBe('unknown');
    expect(t.minRiderAge).toBe(7);
    expect(t.riderLevels).toEqual(['beginner']);
    expect(t.themes).toEqual(['beach']);
    expect(t.horsesProvided).toBeNull();
    expect(t.keywords).toEqual(['lake']);
  });
  it('reads nothing from junk', () => {
    expect(readTraits(null)).toBeNull();
    expect(readTraits([1])).toBeNull();
  });
});

describe('traitHash', () => {
  it('changes when the text changes, not otherwise', () => {
    expect(traitHash(src)).toBe(traitHash({ ...src }));
    expect(traitHash(src)).not.toBe(
      traitHash({ ...src, description: 'Cabin' }),
    );
  });
});
