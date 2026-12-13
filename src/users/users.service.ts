import { Injectable } from '@nestjs/common';
import { AccountErasureService } from '../account-deletion-log/account-erasure.service';

@Injectable()
export class UsersService {
  constructor(private readonly erasure: AccountErasureService) {}

  /**
   * Permanently deletes the authenticated user's account. Same routine as an
   * admin deletion: their own data is deleted, records shared with other
   * people (bookings, reviews, conversations) are kept and show "Deleted
   * user", and it is refused while a booking, refund or payout is still open.
   */
  async deleteMyAccount(userId: string): Promise<void> {
    await this.erasure.erase(userId, { deletedBy: 'self' });
  }
}
