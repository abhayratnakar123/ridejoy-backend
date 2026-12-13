import { BadRequestException } from '@nestjs/common';
import {
  buildListingFields,
  farmSettingsFields,
  photoBucket,
  priceUnit,
} from './quick-build.kinds';
import { QuickBuildService } from './quick-build.service';

const ctx = { farmName: 'Wonder Acres', place: 'York, PA' };

describe('buildListingFields', () => {
  it('turns stalls into a horse layover priced per horse', () => {
    const f = buildListingFields(
      { kind: 'stalls', count: 12, price: 35, extras: ['water', 'shavings'] },
      ctx,
    );
    expect(f).toMatchObject({
      title: 'Bedded Overnight Stalls at Wonder Acres',
      listingCategory: 'horse_accommodation',
      listingSubType: 'horse_layover',
      horseSpace: 'stalls',
      unitsTotal: 12,
      numberOfStalls: 12,
      basePrice: 35,
      pricing: {
        perHorseEnabled: true,
        perHorse: 35,
        minimumStay: 'no_minimum',
      },
      amenities: { waterAvailable: true, shavingsIncluded: true },
    });
    expect(f.description).toContain(
      '12 stalls for an easy overnight layover at Wonder Acres in York, PA.',
    );
    expect(f.description).toContain('Included: water and shavings.');
    expect(priceUnit('stalls')).toBe('per horse, per night');
  });

  it('prices trailer parking per rig and RV sites per night', () => {
    expect(
      buildListingFields({ kind: 'trailer_parking', count: 3, price: 20 }, ctx),
    ).toMatchObject({
      horseSpace: 'trailer_parking_only',
      numberOfRigs: 3,
      pricing: { perRigEnabled: true, perRig: 20 },
    });
    const rv = buildListingFields(
      {
        kind: 'rv_hookups',
        count: 4,
        price: 40,
        extras: ['amp30', 'amp50', 'water'],
      },
      ctx,
    );
    expect(rv.amenities).toEqual({
      electric30Amp: true,
      electric50Amp: true,
      waterHookup: true,
    });
    expect(rv.description).toContain(
      '30-amp electric, 50-amp electric and water',
    );
    expect(
      buildListingFields({ kind: 'rv_hookups', count: 4, price: 40 }, ctx),
    ).toMatchObject({
      listingCategory: 'guest_listing',
      listingSubType: 'rv_trailer',
      propertyType: 'rv_spot',
      unitsTotal: 4,
      pricing: { perNightEnabled: true, perNight: 40 },
    });
  });

  it('makes experiences per person with their type', () => {
    expect(
      buildListingFields({ kind: 'trail_rides', price: 75 }, ctx),
    ).toMatchObject({
      listingCategory: 'day_experience',
      listingSubType: 'single_day_experience',
      pricing: { flatRatePerPersonEnabled: true, flatRatePerPerson: 75 },
      amenities: { experienceType: 'trail_ride' },
    });
    expect(
      buildListingFields(
        { kind: 'multi_day_trip', price: 1800, nights: 4 },
        ctx,
      ),
    ).toMatchObject({
      listingCategory: 'all_inclusive',
      amenities: { overnightNights: 4, totalDays: 5 },
    });
  });

  it('keeps the host’s own name and words for something not listed', () => {
    const f = buildListingFields(
      {
        kind: 'other',
        otherFor: 'horses',
        otherName: 'Creekside Turnout',
        price: 30,
        notes: 'Hose water, no electric.',
      },
      ctx,
    );
    expect(f).toMatchObject({
      title: 'Creekside Turnout at Wonder Acres',
      horseSpace: 'Creekside Turnout',
    });
    expect(f.description).toContain('Hose water, no electric.');
  });

  it('never mentions payment outside the app', () => {
    const f = buildListingFields({ kind: 'cabin', price: 120, sleeps: 4 }, ctx);
    expect(String(f.description)).toContain('right here in RideJoy');
    expect(String(f.description)).not.toMatch(/venmo|cash|check/i);
    expect(f).toMatchObject({ guestCapacity: 4, unitsTotal: 1 });
  });

  it('files photos where the wizard does', () => {
    expect(photoBucket('horse_accommodation')).toBe('horseFacilityPhotos');
    expect(photoBucket('guest_listing')).toBe('guestPhotos');
    expect(photoBucket('day_experience')).toBe('ridingPhotos');
  });
});

describe('ride length and farm settings', () => {
  it('stores and describes how long an experience runs', () => {
    const f = buildListingFields(
      { kind: 'trail_rides', price: 75, duration: 'half_day' },
      ctx,
    );
    expect(f.amenities).toMatchObject({ experienceDuration: 'half_day' });
    expect(f.description).toContain('Plan on a half day.');
  });

  it('writes farm answers with the full editor’s keys', () => {
    const farm = {
      checkIn: '3_to_8pm' as const,
      checkOut: '11am' as const,
      parking: 'pull_through' as const,
      maxTrailerFt: 50,
      paperwork: 'coggins' as const,
      quietHours: '10pm_7am' as const,
      cancellation: 'flexible' as const,
      hayPerBale: 12,
      shavingsPerBag: 10,
    };
    expect(farmSettingsFields(farm, 'horse_accommodation')).toMatchObject({
      checkinInstructions: {
        arrivalType: 'between',
        arrivalBetweenStart: '15:00',
        arrivalBetweenEnd: '20:00',
      },
      checkoutInstructions: {
        checkoutType: 'must_checkout_by',
        checkoutByTime: '11:00',
      },
      parkingType: 'pull_through',
      maxTrailerLength: '50',
      cancellationPreset: 'flexible',
      rules: {
        quick_rules: {
          quietHours: true,
          quietHoursStart: '22:00',
          quietHoursEnd: '07:00',
        },
        cogginsRequired: 'yes',
      },
      pricing: {
        hayBaleEnabled: true,
        hayBaleFee: 12,
        shavingsEnabled: true,
        shavingsFee: 10,
        cleaningFeeEnabled: false,
      },
    });
    // Hay and shavings aren't sold with an RV site.
    expect(farmSettingsFields(farm, 'guest_listing').pricing).toBeUndefined();
    expect(farmSettingsFields(undefined, 'guest_listing')).toEqual({});
  });
});

describe('QuickBuildService', () => {
  const user = {
    id: 'u1',
    idVerified: false,
    addressStreet1: '1 Barn Rd',
    addressCity: 'York',
    addressState: 'PA',
    addressZipcode: '17402',
    addressLatitude: 39.96,
    addressLongitude: -76.73,
  };

  function make(over: Partial<typeof user> = {}) {
    let n = 0;
    const properties = {
      createDraft: jest.fn(() =>
        Promise.resolve({ id: `p${++n}`, status: 'draft', currentStep: 1 }),
      ),
      update: jest.fn(() => Promise.resolve({})),
      publish: jest.fn((_u: string, id: string) =>
        id === 'p2'
          ? Promise.reject(new Error('boom'))
          : Promise.resolve({ id, title: `T ${id}`, status: 'active' }),
      ),
    };
    const users = {
      findOne: jest.fn(() => Promise.resolve({ ...user, ...over })),
    };
    const businessProfiles = {
      findOne: jest.fn(() =>
        Promise.resolve({ id: 'b1', businessName: 'Wonder Acres' }),
      ),
    };
    const svc = new QuickBuildService(
      properties as never,
      users as never,
      businessProfiles as never,
    );
    return { svc, properties };
  }

  it('publishes each item, places it at the host’s address, and reports failures per item', async () => {
    const { svc, properties } = make();
    const res = await svc.build('u1', {
      items: [
        {
          kind: 'stalls',
          count: 12,
          price: 35,
          photos: ['https://res.cloudinary.com/x/a.jpg'],
        },
        { kind: 'rv_hookups', count: 4, price: 40 },
      ],
    });
    expect(properties.createDraft).toHaveBeenCalledWith('u1', 'b1');
    expect(properties.update).toHaveBeenCalledWith(
      'u1',
      'p1',
      expect.objectContaining({
        city: 'York',
        state: 'PA',
        latitude: 39.96,
        horseFacilityPhotos: ['https://res.cloudinary.com/x/a.jpg'],
      }),
    );
    expect(res.idVerified).toBe(false);
    expect(res.listings[0]).toMatchObject({
      id: 'p1',
      status: 'active',
      error: null,
    });
    expect(res.listings[1]).toMatchObject({
      id: 'p2',
      status: 'draft',
      error: 'boom',
    });
  });

  it('asks for an address when there is none', async () => {
    const { svc } = make({
      addressCity: null as never,
      addressLatitude: null as never,
    });
    await expect(
      svc.build('u1', { items: [{ kind: 'stalls', price: 35 }] }),
    ).rejects.toThrow(BadRequestException);
  });
});
