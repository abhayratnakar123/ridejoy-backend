import { homeStay } from './host-dashboard.service';
import type { BookingResponseDto } from '../bookings/dto/booking-response.dto';

const booking = (over: Partial<BookingResponseDto> = {}) =>
  ({
    id: 'b1',
    status: 'confirmed',
    guestCount: 2,
    horseCount: 3,
    isDayUse: false,
    checkInDate: '2026-11-22',
    checkOutDate: '2026-11-24',
    hostResponseDeadline: null,
    pricing: { nights: 2 },
    property: { title: 'Bedded overnight stalls' },
    traveler: { firstName: 'Sarah', lastName: 'Miller', preferredName: null, profilePhotoUrl: null },
    horses: [{ name: 'Biscuit' }, { name: ' Dusty ' }, { name: null }],
    ...over,
  }) as unknown as BookingResponseDto;

describe('homeStay', () => {
  it('names the rider by first name and last initial, and their horses by name', () => {
    const s = homeStay(booking());
    expect(s.riderName).toBe('Sarah M.');
    expect(s.horseNames).toEqual(['Biscuit', 'Dusty']);
    expect(s.horseCount).toBe(3);
    expect(s.listingTitle).toBe('Bedded overnight stalls');
    expect(s.nights).toBe(2);
  });

  it('prefers the preferred name and copes with no traveler or horses', () => {
    expect(homeStay(booking({ traveler: { firstName: 'Katherine', lastName: '', preferredName: 'Kate' } as never })).riderName).toBe('Kate');
    const bare = homeStay(booking({ traveler: null, horses: [] as never, horseCount: 0 }));
    expect(bare.riderName).toBeNull();
    expect(bare.horseNames).toEqual([]);
    expect(bare.horseCount).toBe(0);
  });
});
