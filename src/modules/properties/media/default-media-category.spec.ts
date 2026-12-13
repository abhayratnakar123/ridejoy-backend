import { defaultMediaCategory } from './default-media-category';

describe('defaultMediaCategory', () => {
  it('puts horse accommodation photos in the horse facility bucket', () => {
    expect(defaultMediaCategory('horse_accommodation')).toBe('horse_facility');
  });
  it.each(['guest_listing', 'combined', 'day_experience', 'all_inclusive', null, undefined])(
    'puts %s photos in the guest stay bucket',
    (c) => expect(defaultMediaCategory(c)).toBe('guest'),
  );
});
