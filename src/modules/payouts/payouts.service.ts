import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { Payout, PayoutStatus } from './entities/payout.entity';
import { User, StripeConnectStatus } from '../../users/entities/user.entity';
import { Booking, BookingStatus } from '../../bookings/entities/booking.entity';
import { StripeService } from '../../services/stripe/stripe.service';
import { PlatformSettingsService } from '../../settings/platform-settings.service';
import { PayoutResponseDto } from './dto/payout-response.dto';
import { BalanceResponseDto } from './dto/balance-response.dto';
import { ConnectStatusResponseDto } from './dto/connect-status-response.dto';

@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    @InjectRepository(Payout) private readonly payoutRepo: Repository<Payout>,
    @InjectRepository(User) private readonly userRepo: Repository<User>,
    @InjectRepository(Booking) private readonly bookingRepo: Repository<Booking>,
    private readonly stripeService: StripeService,
    private readonly platformSettingsService: PlatformSettingsService,
    private readonly configService: ConfigService,
    private readonly dataSource: DataSource,
  ) {}

  // ─── CONNECT STATUS ──────────────────────────────────────────────────────────

  async getConnectStatus(hostId: string): Promise<ConnectStatusResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('User not found');

    return {
      status: user.stripeConnectStatus,
      payoutsEnabled: user.stripeConnectStatus === StripeConnectStatus.enabled,
      accountLinked: !!user.stripeConnectAccountId,
      completedAt: user.stripeConnectCompletedAt?.toISOString() ?? null,
    };
  }

  // ─── ONBOARDING ──────────────────────────────────────────────────────────────

  async createOnboardingLink(hostId: string): Promise<{ url: string }> {
    const user = await this.userRepo.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('User not found');
    if (!user.email) throw new BadRequestException('Account email is required to set up payouts');

    let accountId = user.stripeConnectAccountId;

    // Create a new Express account if one doesn't exist yet
    if (!accountId) {
      const account = await this.stripeService.createConnectAccount(user.email);
      accountId = account.id;
      await this.userRepo.update(hostId, {
        stripeConnectAccountId: accountId,
        stripeConnectStatus: StripeConnectStatus.pending,
      });
    }

    const { url } = await this.stripeService.createAccountLink(
      accountId,
      this.resolveUrl('STRIPE_CONNECT_RETURN_URL', '/host/payouts/connect/complete'),
      this.resolveUrl('STRIPE_CONNECT_REFRESH_URL', '/host/payouts/connect/refresh'),
    );
    return { url };
  }

  async refreshOnboardingLink(hostId: string): Promise<{ url: string }> {
    const user = await this.userRepo.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('User not found');
    if (!user.stripeConnectAccountId) {
      throw new BadRequestException('No Connect account found. Call /onboard first.');
    }

    const { url } = await this.stripeService.createAccountLink(
      user.stripeConnectAccountId,
      this.resolveUrl('STRIPE_CONNECT_RETURN_URL', '/host/payouts/connect/complete'),
      this.resolveUrl('STRIPE_CONNECT_REFRESH_URL', '/host/payouts/connect/refresh'),
    );
    return { url };
  }

  // ─── BALANCE ─────────────────────────────────────────────────────────────────

  async getBalance(hostId: string): Promise<BalanceResponseDto> {
    // Total earned = sum of base_amount_cents from all completed bookings
    const earnedRow = await this.bookingRepo
      .createQueryBuilder('b')
      .select('COALESCE(SUM(b.base_amount_cents), 0)', 'cents')
      .where('b.hostId = :hostId', { hostId })
      .andWhere('b.status = :status', { status: BookingStatus.completed })
      .getRawOne<{ cents: string }>();

    /*
     * Plus the host's share of cancellations they were owed for — a traveler
     * backing out of a booking the host had committed to. Until this existed a
     * cancelled booking earned the host nothing no matter how late it came,
     * even though their dates had been held and turned away.
     *
     * Credited only once the stay would have ENDED, mirroring the completion
     * cron: a host should not be paid for a stay before the dates it occupied
     * have passed, and the gap leaves room to reverse a disputed cancellation
     * before the money can be withdrawn.
     */
    const retainedRow = await this.bookingRepo
      .createQueryBuilder('b')
      .select('COALESCE(SUM(b.host_retained_cents), 0)', 'cents')
      .where('b.hostId = :hostId', { hostId })
      .andWhere('b.status = :status', { status: BookingStatus.cancelled })
      .andWhere('b.host_retained_cents > 0')
      .andWhere('b.check_out_date < CURRENT_DATE')
      .getRawOne<{ cents: string }>();

    // Total paid out = sum of amount_cents from pending + paid payouts
    const paidRow = await this.payoutRepo
      .createQueryBuilder('p')
      .select('COALESCE(SUM(p.amount_cents), 0)', 'cents')
      .where('p.hostId = :hostId', { hostId })
      .andWhere('p.status IN (:...statuses)', {
        statuses: [PayoutStatus.pending, PayoutStatus.paid],
      })
      .getRawOne<{ cents: string }>();

    const grossEarnedCents =
      parseInt(earnedRow?.cents ?? '0', 10) +
      parseInt(retainedRow?.cents ?? '0', 10);
    const totalPaidOutCents = parseInt(paidRow?.cents ?? '0', 10);

    // The platform keeps a host service fee out of the host's base earnings.
    // Net earnings = gross base − host fee. `0%` leaves the host the full base.
    const { hostServiceFeePercent } = await this.platformSettingsService.getFees();
    const hostFeeCents = Math.round(grossEarnedCents * (hostServiceFeePercent / 100));
    const totalEarnedCents = grossEarnedCents - hostFeeCents;

    const availableCents = Math.max(0, totalEarnedCents - totalPaidOutCents);

    return {
      availableBalanceCents: availableCents,
      availableBalance: (availableCents / 100).toFixed(2),
      totalEarnedCents,
      totalEarned: (totalEarnedCents / 100).toFixed(2),
      totalPaidOutCents,
      totalPaidOut: (totalPaidOutCents / 100).toFixed(2),
      currency: 'usd',
    };
  }

  // ─── REQUEST PAYOUT ──────────────────────────────────────────────────────────

  async requestPayout(hostId: string, amountCents: number): Promise<PayoutResponseDto> {
    const user = await this.userRepo.findOne({ where: { id: hostId } });
    if (!user) throw new NotFoundException('User not found');

    // Guard: Connect must be fully enabled
    if (user.stripeConnectStatus !== StripeConnectStatus.enabled) {
      throw new BadRequestException(
        'Stripe Connect account is not active. Complete onboarding at /host/payouts/onboard first.',
      );
    }
    if (!user.stripeConnectAccountId) {
      throw new BadRequestException('No Stripe Connect account found');
    }

    /*
     * Serialize this host's payout requests before reading their balance.
     *
     * The balance check and the Transfer are two separate steps, so without a
     * lock two concurrent requests can both read the same balance and both
     * pass — paying out twice. That gap always existed, but retained
     * cancellation money now lands via crons running every 15 minutes and
     * hourly, so the balance moves under an in-flight request far more often
     * than it used to.
     *
     * A transaction-scoped advisory lock keyed on the host, rather than a row
     * lock: there is no single row that represents "this host's money", and
     * the rows that do exist (bookings, payouts) are read across two queries.
     */
    const connectAccountId = user.stripeConnectAccountId;
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `payout:${hostId}`,
      ]);
      return this.executePayout(manager, connectAccountId, hostId, amountCents);
    });
  }

  /** Runs under the per-host advisory lock taken by `requestPayout`. */
  private async executePayout(
    manager: EntityManager,
    connectAccountId: string,
    hostId: string,
    amountCents: number,
  ): Promise<PayoutResponseDto> {
    const payoutRepo = manager.getRepository(Payout);

    // Guard: check available balance
    const balance = await this.getBalance(hostId);
    if (amountCents > balance.availableBalanceCents) {
      throw new BadRequestException(
        `Requested $${(amountCents / 100).toFixed(2)} exceeds available balance of $${balance.availableBalance}`,
      );
    }

    // Guard: no duplicate pending payout
    const existing = await payoutRepo.findOne({
      where: { hostId, status: PayoutStatus.pending },
    });
    if (existing) {
      throw new ConflictException('A payout is already in progress. Wait for it to complete.');
    }

    // Create Stripe Transfer — money moves from platform account to host Connect account
    let stripeTransferId: string;
    try {
      const transfer = await this.stripeService.createTransfer(
        amountCents,
        'usd',
        connectAccountId,
        { hostId, requestedAt: new Date().toISOString() },
      );
      stripeTransferId = transfer.id;
    } catch (err: any) {
      this.logger.error(`Stripe Transfer failed for host ${hostId}:`, err);
      // Record the failure so the host can see what happened
      const failed = await payoutRepo.save(
        payoutRepo.create({
          hostId,
          amountCents,
          currency: 'usd',
          status: PayoutStatus.failed,
          failureReason: err?.message ?? 'Stripe transfer failed',
          processedAt: new Date(),
        }),
      );
      return this.toResponseDto(failed);
    }

    const payout = await payoutRepo.save(
      payoutRepo.create({
        hostId,
        amountCents,
        currency: 'usd',
        status: PayoutStatus.paid,
        stripeTransferId,
        processedAt: new Date(),
      }),
    );

    this.logger.log(
      `Payout ${payout.id}: $${(amountCents / 100).toFixed(2)} → host ${hostId} (${stripeTransferId})`,
    );
    return this.toResponseDto(payout);
  }

  // ─── HISTORY ─────────────────────────────────────────────────────────────────

  async getPayoutHistory(
    hostId: string,
    page = 1,
    limit = 20,
  ): Promise<{ data: PayoutResponseDto[]; total: number; page: number; limit: number }> {
    const skip = (page - 1) * limit;
    const [payouts, total] = await this.payoutRepo.findAndCount({
      where: { hostId },
      order: { requestedAt: 'DESC' },
      skip,
      take: limit,
    });
    return { data: payouts.map((p) => this.toResponseDto(p)), total, page, limit };
  }

  // ─── CONNECT WEBHOOK ─────────────────────────────────────────────────────────

  async handleConnectWebhook(
    payload: Buffer,
    signature: string,
  ): Promise<{ received: boolean }> {
    const secret = this.configService.get<string>('STRIPE_CONNECT_WEBHOOK_SECRET') ?? '';

    let event: any;
    if (secret) {
      try {
        event = this.stripeService.constructWebhookEvent(payload, signature, secret);
      } catch (err: any) {
        this.logger.error(`Connect webhook signature failed: ${err.message}`);
        throw new BadRequestException(`Webhook Error: ${err.message}`);
      }
    } else {
      // Dev mode — no secret configured, skip verification
      event = JSON.parse(payload.toString());
    }

    this.logger.log(`Stripe Connect webhook: ${event.type}`);

    if (event.type === 'account.updated') {
      await this.processAccountUpdated(event.data.object);
    }

    return { received: true };
  }

  private async processAccountUpdated(account: any): Promise<void> {
    const user = await this.userRepo.findOne({
      where: { stripeConnectAccountId: account.id },
    });

    if (!user) {
      this.logger.warn(`account.updated: no user found for Connect account ${account.id}`);
      return;
    }

    let newStatus: StripeConnectStatus;
    if (account.payouts_enabled && account.charges_enabled) {
      newStatus = StripeConnectStatus.enabled;
    } else if (account.requirements?.disabled_reason) {
      newStatus = StripeConnectStatus.disabled;
    } else {
      newStatus = StripeConnectStatus.pending;
    }

    await this.userRepo.update(user.id, {
      stripeConnectStatus: newStatus,
      // Only set completedAt the first time it becomes enabled
      ...(newStatus === StripeConnectStatus.enabled && !user.stripeConnectCompletedAt
        ? { stripeConnectCompletedAt: new Date() }
        : {}),
    });

    this.logger.log(`Connect account ${account.id} → status: ${newStatus} (user ${user.id})`);
  }

  // ─── HELPERS ─────────────────────────────────────────────────────────────────

  private resolveUrl(envKey: string, fallbackPath: string): string {
    const explicit = this.configService.get<string>(envKey);
    if (explicit) return explicit;
    const base = this.configService.get<string>('FRONTEND_URL') ?? 'http://localhost:3000';
    return `${base}${fallbackPath}`;
  }

  private toResponseDto(payout: Payout): PayoutResponseDto {
    return {
      id: payout.id,
      hostId: payout.hostId,
      amountCents: payout.amountCents,
      amount: (payout.amountCents / 100).toFixed(2),
      currency: payout.currency,
      status: payout.status,
      stripeTransferId: payout.stripeTransferId,
      failureReason: payout.failureReason,
      requestedAt: payout.requestedAt.toISOString(),
      processedAt: payout.processedAt?.toISOString() ?? null,
    };
  }
}
