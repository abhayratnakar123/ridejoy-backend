import { INTERSTATES, findInterstate, stretchInState } from './interstates';
import { findUsPlace, type UsPlace } from '../traveler-listings/us-places';
import {
  destStateIn,
  isTown,
  stateIn,
  stateOfPlace,
} from './smart-search.service';

describe('interstates', () => {
  it('reads the road however it is typed', () => {
    expect(findInterstate('I’m on i 70 through MO')).toBe('I-70');
    expect(findInterstate('driving I-95 through Virginia')).toBe('I-95');
    expect(findInterstate('on interstate 80 in Nebraska')).toBe('I-80');
    expect(findInterstate('I have 70 horses')).toBeNull();
  });
  it('reads the state', () => {
    expect(stateIn('I’m on i 70 through MO and need a horse hotel')).toBe('MO');
    expect(stateIn('on I-80 in Nebraska')).toBe('NE');
    expect(stateIn('I-81 through West Virginia')).toBe('WV');
    expect(stateIn('stalls in me')).toBeNull();
  });
  it('finds the stretch across a state', () => {
    expect(stretchInState('I-70', 'MO')).toEqual({
      from: 'Kansas City, MO',
      to: 'St. Louis, MO',
    });
    // Only one town listed in the state: reach to the neighbours.
    expect(stretchInState('I-70', 'WV')).toEqual({
      from: 'Cambridge, OH',
      to: 'Washington, PA',
    });
    expect(stretchInState('I-70', 'FL')).toBeNull();
  });
});

import { statesMentioned } from './interstates';
import { US_STATE_NAMES } from '../../parks/us-states';

describe('statesMentioned', () => {
  it('reads several states and regions', () => {
    expect(
      statesMentioned(
        'somewhere maybe Wyoming or Colorado Utah Montana somewhere out west in America for a cowboy adventure',
        US_STATE_NAMES,
      )
        .slice(0, 4)
        .sort(),
    ).toEqual(['CO', 'MT', 'UT', 'WY']);
    expect(statesMentioned('a trip in New England', US_STATE_NAMES)).toContain(
      'VT',
    );
  });
  it('does not read West Virginia as Virginia too', () => {
    expect(statesMentioned('trails in West Virginia', US_STATE_NAMES)).toEqual([
      'WV',
    ]);
  });
});

describe('heading somewhere on the highway', () => {
  const t1 =
    'I’m traveling on I 95 south right now I am in North Carolina and I would like to find a stop somewhere in South Carolina for tonight I have one horse';
  it('knows where they are and where they are going', () => {
    expect(stateIn(t1)).toBe('NC');
    expect(destStateIn(t1)).toBe('SC');
    expect(destStateIn('On I-80 headed into Nebraska')).toBe('NE');
    expect(destStateIn('on I-70 in Kansas')).toBeNull();
  });
  it('reads the state of a place', () => {
    const p = (label: string) => ({ label, latitude: 0, longitude: 0 });
    expect(stateOfPlace(p('Florence, SC'))).toBe('SC');
    expect(stateOfPlace(p('South Carolina'))).toBe('SC');
    expect(isTown(p('Florence, SC'))).toBe(true);
    expect(isTown(p('South Carolina'))).toBe(false);
  });
  it('the I-95 stretch through SC stays in SC', () => {
    const s = stretchInState('I-95', 'SC');
    expect(s?.from).toMatch(/SC$/);
    expect(s?.to).toMatch(/SC$/);
  });
});

describe('every interstate town is a real US town, in order', () => {
  const miles = (
    a: { latitude: number; longitude: number },
    b: { latitude: number; longitude: number },
  ) => {
    const r = Math.PI / 180;
    const h =
      Math.sin(((b.latitude - a.latitude) * r) / 2) ** 2 +
      Math.cos(a.latitude * r) *
        Math.cos(b.latitude * r) *
        Math.sin(((b.longitude - a.longitude) * r) / 2) ** 2;
    return 7918 * Math.asin(Math.sqrt(h));
  };
  it.each(Object.keys(INTERSTATES))('%s', (road) => {
    let prev: UsPlace | null = null;
    for (const town of INTERSTATES[road]) {
      const p = findUsPlace(town);
      expect({ town, found: !!p }).toEqual({ town, found: true });
      expect(p!.state).toBe(town.slice(-2));
      if (prev) expect(miles(prev, p!)).toBeLessThan(300);
      prev = p;
    }
  });
  it('covers the coast-to-coast and border-to-border roads', () => {
    for (const r of [
      'I-5',
      'I-10',
      'I-15',
      'I-20',
      'I-25',
      'I-35',
      'I-40',
      'I-55',
      'I-65',
      'I-70',
      'I-75',
      'I-80',
      'I-81',
      'I-85',
      'I-90',
      'I-94',
      'I-95',
    ])
      expect(INTERSTATES[r]).toBeDefined();
  });
});
