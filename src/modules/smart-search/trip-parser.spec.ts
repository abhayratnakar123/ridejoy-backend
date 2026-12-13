import { parseDate, parseTrip } from './trip-parser';

// A Sunday, so weekday maths is easy to check.
const TODAY = new Date(Date.UTC(2026, 10, 22));

describe('parseTrip', () => {
  it('reads a full route sentence', () => {
    const t = parseTrip(
      'I am traveling with 3 horses from Sioux Falls, SD to Phoenix, AZ, leaving March 12',
      TODAY,
    );
    expect(t).toMatchObject({
      kind: 'route',
      from: 'Sioux Falls, SD',
      to: 'Phoenix, AZ',
      horses: 3,
      date: '2027-03-12',
      category: 'overnight',
    });
  });

  it('reads a route with no "from"', () => {
    const t = parseTrip('Sioux Falls to Phoenix with three horses', TODAY);
    expect(t).toMatchObject({
      kind: 'route',
      from: 'Sioux Falls',
      to: 'Phoenix',
      horses: 3,
    });
  });

  it('reads a route said mid-sentence', () => {
    const t = parseTrip(
      'we are hauling 2 horses Ocala to Lexington next weekend',
      TODAY,
    );
    expect(t).toMatchObject({
      kind: 'route',
      from: 'Ocala',
      to: 'Lexington',
      horses: 2,
      date: '2026-12-04',
    });
  });

  it('reads a stall for tonight near a town', () => {
    const t = parseTrip('Overnight stall near Amarillo tonight', TODAY);
    expect(t).toMatchObject({
      kind: 'place',
      near: 'Amarillo',
      date: '2026-11-22',
      category: 'overnight',
    });
  });

  it('reads a weekend getaway in a state', () => {
    const t = parseTrip('Weekend getaway with my horse in Virginia', TODAY);
    expect(t).toMatchObject({
      kind: 'place',
      near: 'Virginia',
      category: 'weekend',
      horses: 1,
    });
  });

  it('reads a ride where the host has the horses', () => {
    const t = parseTrip(
      'Trail ride near Nashville where they provide the horses',
      TODAY,
    );
    expect(t).toMatchObject({
      kind: 'place',
      near: 'Nashville',
      horsesProvided: true,
    });
  });

  it('reads a bucket-list trip abroad', () => {
    const t = parseTrip('Bucket-list ride in Ireland', TODAY);
    expect(t).toMatchObject({
      kind: 'place',
      near: 'Ireland',
      category: 'bucket_list',
    });
  });

  it('does not read "I want to go to" as a route', () => {
    const t = parseTrip('I want to go to Ocala with my husband', TODAY);
    expect(t.kind).toBe('place');
    expect(t.near).toBe('Ocala');
    expect(t.people).toBe(2);
  });

  it('notices a big rig', () => {
    expect(
      parseTrip('Harrisburg to Tulsa pulling a big rig', TODAY),
    ).toMatchObject({ kind: 'route', bigRig: true });
  });

  it('leaves a plain word alone', () => {
    expect(parseTrip('cabins', TODAY)).toMatchObject({
      kind: 'browse',
      category: 'weekend',
    });
  });
});

describe('parseDate', () => {
  it('rolls a past date into next year', () => {
    expect(parseDate('march 12', TODAY)?.date).toBe('2027-03-12');
    expect(parseDate('december 1', TODAY)?.date).toBe('2026-12-01');
  });
  it('reads slashes and weekdays', () => {
    expect(parseDate('leaving 3/12', TODAY)?.date).toBe('2027-03-12');
    expect(parseDate('this friday', TODAY)?.date).toBe('2026-11-27');
    expect(parseDate('tomorrow', TODAY)?.date).toBe('2026-11-23');
  });
});

describe('people in plain words', () => {
  const today = new Date('2026-11-23T12:00:00Z');
  it.each([
    ['weekend getaway for two', 2],
    ['a cabin for 4 near Ocala', 4],
    ['romantic weekend in Virginia', 2],
  ])('%s', (text, n) => expect(parseTrip(text, today).people).toBe(n));
  it('does not read horses or nights as people', () => {
    expect(parseTrip('stalls for 2 horses', today).people).toBeNull();
    expect(parseTrip('a cabin for 3 nights', today).people).toBeNull();
  });
});

describe('kinds of places are not places', () => {
  const today = new Date('2026-11-23T12:00:00Z');
  it.each([
    'So I want to find a horseback riding adventure for me and my hubby',
    'a fun getaway near the beach',
    'cabin retreat in the mountains',
  ])('%s', (text) => expect(parseTrip(text, today).near).toBeNull());
  it('keeps real names', () => {
    expect(parseTrip('weekend in the Smoky Mountains', today).near).toBe(
      'Smoky Mountains',
    );
    expect(parseTrip('stalls near West Virginia', today).near).toBe(
      'West Virginia',
    );
  });
});

describe('"for a" is not a head count', () => {
  it('reads the husband, not "for a cowboy adventure"', () => {
    expect(
      parseTrip(
        'somewhere out west for a cowboy adventure myself and my husband',
        new Date('2026-11-23T12:00:00Z'),
      ).people,
    ).toBe(2);
  });
});

describe('pets', () => {
  const today = new Date('2026-11-23T12:00:00Z');
  it.each([
    'going to san jose with my dog',
    'weekend getaway with the pups and two horses',
    'stalls near Ocala, bringing our cat',
    'pet friendly cabin in Tennessee',
  ])('%s', (t) => expect(parseTrip(t, today).pets).toBe(true));
  it.each([
    'cattle drive in Wyoming',
    'stalls near Ocala for 2 horses',
    'no dogs, just me and my horse',
  ])('not: %s', (t) => expect(parseTrip(t, today).pets).toBe(false));
});
