import { parsePlaceQuery } from './us-states';

describe('parsePlaceQuery', () => {
  it.each([
    ['craig, colorado', 'craig', ['CO']],
    ['Craig, CO', 'Craig', ['CO']],
    ['Lorena, Texas, USA', 'Lorena', ['TX']],
    ['Ocala, FL, United States', 'Ocala', ['FL']],
    ['New York, New York', 'New York', ['NY']],
    ['Oklahoma City,OK', 'Oklahoma City', ['OK']],
  ])('splits %p into place and state', (text, place, stateCodes) => {
    expect(parsePlaceQuery(text)).toEqual({ place, stateCodes });
  });

  it.each([
    ['craig, colo', 'craig', ['CO']],
    ['craig, co', 'craig', ['CO']],
    ['Lorena, Tex', 'Lorena', ['TX']],
  ])('matches a half-typed state in %p', (text, place, stateCodes) => {
    expect(parsePlaceQuery(text)).toEqual({ place, stateCodes });
  });

  it('matches every state a short prefix can mean', () => {
    const { place, stateCodes } = parsePlaceQuery('craig, new');
    expect(place).toBe('craig');
    expect(stateCodes).toEqual(expect.arrayContaining(['NH', 'NJ', 'NM', 'NY']));
  });

  it.each([
    ['Craig', 'Craig'],
    ['craig,', 'craig'],
    ['Colorado', 'Colorado'],
    ['Texas, USA', 'Texas'],
    ['Paris, France', 'Paris, France'],
    ['', ''],
  ])('leaves %p without a state', (text, place) => {
    expect(parsePlaceQuery(text)).toEqual({ place, stateCodes: null });
  });

  it.each([
    ['Ocala FL', 'Ocala', ['FL']],
    ['ocala fl', 'ocala', ['FL']],
    ['Palermo Maine', 'Palermo', ['ME']],
    ['Palermo ME', 'Palermo', ['ME']],
    ['lexington kentucky', 'lexington', ['KY']],
    ['Santa Fe New Mexico', 'Santa Fe', ['NM']],
    ['York PA', 'York', ['PA']],
  ])('splits a trailing state without a comma: %s', (text, place, stateCodes) => {
    expect(parsePlaceQuery(text)).toEqual({ place, stateCodes });
  });

  it.each([
    ['New York'],
    ['Kentucky Horse Park'],
    ['Florida'],
    ['come ride with me'],
    ['Romance on the Ranch'],
  ])('keeps text without a trailing state whole: %s', (text) => {
    expect(parsePlaceQuery(text)).toEqual({ place: text, stateCodes: null });
  });
});
