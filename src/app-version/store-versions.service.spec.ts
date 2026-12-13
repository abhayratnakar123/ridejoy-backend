import { cleanVersion, parsePlayVersion } from './store-versions.service';

describe('store version parsing', () => {
  it('reads the version Google Play embeds in the listing page', () => {
    expect(parsePlayVersion('…,[[["1.1.1"]],[[[34]]…')).toBe('1.1.1');
    expect(parsePlayVersion('<html>no version here</html>')).toBeNull();
  });

  it('only accepts dotted version numbers', () => {
    expect(cleanVersion('1.0.7')).toBe('1.0.7');
    expect(cleanVersion('Varies with device')).toBeNull();
    expect(cleanVersion(7)).toBeNull();
  });
});
