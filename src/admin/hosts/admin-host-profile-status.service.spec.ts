import type { OnboardingStatusDto } from '../../modules/host-profile/dto/onboarding-status.dto';
import {
  profileGaps,
  profileProgress,
} from './admin-host-profile-status.service';

const status = (
  steps: Partial<OnboardingStatusDto['steps']> = {},
): OnboardingStatusDto =>
  ({
    steps: {
      emailVerified: true,
      phoneVerified: true,
      basicProfileSubmitted: true,
      idDocumentsUploaded: true,
      idVerified: true,
      agreementsAccepted: true,
      backgroundCheckStatus: 'completed_clear',
      stripeConnectStatus: 'enabled',
      taxInfoCollected: false,
      ...steps,
    },
    canPublishListings: true,
    nextStep: null,
    percentComplete: 100,
    hostType: 'individual',
  }) as OnboardingStatusDto;

describe('profileGaps', () => {
  it('reports nothing for a fully onboarded host', () => {
    expect(profileGaps(status())).toEqual([]);
  });

  it('lists host-fixable steps as host actions', () => {
    const gaps = profileGaps(
      status({
        phoneVerified: false,
        idDocumentsUploaded: false,
        idVerified: false,
        stripeConnectStatus: 'not_started',
      }),
    );
    expect(gaps.map((g) => g.key)).toEqual(['phone', 'id_docs', 'payouts']);
    expect(gaps.every((g) => g.hostAction)).toBe(true);
  });

  it('marks ID review as waiting on RideJoy, not the host', () => {
    expect(profileGaps(status({ idVerified: false }))).toEqual([
      {
        key: 'id_review',
        label: 'ID awaiting RideJoy review',
        hostAction: false,
      },
    ]);
  });

  it('never counts the background check', () => {
    for (const backgroundCheckStatus of [
      'not_started',
      'processing',
      'completed_consider',
    ] as const) {
      const s = status({ backgroundCheckStatus });
      s.canPublishListings = false;
      expect(profileProgress(s)).toEqual({
        complete: true,
        percentComplete: 100,
        missing: [],
      });
    }
  });

  it('scores the percentage out of the steps it checks', () => {
    // 2 of 7 missing: phone, and ID upload (which also means no ID review).
    const p = profileProgress(
      status({
        phoneVerified: false,
        idDocumentsUploaded: false,
        idVerified: false,
      }),
    );
    expect(p.complete).toBe(false);
    expect(p.percentComplete).toBe(Math.round((4 / 7) * 100));
  });

  it('includes business steps only for business hosts', () => {
    expect(profileGaps(status()).some((g) => g.key === 'business')).toBe(false);
    const gaps = profileGaps(
      status({
        businessProfileSubmitted: false,
        businessDocumentsUploaded: false,
      }),
    );
    expect(gaps.map((g) => g.key)).toEqual(['business', 'business_docs']);
  });
});
