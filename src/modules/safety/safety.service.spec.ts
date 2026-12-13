import type { DataSource } from 'typeorm';
import { isWoman, SafetyService } from './safety.service';

describe('isWoman', () => {
  it.each([
    'Woman',
    'female',
    'F',
    'Trans woman',
    'cis woman',
    'Female (she/her)',
  ])('%s is a woman', (g) => {
    expect(isWoman(g)).toBe(true);
  });
  it.each([
    'Male',
    'man',
    'Non-binary',
    'non binary woman',
    '',
    null,
    'Prefer not to say',
  ])('%s is not', (g) => {
    expect(isWoman(g)).toBe(false);
  });
});

describe('rainbow heart for everyone', () => {
  it('shows to a rider who never answered the LGBTQ+ question', async () => {
    const db = {
      query: jest.fn().mockResolvedValue([
        { id: 'p1', women_yes: 0, lgbtq_yes: 0, host_friendly: true },
        { id: 'p2', women_yes: 5, lgbtq_yes: 3, host_friendly: false },
        { id: 'p3', women_yes: 0, lgbtq_yes: 1, host_friendly: false },
      ]),
    };
    const svc = new SafetyService(db as unknown as DataSource);
    const out = await svc.heartsFor(['p1', 'p2', 'p3'], {
      woman: false,
      lgbtq: false,
      lgbtqAnswer: null,
      gender: null,
    });
    expect(out.get('p1')).toEqual({ lgbtqAffirming: true });
    expect(out.get('p2')).toEqual({ lgbtqAffirming: true });
    expect(out.has('p3')).toBe(false);
  });
});
