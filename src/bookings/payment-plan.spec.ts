import {
  addMonths,
  buildPaymentSchedule,
  normalizePlanSettings,
  PaymentPlanSettings,
} from './payment-plan';

const ART: PaymentPlanSettings = {
  enabled: true,
  depositCents: 50_000,
  balanceDueDays: 60,
  minTripCents: 0,
};

describe('normalizePlanSettings', () => {
  it('reads a valid setting', () => {
    expect(
      normalizePlanSettings({
        enabled: true,
        depositCents: 50000,
        balanceDueDays: 60,
      }),
    ).toEqual(ART);
  });

  it.each([
    [null],
    [{ enabled: false, depositCents: 50000, balanceDueDays: 60 }],
    [{ enabled: true, depositCents: 0, balanceDueDays: 60 }],
    [{ enabled: true, depositCents: 50000, balanceDueDays: 5 }],
    [{ enabled: true, depositCents: 50000, balanceDueDays: 'x' }],
  ])('rejects %p', (raw) => {
    expect(normalizePlanSettings(raw)).toBeNull();
  });
});

describe('buildPaymentSchedule', () => {
  it('never offers a plan on a trip under $1,000, even if the host allows it', () => {
    const base = {
      serviceFeesCents: 0,
      settings: { ...ART, depositCents: 10_000, minTripCents: 0 },
      checkInDate: '2027-07-20',
      today: '2026-11-22',
    };
    expect(buildPaymentSchedule({ ...base, tripTotalCents: 99_999 })).toBeNull();
    expect(buildPaymentSchedule({ ...base, tripTotalCents: 100_000 })).not.toBeNull();
  });

  it('splits a $5,435 trip into deposit + monthly payments ending 60 days out', () => {
    const s = buildPaymentSchedule({
      tripTotalCents: 543_500,
      serviceFeesCents: 25_881,
      settings: ART,
      checkInDate: '2027-07-20',
      today: '2026-11-22',
    })!;

    expect(s.firstChargeCents).toBe(75_881);
    expect(s.balanceDueDate).toBe('2027-05-21');
    expect(s.installments.map((i) => i.dueDate)).toEqual([
      '2026-12-21',
      '2027-01-21',
      '2027-02-21',
      '2027-03-21',
      '2027-04-21',
      '2027-05-21',
    ]);
    const sum =
      s.firstChargeCents +
      s.installments.reduce((acc, i) => acc + i.amountCents, 0);
    expect(sum).toBe(543_500);
    // Even amounts after the first.
    expect(
      new Set(s.installments.slice(1).map((i) => i.amountCents)).size,
    ).toBe(1);
  });

  it('is not offered when the balance would be due within two weeks', () => {
    expect(
      buildPaymentSchedule({
        tripTotalCents: 300_000,
        serviceFeesCents: 0,
        settings: ART,
        checkInDate: '2027-01-30',
        today: '2026-11-22',
      }),
    ).toBeNull();
  });

  it('is not offered below the host minimum or when the deposit covers it', () => {
    expect(
      buildPaymentSchedule({
        tripTotalCents: 150_000,
        serviceFeesCents: 0,
        settings: { ...ART, minTripCents: 200_000 },
        checkInDate: '2027-07-20',
        today: '2026-11-22',
      }),
    ).toBeNull();
    expect(
      buildPaymentSchedule({
        tripTotalCents: 50_000,
        serviceFeesCents: 0,
        settings: ART,
        checkInDate: '2027-07-20',
        today: '2026-11-22',
      }),
    ).toBeNull();
  });

  it('caps at 12 monthly payments', () => {
    const s = buildPaymentSchedule({
      tripTotalCents: 1_000_000,
      serviceFeesCents: 0,
      settings: ART,
      checkInDate: '2029-07-20',
      today: '2026-11-22',
    })!;
    expect(s.installments).toHaveLength(12);
    expect(s.installments[11].dueDate).toBe(s.balanceDueDate);
  });

  it('a plan offered 3 weeks before the due date is a single payment', () => {
    const s = buildPaymentSchedule({
      tripTotalCents: 300_000,
      serviceFeesCents: 0,
      settings: ART,
      checkInDate: '2027-02-10',
      today: '2026-11-22',
    })!;
    expect(s.installments).toEqual([
      { seq: 1, dueDate: '2026-12-12', amountCents: 250_000 },
    ]);
  });
});

describe('addMonths', () => {
  it('clamps to the end of a shorter month', () => {
    expect(addMonths('2027-03-31', -1)).toBe('2027-02-28');
    expect(addMonths('2028-03-31', -1)).toBe('2028-02-29');
  });
});
