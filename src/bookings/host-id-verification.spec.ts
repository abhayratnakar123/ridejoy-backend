import { ForbiddenException } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { BookingStatus, BookingType } from './entities/booking.entity';

/** Unverified hosts go live and get requests, but can't approve until their ID is verified. */
function serviceWith(idVerified: boolean) {
  const svc = Object.create(BookingsService.prototype) as BookingsService;
  const booking = {
    id: 'b1',
    hostId: 'host-1',
    status: BookingStatus.awaiting_host,
    bookingType: BookingType.request,
  };
  const bookingRepo = {
    findOne: jest.fn().mockResolvedValue(booking),
    update: jest.fn().mockResolvedValue({}),
  };
  const userRepo = {
    findOne: jest.fn().mockResolvedValue({ id: 'host-1', idVerified }),
  };
  Object.assign(svc, {
    bookingRepo,
    userRepo,
    assertCanManageHostBooking: jest.fn().mockResolvedValue(undefined),
    blockDatesForBooking: jest.fn().mockResolvedValue(undefined),
    sendBookingConfirmationNotifications: jest
      .fn()
      .mockResolvedValue(undefined),
  });
  return { svc, bookingRepo, userRepo };
}

describe('host ID verification', () => {
  it('refuses to approve a request until the host ID is verified', async () => {
    const { svc, bookingRepo } = serviceWith(false);
    await expect(svc.hostApprove('host-1', 'b1')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(svc.hostApprove('host-1', 'b1')).rejects.toThrow(
      /Verify your ID/,
    );
    expect(bookingRepo.update).not.toHaveBeenCalled();
  });

  it('approves once the ID is verified', async () => {
    const { svc, bookingRepo } = serviceWith(true);
    await svc.hostApprove('host-1', 'b1').catch(() => undefined);
    expect(bookingRepo.update).toHaveBeenCalledWith(
      'b1',
      expect.objectContaining({ status: BookingStatus.confirmed }),
    );
  });

  it('treats a missing owner as unverified', async () => {
    const { svc } = serviceWith(true);
    await expect(svc.isHostIdVerified(null)).resolves.toBe(false);
    await expect(svc.isHostIdVerified('host-1')).resolves.toBe(true);
  });
});
