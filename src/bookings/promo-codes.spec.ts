import { isNoTravelerFeeCode, normalizePromoCode } from './promo-codes';

describe('promo codes', () => {
  it('normalizes case and spaces', () => {
    expect(normalizePromoCode(' thank you ')).toBe('THANKYOU');
    expect(normalizePromoCode(undefined)).toBe('');
  });
  it('recognizes the no-fee code', () => {
    expect(isNoTravelerFeeCode('THANKYOU')).toBe(true);
    expect(isNoTravelerFeeCode('NOPE')).toBe(false);
  });
});
