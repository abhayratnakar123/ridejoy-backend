import { findUsPlace, findUsState, splitPlace } from './us-places';

const yorkPa = { latitude: 39.96, longitude: -76.73 };

describe('us places', () => {
  it('splits a typed state off', () => {
    expect(splitPlace('York, PA')).toEqual({ name: 'York', state: 'PA' });
    expect(splitPlace('Lexington Ky')).toEqual({
      name: 'Lexington',
      state: 'KY',
    });
    expect(splitPlace('Sioux Falls, South Dakota')).toEqual({
      name: 'Sioux Falls',
      state: 'SD',
    });
    expect(splitPlace('Kansas City')).toEqual({
      name: 'Kansas City',
      state: null,
    });
  });
  it('reads towns the way a rider means them', () => {
    expect(findUsPlace('York', yorkPa)?.state).toBe('PA');
    expect(findUsPlace('York, NE', yorkPa)?.state).toBe('NE');
    expect(findUsPlace('Phoenix', yorkPa)?.state).toBe('AZ');
    expect(findUsPlace('Lexington', yorkPa)?.state).toBe('KY');
    expect(findUsPlace('St. Louis')?.state).toBe('MO');
    expect(findUsPlace('Ocala')?.state).toBe('FL');
  });
});

describe('findUsState', () => {
  it('reads a bare state name as the state', () => {
    const k = findUsState('Kansas');
    expect(k?.code).toBe('KS');
    expect(k!.latitude).toBeGreaterThan(37);
    expect(k!.latitude).toBeLessThan(40);
    expect(findUsState('the state of Tennessee')?.code).toBe('TN');
  });
  it('leaves towns and the ambiguous names alone', () => {
    expect(findUsState('York')).toBeNull();
    expect(findUsState('New York')).toBeNull();
    expect(findUsState('Washington')).toBeNull();
  });
});
