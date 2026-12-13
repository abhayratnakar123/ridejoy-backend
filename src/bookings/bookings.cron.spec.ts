import { BookingsCronService } from './bookings.cron';
import { REDIRECT_GRACE_MS } from './bookings.service';

/**
 * Covers the abandoned-booking sweep's handling of `requires_action`, which is
 * where a traveler sits for the whole time they are off-site completing an
 * Affirm/Klarna application. Before pay-later, that state was voided as soon as
 * the 10-minute hold lapsed — which would cancel every BNPL checkout
 * mid-application. Mock-only: no DataSource, so this never touches a database.
 */
describe('BookingsCronService.releaseAbandonedBookings — off-site payment grace', () => {
  const PI = 'pi_test_123';

  const makeBooking = (holdAgeMs: number) => ({
    id: 'b1',
    stripePaymentIntentId: PI,
    holdExpiresAt: new Date(Date.now() - holdAgeMs),
    createdAt: new Date(Date.now() - holdAgeMs),
  });

  const build = (booking: any, piStatus: string) => {
    const bookingRepo = {
      createQueryBuilder: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([booking]),
      }),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const stripeService = {
      retrievePaymentIntent: jest.fn().mockResolvedValue({ status: piStatus }),
      cancelPaymentIntent: jest.fn().mockResolvedValue(undefined),
    };
    const bookingsService = { confirmBooking: jest.fn() };
    const service = new BookingsCronService(
      bookingRepo as any,
      stripeService as any,
      bookingsService as any,
      {} as any,
    );
    return { service, bookingRepo, stripeService, bookingsService };
  };

  it('leaves a requires_action PaymentIntent alone while inside the grace window', async () => {
    // Hold lapsed 20 minutes ago — past the 10-minute hold, well inside grace.
    const { service, stripeService, bookingRepo } = build(
      makeBooking(20 * 60 * 1000),
      'requires_action',
    );

    await service.releaseAbandonedBookings();

    expect(stripeService.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(bookingRepo.update).not.toHaveBeenCalled();
  });

  it('voids a requires_action PaymentIntent once it is stale past the grace window', async () => {
    const { service, stripeService, bookingRepo } = build(
      makeBooking(REDIRECT_GRACE_MS + 60 * 1000),
      'requires_action',
    );

    await service.releaseAbandonedBookings();

    expect(stripeService.cancelPaymentIntent).toHaveBeenCalledWith(PI);
    expect(bookingRepo.update).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ status: 'cancelled', paymentStatus: 'failed' }),
    );
  });

  it('still voids immediately when the traveler never started a payment flow', async () => {
    const { service, stripeService } = build(
      makeBooking(20 * 60 * 1000),
      'requires_payment_method',
    );

    await service.releaseAbandonedBookings();

    expect(stripeService.cancelPaymentIntent).toHaveBeenCalledWith(PI);
  });

  it('never cancels an async BNPL charge that is still processing', async () => {
    const { service, stripeService, bookingRepo } = build(
      makeBooking(20 * 60 * 1000),
      'processing',
    );

    await service.releaseAbandonedBookings();

    expect(stripeService.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(bookingRepo.update).not.toHaveBeenCalled();
  });

  it('confirms instead of cancelling when the payment actually landed', async () => {
    const { service, stripeService, bookingsService } = build(
      makeBooking(20 * 60 * 1000),
      'succeeded',
    );

    await service.releaseAbandonedBookings();

    expect(stripeService.cancelPaymentIntent).not.toHaveBeenCalled();
    expect(bookingsService.confirmBooking).toHaveBeenCalledWith('b1');
  });
});
