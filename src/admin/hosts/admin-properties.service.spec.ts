import type { PropertiesService } from '../../modules/properties/properties.service';
import type { CloudinaryService } from '../../services/cloudinary/cloudinary.service';
import type { AuditLogService } from '../audit/audit-log.service';
import type { AdminJwtPayload } from '../auth/admin-jwt.strategy';
import type { AdminListingsService } from '../queues/admin-listings.service';
import {
  AdminPropertiesService,
  missingForPublish,
} from './admin-properties.service';

const PROPERTY_ID = '00000000-0000-0000-0000-0000000000p1';
const HOST_ID = '00000000-0000-0000-0000-0000000000h1';
const ADMIN = {
  sub: '00000000-0000-0000-0000-00000000ad01',
} as AdminJwtPayload;

interface AuditEntry {
  action: string;
  targetId: string;
  reason?: string;
  ipAddress?: string;
  payload: Record<string, unknown>;
}

/** Arguments of a mock's first call, typed for the assertions that follow. */
function firstCall<T extends unknown[]>(mock: jest.Mock): T {
  return (mock.mock.calls as unknown[][])[0] as T;
}

const publishable = {
  id: PROPERTY_ID,
  ownerId: HOST_ID,
  title: 'Cedar Creek Barn',
  listingCategory: 'horse_accommodation',
  city: 'Ocala',
  state: 'FL',
  status: 'draft',
};

describe('missingForPublish', () => {
  it('passes a named, typed, located listing', () => {
    expect(missingForPublish(publishable as never)).toEqual([]);
  });

  it('treats the draft placeholder title as missing', () => {
    expect(
      missingForPublish({ ...publishable, title: 'Untitled Listing' } as never),
    ).toEqual(['title']);
  });

  it('lists every gap', () => {
    expect(
      missingForPublish({
        title: ' ',
        listingCategory: null,
        city: '',
        state: null,
      } as never),
    ).toEqual(['title', 'listing type', 'city', 'state']);
  });
});

describe('AdminPropertiesService', () => {
  let properties: { findOne: jest.Mock };
  let listings: { findOne: jest.Mock };
  let users: { findOne: jest.Mock };
  let businessProfiles: { findOne: jest.Mock };
  let propertiesSvc: {
    publish: jest.Mock;
    update: jest.Mock;
    softDelete: jest.Mock;
    findPendingListingCancellationPolicy: jest.Mock;
  };
  let adminListings: { unpublish: jest.Mock };
  let audit: { write: jest.Mock };
  let service: AdminPropertiesService;

  const verifyHost = (idVerified: boolean, insurance: string | null) => {
    users.findOne.mockResolvedValue({ id: HOST_ID, idVerified });
    businessProfiles.findOne.mockResolvedValue(
      insurance ? { id: 'bp', insuranceVerificationStatus: insurance } : null,
    );
  };

  beforeEach(() => {
    properties = { findOne: jest.fn().mockResolvedValue({ ...publishable }) };
    listings = { findOne: jest.fn() };
    users = { findOne: jest.fn() };
    businessProfiles = { findOne: jest.fn() };
    propertiesSvc = {
      publish: jest
        .fn()
        .mockResolvedValue({ id: PROPERTY_ID, status: 'active' }),
      update: jest.fn().mockResolvedValue({ id: PROPERTY_ID }),
      softDelete: jest.fn().mockResolvedValue({ success: true }),
      findPendingListingCancellationPolicy: jest.fn().mockResolvedValue(null),
    };
    adminListings = { unpublish: jest.fn().mockResolvedValue(undefined) };
    audit = { write: jest.fn().mockResolvedValue(undefined) };

    service = new AdminPropertiesService(
      properties as never,
      listings as never,
      users as never,
      {} as never,
      businessProfiles as never,
      propertiesSvc as unknown as PropertiesService,
      adminListings as unknown as AdminListingsService,
      {} as CloudinaryService,
      audit as unknown as AuditLogService,
    );
  });

  describe('publish', () => {
    it('publishes an unverified host without a reason, noting it for the audit', async () => {
      verifyHost(false, 'pending');

      await service.publish(PROPERTY_ID, {}, ADMIN, '1.2.3.4');

      expect(propertiesSvc.publish).toHaveBeenCalledWith(
        HOST_ID,
        PROPERTY_ID,
        {},
        { skipCancellationPolicyGate: false },
      );
      const [entry] = firstCall<[AuditEntry]>(audit.write);
      expect(entry).toMatchObject({
        action: 'admin.property.publish',
        targetId: PROPERTY_ID,
        ipAddress: '1.2.3.4',
        payload: { idVerified: false },
      });
      expect(entry.reason).toBeUndefined();
    });

    it('checks required fields before publishing', async () => {
      properties.findOne.mockResolvedValue({ ...publishable, city: null });
      verifyHost(true, 'approved');

      await expect(
        service.publish(PROPERTY_ID, { reason: 'x' }, ADMIN, null),
      ).rejects.toThrow('Fill in the city before publishing.');
      expect(propertiesSvc.publish).not.toHaveBeenCalled();
    });

    it('refuses a listing that is already live', async () => {
      properties.findOne.mockResolvedValue({
        ...publishable,
        status: 'active',
      });
      await expect(
        service.publish(PROPERTY_ID, {}, ADMIN, null),
      ).rejects.toThrow('already published');
    });
  });

  it('update never lets status through, so publishing always hits the gate', async () => {
    await service.update(
      PROPERTY_ID,
      { title: 'New name', status: 'active' } as never,
      ADMIN,
      null,
    );

    expect(propertiesSvc.update).toHaveBeenCalledWith(HOST_ID, PROPERTY_ID, {
      title: 'New name',
    });
    const [entry] = firstCall<[AuditEntry]>(audit.write);
    expect(entry.payload).toEqual({ fields: ['title'] });
  });

  it('removeDraft refuses anything that is not a draft', async () => {
    properties.findOne.mockResolvedValue({
      ...publishable,
      status: 'inactive',
    });
    await expect(service.removeDraft(PROPERTY_ID, ADMIN, null)).rejects.toThrow(
      'Only drafts',
    );
    expect(propertiesSvc.softDelete).not.toHaveBeenCalled();
  });

  it('unpublish goes through the moderation queue with the listing id', async () => {
    listings.findOne.mockResolvedValue({
      id: 'listing-1',
      status: 'published',
    });

    await service.unpublish(PROPERTY_ID, 'Host asked', ADMIN, null);

    expect(adminListings.unpublish).toHaveBeenCalledWith(
      'listing-1',
      'Host asked',
      ADMIN.sub,
      null,
    );
  });
});
