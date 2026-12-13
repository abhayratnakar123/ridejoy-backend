import { resolveDisplayName } from './display-name.util';

/**
 * The case that matters most is the third one. `preferredName ?? firstLast`
 * passed every obvious test — null preferred names fall through correctly — but
 * silently returned '' for the 64 of 115 production users whose preferred_name
 * is an empty string rather than NULL, blanking their name in chat.
 */
describe('resolveDisplayName', () => {
  it('prefers the preferred name', () => {
    expect(
      resolveDisplayName({
        preferredName: 'Ada',
        firstName: 'Augusta',
        lastName: 'King',
      }),
    ).toBe('Ada');
  });

  it('falls back to first + last when preferred name is null', () => {
    expect(
      resolveDisplayName({
        preferredName: null,
        firstName: 'Augusta',
        lastName: 'King',
      }),
    ).toBe('Augusta King');
  });

  // The regression this util was created for.
  it.each([
    ['empty string', ''],
    ['single space', ' '],
    ['tab', '\t'],
    ['multiple spaces', '   '],
  ])('falls back when preferred name is %s', (_label, preferredName) => {
    expect(
      resolveDisplayName({
        preferredName,
        firstName: 'Augusta',
        lastName: 'King',
      }),
    ).toBe('Augusta King');
  });

  it('handles a first name with no last name', () => {
    expect(
      resolveDisplayName({ preferredName: '', firstName: 'Augusta' }),
    ).toBe('Augusta');
  });

  it('handles a last name with no first name', () => {
    expect(resolveDisplayName({ lastName: 'King' })).toBe('King');
  });

  it('trims surrounding whitespace', () => {
    expect(resolveDisplayName({ preferredName: '  Ada  ' })).toBe('Ada');
    expect(
      resolveDisplayName({ firstName: ' Augusta ', lastName: ' King ' }),
    ).toBe('Augusta King');
  });

  it('does not leave a dangling separator when one part is blank', () => {
    // Guards the `filter` — a naive join would produce 'Augusta ' or ' King'.
    expect(resolveDisplayName({ firstName: 'Augusta', lastName: '   ' })).toBe(
      'Augusta',
    );
    expect(resolveDisplayName({ firstName: '', lastName: 'King' })).toBe(
      'King',
    );
  });

  describe('returns null so callers pick their own fallback', () => {
    it('when every field is blank', () => {
      expect(
        resolveDisplayName({
          preferredName: '',
          firstName: '',
          lastName: '   ',
        }),
      ).toBeNull();
    });

    it('when every field is null', () => {
      expect(
        resolveDisplayName({
          preferredName: null,
          firstName: null,
          lastName: null,
        }),
      ).toBeNull();
    });

    it('when the object is empty', () => {
      expect(resolveDisplayName({})).toBeNull();
    });

    it('when there is no user', () => {
      expect(resolveDisplayName(null)).toBeNull();
      expect(resolveDisplayName(undefined)).toBeNull();
    });
  });
});
