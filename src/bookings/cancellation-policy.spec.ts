import { describePolicy } from './cancellation-policy';

describe('describePolicy', () => {
  it('puts a preset in plain words', () => {
    expect(
      describePolicy({
        mode: 'preset',
        preset: 'moderate',
        nonRefundableDepositCents: 5000,
      }),
    ).toEqual({
      label: 'Moderate',
      lines: [
        'Full refund if you cancel at least 5 days before check-in.',
        'Cancel later than that and the stay is not refunded.',
        'The $50 deposit is not refundable.',
      ],
    });
  });
  it('lists a custom ladder, farthest out first', () => {
    const d = describePolicy({
      mode: 'custom',
      policyId: null,
      version: null,
      tiers: [
        { daysBefore: 7, refundPercent: 50 },
        { daysBefore: 30, refundPercent: 100 },
      ],
      notes: null,
      nonRefundableDepositCents: 0,
    });
    expect(d.lines).toEqual([
      'Cancel 30+ days before check-in: 100% back.',
      'Cancel 7+ days before check-in: 50% back.',
    ]);
  });
});
