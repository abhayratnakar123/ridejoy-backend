import { nightStops, priceUnit } from './route-nights';
import { mergeIntents, sanitize } from './ai-trip-parser';
import { parseTrip } from './trip-parser';

// A straight line due east along the equator, ~1,000 miles.
const line: Array<[number, number]> = Array.from({ length: 101 }, (_, i) => [
  i * 0.1447,
  0,
]);

describe('nightStops', () => {
  it('stops every 8 hours of a 27-hour drive: 3 nights', () => {
    const n = nightStops(line, 27 * 3600, 8);
    expect(n.map((x) => x.night)).toEqual([1, 2, 3]);
    // 8 of 27 hours is ~30% of the way.
    expect(n[0].longitude).toBeCloseTo(14.47 * (8 / 27), 1);
    expect(n[2].miles).toBeGreaterThan(n[1].miles);
  });

  it('drives a 9-hour trip in one day', () => {
    expect(nightStops(line, 9 * 3600, 8)).toEqual([]);
  });

  it('needs a night for a 10-hour trip', () => {
    expect(nightStops(line, 10 * 3600, 8)).toHaveLength(1);
  });
});

describe('priceUnit', () => {
  it('follows the switches the host turned on', () => {
    expect(
      priceUnit({
        perHorse: 30,
        perHorseEnabled: true,
        perNightEnabled: false,
      }),
    ).toBe('per horse');
    expect(
      priceUnit({ perNight: 50, perNightEnabled: true, perHorse: 20 }),
    ).toBe('per night');
    expect(
      priceUnit({ flatRatePerPerson: 120, flatRatePerPersonEnabled: true }),
    ).toBe('per person');
    expect(priceUnit(null)).toBe('per night');
  });
});

describe('AI reading', () => {
  it('drops malformed fields', () => {
    expect(
      sanitize({
        kind: 'teleport',
        horses: -2,
        people: 2.5,
        date: 'March 12',
        category: 'spa',
      }),
    ).toEqual({
      from: null,
      to: null,
      near: null,
      date: null,
      nights: null,
      horses: null,
      people: null,
      category: null,
      horsesProvided: false,
      bigRig: false,
      pets: false,
    });
  });

  it('fills gaps in the built-in reading without wiping what it found', () => {
    const rules = parseTrip('from sioux falls to phoenix with 3 horses');
    const merged = mergeIntents(
      rules,
      sanitize({
        kind: 'route',
        from: 'Sioux Falls, SD',
        to: 'Phoenix, AZ',
        people: 2,
      }),
    );
    expect(merged).toMatchObject({
      kind: 'route',
      from: 'Sioux Falls, SD',
      to: 'Phoenix, AZ',
      horses: 3,
      people: 2,
    });
  });

  it('falls back to place when the AI calls it a route without both ends', () => {
    const merged = mergeIntents(
      parseTrip('stalls near ocala'),
      sanitize({ kind: 'route', from: null, to: 'Ocala, FL' }),
    );
    expect(merged.kind).toBe('place');
  });
});
