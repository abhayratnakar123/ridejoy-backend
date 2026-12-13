import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ListingUnpublishService } from './listing-unpublish.service';

/**
 * Mock-only: no DataSource, so this never touches a database. Dates are built
 * relative to today so the in-progress cutoff (`latestCurrentDate`) stays
 * meaningful whenever the suite runs.
 */
describe('ListingUnpublishService', () => {
  const PROPERTY_ID = 'prop-1';
  const HOST_ID = 'host-1';

  const day = (offset: number) =>
    new Date(Date.now() + offset * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

  const booking = (over: Record<string, unknown>) => ({
    id: 'b',
    status: 'confirmed',
    paymentStatus: 'succeeded',
    totalCents: 10000,
    bookingGroupId: null,
    travelerId: 'guest-1',
    checkInDate: day(10),
    checkOutDate: day(12),
    isDayUse: false,
    guestCount: 2,
    horseCount: 1,
    currency: 'usd',
    ...over,
  });

  const build = (opts: {
    propertyStatus?: string;
    bookings?: any[];
    forbidden?: boolean;
    hostCancel?: jest.Mock;
  }) => {
    const property = {
      id: PROPERTY_ID,
      ownerId: HOST_ID,
      status: opts.propertyStatus ?? 'active',
    };
    const propertyRepo = { findOne: jest.fn().mockResolvedValue(property) };
    const bookingRepo = {
      find: jest.fn().mockResolvedValue(opts.bookings ?? []),
    };
    const userRepo = {
      findBy: jest.fn().mockResolvedValue([
        {
          id: 'guest-1',
          preferredName: '',
          firstName: 'Jane',
          lastName: 'Rider',
          profilePhotoUrl: 'https://img/jane.jpg',
        },
      ]),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue({
          setLock: jest.fn().mockReturnThis(),
          where: jest.fn().mockReturnThis(),
          getOne: jest.fn().mockResolvedValue(property),
        }),
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const dataSource = {
      transaction: jest.fn((fn: (m: any) => unknown) => fn(manager)),
    };
    const propertiesService = {
      checkOwnershipOrCoHost: opts.forbidden
        ? jest.fn().mockRejectedValue(new ForbiddenException())
        : jest.fn().mockResolvedValue(undefined),
    };
    const hostCancel =
      opts.hostCancel ??
      jest.fn((_user: string, id: string) =>
        Promise.resolve({ id, status: 'cancelled', refundAmountCents: 10000 }),
      );
    const service = new ListingUnpublishService(
      propertyRepo as any,
      bookingRepo as any,
      userRepo as any,
      dataSource as any,
      propertiesService as any,
      { hostCancel } as any,
    );
    return { service, manager, hostCancel, dataSource };
  };

  describe('preview', () => {
    it('splits bookings into cancel / in-progress / cart-hold and totals only paid refunds', async () => {
      const { service, hostCancel } = build({
        bookings: [
          booking({
            id: 'current',
            checkInDate: day(-2),
            checkOutDate: day(1),
          }),
          booking({ id: 'future' }),
          booking({ id: 'request', status: 'awaiting_host', totalCents: 5000 }),
          booking({
            id: 'unpaid-hold',
            status: 'pending',
            paymentStatus: 'pending',
            totalCents: 7000,
          }),
          booking({
            id: 'cart-hold',
            status: 'pending',
            paymentStatus: 'pending',
            bookingGroupId: 'g1',
          }),
        ],
      });

      const preview = await service.preview(HOST_ID, PROPERTY_ID);

      expect(preview.toCancel.map((b) => b.bookingId)).toEqual([
        'future',
        'request',
        'unpaid-hold',
      ]);
      expect(preview.inProgress.map((b) => b.bookingId)).toEqual(['current']);
      expect(preview.heldInCheckout.map((b) => b.bookingId)).toEqual([
        'cart-hold',
      ]);
      // future 10000 + request 5000; the unpaid hold refunds nothing.
      expect(preview.refundTotalCents).toBe(15000);
      expect(hostCancel).not.toHaveBeenCalled();
    });

    it('gives each row what the dialog shows: guest, dates, party, refund', async () => {
      const { service } = build({
        bookings: [
          booking({ id: 'paid', isDayUse: true }),
          booking({
            id: 'unpaid',
            status: 'pending',
            paymentStatus: 'pending',
            travelerId: 'gone-user',
          }),
        ],
      });

      const preview = await service.preview(HOST_ID, PROPERTY_ID);

      expect(preview.toCancel[0]).toEqual({
        bookingId: 'paid',
        checkInDate: day(10),
        checkOutDate: day(12),
        isDayUse: true,
        status: 'confirmed',
        paymentStatus: 'succeeded',
        // '' preferred name falls through to first + last.
        guest: {
          id: 'guest-1',
          name: 'Jane Rider',
          photoUrl: 'https://img/jane.jpg',
        },
        guestCount: 2,
        horseCount: 1,
        totalCents: 10000,
        refundCents: 10000,
        currency: 'usd',
      });
      // Unknown traveler → null guest, never a crash; unpaid → no refund.
      expect(preview.toCancel[1]).toMatchObject({
        guest: null,
        refundCents: 0,
      });
    });

    it('keeps a confirmed stay that checks in today', async () => {
      const { service } = build({
        bookings: [booking({ id: 'today', checkInDate: day(0) })],
      });
      const preview = await service.preview(HOST_ID, PROPERTY_ID);
      expect(preview.inProgress.map((b) => b.bookingId)).toEqual(['today']);
      expect(preview.toCancel).toEqual([]);
    });

    it('rejects a non-owner', async () => {
      const { service } = build({ forbidden: true });
      await expect(service.preview('stranger', PROPERTY_ID)).rejects.toThrow(
        ForbiddenException,
      );
    });

    it.each(['draft', 'suspended'])('rejects a %s listing', async (status) => {
      const { service } = build({ propertyStatus: status });
      await expect(service.preview(HOST_ID, PROPERTY_ID)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('unpublish', () => {
    it('takes the listing down and host-cancels only the future bookings', async () => {
      const { service, manager, hostCancel } = build({
        bookings: [
          booking({
            id: 'current',
            checkInDate: day(-1),
            checkOutDate: day(2),
          }),
          booking({ id: 'future' }),
        ],
      });

      const result = await service.unpublish(HOST_ID, PROPERTY_ID, '  ');

      expect(manager.update).toHaveBeenCalledWith(
        expect.anything(),
        PROPERTY_ID,
        { status: 'inactive' },
      );
      expect(manager.update).toHaveBeenCalledWith(
        expect.anything(),
        { propertyId: PROPERTY_ID },
        { status: 'unpublished' },
      );
      expect(hostCancel).toHaveBeenCalledTimes(1);
      // A blank reason falls back to the default the guest sees.
      expect(hostCancel).toHaveBeenCalledWith(
        HOST_ID,
        'future',
        'The host has unpublished this listing',
      );
      expect(result.cancelled).toEqual([
        { bookingId: 'future', status: 'cancelled', refundAmountCents: 10000 },
      ]);
      expect(result.inProgress.map((b) => b.bookingId)).toEqual(['current']);
      expect(result.propertyStatus).toBe('inactive');
    });

    it('keeps going when one cancellation fails and reports it', async () => {
      const hostCancel = jest
        .fn()
        .mockRejectedValueOnce(new BadRequestException('Stripe down'))
        .mockResolvedValueOnce({
          id: 'b2',
          status: 'cancelled',
          refundAmountCents: 10000,
        });
      const { service } = build({
        bookings: [booking({ id: 'b1' }), booking({ id: 'b2' })],
        hostCancel,
      });

      const result = await service.unpublish(HOST_ID, PROPERTY_ID, 'Closing');

      expect(result.failed).toEqual([
        { bookingId: 'b1', message: 'Stripe down' },
      ]);
      expect(result.cancelled.map((c) => c.bookingId)).toEqual(['b2']);
      expect(hostCancel).toHaveBeenCalledWith(HOST_ID, 'b2', 'Closing');
    });

    it('can be retried on an already-inactive listing', async () => {
      const { service, hostCancel } = build({
        propertyStatus: 'inactive',
        bookings: [booking({ id: 'leftover' })],
      });
      const result = await service.unpublish(HOST_ID, PROPERTY_ID);
      expect(hostCancel).toHaveBeenCalledWith(
        HOST_ID,
        'leftover',
        'The host has unpublished this listing',
      );
      expect(result.cancelled).toHaveLength(1);
    });

    it('does not take a forbidden listing down', async () => {
      const { service, dataSource } = build({ forbidden: true });
      await expect(service.unpublish('stranger', PROPERTY_ID)).rejects.toThrow(
        ForbiddenException,
      );
      expect(dataSource.transaction).not.toHaveBeenCalled();
    });
  });

  describe('pauseKeepBookings', () => {
    it('takes the listing down and cancels nothing', async () => {
      const { service, manager, hostCancel } = build({
        bookings: [
          booking({
            id: 'current',
            checkInDate: day(-1),
            checkOutDate: day(2),
          }),
          booking({ id: 'future' }),
        ],
      });

      const result = await service.pauseKeepBookings(HOST_ID, PROPERTY_ID);

      expect(manager.update).toHaveBeenCalledWith(
        expect.anything(),
        PROPERTY_ID,
        { status: 'inactive' },
      );
      expect(hostCancel).not.toHaveBeenCalled();
      expect(result.cancelled).toEqual([]);
      expect(result.inProgress.map((b) => b.bookingId).sort()).toEqual([
        'current',
        'future',
      ]);
    });

    it('does not pause a listing that is not live', async () => {
      const { service, manager } = build({ propertyStatus: 'draft' });
      await expect(
        service.pauseKeepBookings(HOST_ID, PROPERTY_ID),
      ).rejects.toThrow(BadRequestException);
      expect(manager.update).not.toHaveBeenCalled();
    });
  });
});
