import {
  Injectable,
  Logger,
  InternalServerErrorException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Stripe from 'stripe';

@Injectable()
export class StripeService {
  private _stripe: InstanceType<typeof Stripe> | null = null;
  private readonly logger = new Logger(StripeService.name);

  constructor(private readonly configService: ConfigService) {
    const secretKey = this.configService.get<string>('STRIPE_SECRET_KEY');
    if (secretKey) {
      this._stripe = new Stripe(secretKey);
      this.logger.log('Stripe client initialised');
    } else {
      this.logger.warn(
        'STRIPE_SECRET_KEY is not set — Stripe features will throw at call time. ' +
          'Add STRIPE_SECRET_KEY to your .env to enable payments.',
      );
    }
  }

  /** Returns the Stripe client, throwing a clear error if no key is configured. */
  private get stripe(): InstanceType<typeof Stripe> {
    if (!this._stripe) {
      throw new InternalServerErrorException(
        'Stripe is not configured. Set STRIPE_SECRET_KEY in your environment.',
      );
    }
    return this._stripe;
  }

  /**
   * Creates a PaymentIntent using Stripe's dynamic payment methods: whatever is
   * enabled in the Dashboard (card, Affirm, Klarna, Cash App Afterpay) is
   * offered automatically, with no `payment_method_types` list to maintain here.
   *
   * Every BNPL method is redirect-based, so `allow_redirects: 'never'` is the
   * single lever that keeps pay-later off a booking type that cannot support it.
   * Pass `allowRedirects: false` for `request` bookings — see the call site in
   * `BookingsService.initiateBooking` for why.
   *
   * `shipping` is what makes Affirm actually render. Listing `affirm` in the
   * PaymentIntent's `payment_method_types` only means it passed Stripe's basic
   * eligibility; the Payment Element re-checks at render time and hides Affirm
   * when no shipping address is present. We sell stays, not shipped goods, so
   * the traveler's own address is passed as shipping — the pattern Stripe
   * documents for non-physical products. Build it with `buildStripeShipping`,
   * never by hand: a partially filled address is worse than none.
   */
  async createPaymentIntent(
    amountCents: number,
    currency: string,
    metadata: Record<string, string>,
    opts: {
      allowRedirects?: boolean;
      shipping?: StripeShipping;
      /** Attach the traveler's Customer up front. */
      customerId?: string;
      /**
       * Save the card for later automatic charges (payment plans). Card-like
       * methods only can be saved this way, so pair it with
       * `allowRedirects: false`.
       */
      saveCardForLater?: boolean;
    } = {},
  ): Promise<{ id: string; clientSecret: string }> {
    const intent = await this.stripe.paymentIntents.create({
      amount: amountCents,
      currency,
      metadata,
      ...(opts.customerId ? { customer: opts.customerId } : {}),
      ...(opts.saveCardForLater
        ? { setup_future_usage: 'off_session' as const }
        : {}),
      automatic_payment_methods:
        opts.allowRedirects === false
          ? { enabled: true, allow_redirects: 'never' }
          : { enabled: true },
      // Omit the key entirely when unknown. Sending `shipping: undefined` is
      // harmless, but sending a half-filled address is not — Stripe rejects the
      // create call, which would break card payments too, not just Affirm.
      ...(opts.shipping ? { shipping: opts.shipping } : {}),
    });
    this.logger.log(
      `Created PaymentIntent: ${intent.id}${opts.shipping ? ' (with shipping)' : ''}`,
    );
    return { id: intent.id, clientSecret: intent.client_secret! };
  }

  // ─── SAVED CARDS (traveler side) ────────────────────────────────────────────
  //
  // Card numbers live only at Stripe. RideJoy keeps the Stripe Customer id on
  // the user and hands the app a short-lived CustomerSession so the Payment
  // Sheet can show, save and remove that traveler's cards.

  async createCustomer(params: {
    email?: string | null;
    name?: string | null;
    userId: string;
  }): Promise<string> {
    const customer = await this.stripe.customers.create({
      ...(params.email ? { email: params.email } : {}),
      ...(params.name ? { name: params.name } : {}),
      metadata: { userId: params.userId },
    });
    this.logger.log(
      `Created Customer ${customer.id} for user ${params.userId}`,
    );
    return customer.id;
  }

  /** True when the Customer exists and hasn't been deleted in Stripe. */
  async customerIsUsable(customerId: string): Promise<boolean> {
    try {
      const customer = await this.stripe.customers.retrieve(customerId);
      return !(customer as { deleted?: boolean }).deleted;
    } catch {
      return false;
    }
  }

  /** Attaches a Customer to a PaymentIntent the traveler hasn't paid yet. */
  async setPaymentIntentCustomer(paymentIntentId: string, customerId: string) {
    return this.stripe.paymentIntents.update(paymentIntentId, {
      customer: customerId,
    });
  }

  /**
   * Short-lived key that lets the mobile Payment Sheet list this customer's
   * saved cards, offer "save for next time", and remove a saved card.
   */
  async createMobileCustomerSession(customerId: string): Promise<string> {
    const session = await this.stripe.customerSessions.create({
      customer: customerId,
      components: {
        mobile_payment_element: {
          enabled: true,
          features: {
            payment_method_save: 'enabled',
            payment_method_redisplay: 'enabled',
            payment_method_remove: 'enabled',
          },
        },
      },
    } as any);
    return session.client_secret;
  }

  /**
   * Charges a saved card with the traveler away (a payment-plan installment).
   * Never throws for a decline: Stripe reports those as errors, and the caller
   * needs the decline reason to tell the traveler, not an exception.
   *
   * `idempotencyKey` makes a retried call (a crash between Stripe and our
   * database write) return the same PaymentIntent instead of charging twice.
   */
  async chargeSavedCard(params: {
    amountCents: number;
    currency: string;
    customerId: string;
    paymentMethodId: string;
    metadata: Record<string, string>;
    idempotencyKey: string;
    description?: string;
  }): Promise<
    | { ok: true; paymentIntentId: string; status: string }
    | { ok: false; paymentIntentId: string | null; message: string; code: string | null }
  > {
    try {
      const intent = await this.stripe.paymentIntents.create(
        {
          amount: params.amountCents,
          currency: params.currency,
          customer: params.customerId,
          payment_method: params.paymentMethodId,
          off_session: true,
          confirm: true,
          metadata: params.metadata,
          ...(params.description ? { description: params.description } : {}),
        },
        { idempotencyKey: params.idempotencyKey },
      );
      if (intent.status === 'succeeded' || intent.status === 'processing') {
        return { ok: true, paymentIntentId: intent.id, status: intent.status };
      }
      return {
        ok: false,
        paymentIntentId: intent.id,
        message: `Payment ${intent.status}`,
        code: intent.status,
      };
    } catch (err: any) {
      const pi = err?.raw?.payment_intent ?? err?.payment_intent ?? null;
      this.logger.warn(
        `Saved-card charge failed (${err?.code ?? err?.type ?? 'error'}): ${err?.message}`,
      );
      return {
        ok: false,
        paymentIntentId: pi?.id ?? null,
        message: String(err?.message ?? 'Payment failed').slice(0, 290),
        code: err?.decline_code ?? err?.code ?? null,
      };
    }
  }

  /** The saved payment method a PaymentIntent settled with, if any. */
  async paymentMethodOf(paymentIntentId: string): Promise<string | null> {
    const pi = await this.stripe.paymentIntents.retrieve(paymentIntentId);
    const pm = pi.payment_method;
    return typeof pm === 'string' ? pm : (pm?.id ?? null);
  }

  async retrievePaymentIntent(paymentIntentId: string) {
    return this.stripe.paymentIntents.retrieve(paymentIntentId);
  }

  /**
   * Resolves the payment method type that actually settled a PaymentIntent
   * (`card`, `affirm`, `klarna`, `cashapp`, …). The webhook payload only carries
   * `payment_method_types` — the list of methods that were *offered* — so the
   * settling method has to come off the charge. Returns null rather than
   * throwing: knowing the method is useful for ops, never worth failing a
   * webhook over.
   */
  async resolvePaymentMethodType(
    paymentIntentId: string,
  ): Promise<string | null> {
    try {
      const pi = await this.stripe.paymentIntents.retrieve(paymentIntentId, {
        expand: ['latest_charge'],
      });
      const charge = (pi as any).latest_charge;
      return (
        charge?.payment_method_details?.type ??
        (pi.payment_method_types?.length === 1
          ? pi.payment_method_types[0]
          : null)
      );
    } catch (err: any) {
      this.logger.warn(
        `Could not resolve payment method for ${paymentIntentId}: ${err.message}`,
      );
      return null;
    }
  }

  async cancelPaymentIntent(paymentIntentId: string) {
    this.logger.log(`Cancelling PaymentIntent: ${paymentIntentId}`);
    return this.stripe.paymentIntents.cancel(paymentIntentId);
  }

  /**
   * @param amountCents Omit for a full refund of the whole PaymentIntent. A
   *   cart checkout shares one PaymentIntent across several bookings, so a
   *   refund for one of them MUST pass its amount.
   * @param metadata Stamped on the Refund so a later `refund.failed` webhook
   *   can be matched to the exact booking (or cart), not just the PaymentIntent.
   */
  async refundPaymentIntent(
    paymentIntentId: string,
    amountCents?: number,
    metadata?: Record<string, string>,
  ) {
    this.logger.log(
      `Refunding PaymentIntent: ${paymentIntentId}${amountCents ? ` (${amountCents} cents)` : ''}`,
    );
    return this.stripe.refunds.create({
      payment_intent: paymentIntentId,
      ...(amountCents ? { amount: amountCents } : {}),
      ...(metadata ? { metadata } : {}),
    });
  }

  constructWebhookEvent(payload: Buffer, signature: string, secret: string) {
    return this.stripe.webhooks.constructEvent(payload, signature, secret);
  }

  // ─── STRIPE CONNECT ─────────────────────────────────────────────────────────

  async createConnectAccount(
    email: string,
    country = 'US',
  ): Promise<{ id: string }> {
    const account = await this.stripe.accounts.create({
      type: 'express',
      email,
      country,
      capabilities: {
        card_payments: { requested: true },
        transfers: { requested: true },
      },
    });
    this.logger.log(`Created Connect Express account: ${account.id}`);
    return { id: account.id };
  }

  async createAccountLink(
    accountId: string,
    returnUrl: string,
    refreshUrl: string,
  ): Promise<{ url: string }> {
    const link = await this.stripe.accountLinks.create({
      account: accountId,
      return_url: returnUrl,
      refresh_url: refreshUrl,
      type: 'account_onboarding',
    });
    return { url: link.url };
  }

  async retrieveAccount(accountId: string) {
    return this.stripe.accounts.retrieve(accountId);
  }

  async createTransfer(
    amountCents: number,
    currency: string,
    destination: string,
    metadata: Record<string, string>,
  ): Promise<{ id: string }> {
    const transfer = await this.stripe.transfers.create({
      amount: amountCents,
      currency,
      destination,
      metadata,
    });
    this.logger.log(`Created Transfer ${transfer.id} → ${destination}`);
    return { id: transfer.id };
  }
}

/**
 * Stripe's `shipping` shape, declared structurally rather than pulled from the
 * SDK's namespace: this file imports the Stripe *constructor* as a default
 * export, so `Stripe.PaymentIntentCreateParams` does not resolve as a type here.
 * The object is passed straight through to `paymentIntents.create`, which
 * accepts it structurally.
 */
export interface StripeShipping {
  name: string;
  address: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postal_code: string;
    country: string;
  };
}

/** The address fields we need before Stripe will accept a `shipping` object. */
export interface ShippingAddressInput {
  name?: string | null;
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  /** Affirm is US-only and we bill in USD, so US is the only sensible default. */
  country?: string | null;
}

/**
 * Maps a stored address onto Stripe's `shipping` shape, or returns undefined
 * when the address is not complete enough to send.
 *
 * All-or-nothing on purpose. Stripe rejects a `shipping` object with missing
 * required members, and that failure happens at PaymentIntent creation — so a
 * half-filled profile would take down card payments as collateral damage while
 * trying to enable Affirm. Roughly a third of travelers have no address stored
 * at all, so the undefined branch is the common case, not an edge case: those
 * bookings simply won't offer Affirm until the address is collected at checkout.
 *
 * Deliberately knows nothing about the User entity — it maps a plain shape so it
 * can be unit-tested without a database or a Stripe key.
 */
export function buildStripeShipping(
  input: ShippingAddressInput | null | undefined,
): StripeShipping | undefined {
  if (!input) return undefined;

  const clean = (value: string | null | undefined): string | null => {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  };

  const name = clean(input.name);
  const line1 = clean(input.line1);
  const city = clean(input.city);
  const state = clean(input.state);
  const postalCode = clean(input.postalCode);
  const country = clean(input.country) ?? 'US';

  // Stripe requires name + line1; Affirm additionally wants the locality fields
  // populated, so treat the whole set as required rather than sending a stub
  // that satisfies Stripe but still leaves Affirm hidden.
  if (!name || !line1 || !city || !state || !postalCode) return undefined;

  const line2 = clean(input.line2);

  return {
    name,
    address: {
      line1,
      ...(line2 ? { line2 } : {}),
      city,
      state,
      postal_code: postalCode,
      country,
    },
  };
}
