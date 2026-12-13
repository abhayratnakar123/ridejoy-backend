import { buildStripeShipping } from './stripe.service';

/**
 * These tests exist because of a specific failure mode: Stripe rejects a
 * `shipping` object with missing required members, and that rejection happens at
 * PaymentIntent creation. So a half-filled traveler profile wouldn't just fail
 * to enable Affirm — it would take card payments down with it. The rule this
 * pins is all-or-nothing: a complete address or no `shipping` key at all.
 */
describe('buildStripeShipping', () => {
  const complete = {
    name: 'Ada Lovelace',
    line1: '742 Evergreen Terrace',
    city: 'Austin',
    state: 'TX',
    postalCode: '78701',
  };

  it('builds shipping from a complete address', () => {
    expect(buildStripeShipping(complete)).toEqual({
      name: 'Ada Lovelace',
      address: {
        line1: '742 Evergreen Terrace',
        city: 'Austin',
        state: 'TX',
        postal_code: '78701',
        country: 'US',
      },
    });
  });

  it('includes line2 only when present', () => {
    const withLine2 = buildStripeShipping({ ...complete, line2: 'Apt 4B' });
    expect(withLine2?.address).toHaveProperty('line2', 'Apt 4B');

    // Absent rather than an empty string — Stripe echoes what it is sent.
    expect(buildStripeShipping(complete)?.address).not.toHaveProperty('line2');
  });

  it('defaults country to US', () => {
    // Affirm is US-only and there is no country column on users, so US is the
    // only value that could be correct here.
    expect(buildStripeShipping(complete)?.address.country).toBe('US');
  });

  it('respects an explicit country', () => {
    expect(
      buildStripeShipping({ ...complete, country: 'CA' })?.address.country,
    ).toBe('CA');
  });

  // The whole point of the guard: never emit a partial address.
  describe('omits shipping entirely', () => {
    it.each([
      ['name', { ...complete, name: null }],
      ['line1', { ...complete, line1: null }],
      ['city', { ...complete, city: null }],
      ['state', { ...complete, state: null }],
      ['postalCode', { ...complete, postalCode: null }],
    ])('when %s is missing', (_field, input) => {
      expect(buildStripeShipping(input)).toBeUndefined();
    });

    it.each([
      ['whitespace-only name', { ...complete, name: '   ' }],
      ['empty line1', { ...complete, line1: '' }],
      ['whitespace-only zip', { ...complete, postalCode: '\t' }],
    ])('when %s is blank', (_case, input) => {
      expect(buildStripeShipping(input)).toBeUndefined();
    });

    it('when the traveler has no address row at all', () => {
      expect(buildStripeShipping(null)).toBeUndefined();
      expect(buildStripeShipping(undefined)).toBeUndefined();
    });

    // ~35 of 115 real travelers are in exactly this state.
    it('when every field is empty', () => {
      expect(
        buildStripeShipping({
          name: '',
          line1: '',
          city: '',
          state: '',
          postalCode: '',
        }),
      ).toBeUndefined();
    });
  });

  it('trims surrounding whitespace', () => {
    const result = buildStripeShipping({
      name: '  Ada Lovelace  ',
      line1: ' 742 Evergreen Terrace ',
      city: ' Austin ',
      state: ' TX ',
      postalCode: ' 78701 ',
    });

    expect(result).toEqual({
      name: 'Ada Lovelace',
      address: {
        line1: '742 Evergreen Terrace',
        city: 'Austin',
        state: 'TX',
        postal_code: '78701',
        country: 'US',
      },
    });
  });
});
