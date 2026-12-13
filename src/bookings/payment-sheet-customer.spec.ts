import { BadRequestException, NotFoundException } from '@nestjs/common';
import { BookingsService } from './bookings.service';

function makeService(opts: {
  pi: Record<string, unknown>;
  user: Record<string, unknown> | null;
  customerUsable?: boolean;
}) {
  const stripe = {
    retrievePaymentIntent: jest.fn().mockResolvedValue(opts.pi),
    customerIsUsable: jest.fn().mockResolvedValue(opts.customerUsable ?? true),
    createCustomer: jest.fn().mockResolvedValue('cus_new'),
    setPaymentIntentCustomer: jest.fn().mockResolvedValue({}),
    createMobileCustomerSession: jest.fn().mockResolvedValue('cuss_secret'),
  };
  const userRepo = {
    findOne: jest.fn().mockResolvedValue(opts.user),
    update: jest.fn().mockResolvedValue({}),
  };
  const service = Object.create(BookingsService.prototype) as BookingsService;
  Object.assign(service, { stripeService: stripe, userRepo });
  return { service, stripe, userRepo };
}

const traveler = {
  id: 't1',
  email: 'rider@example.com',
  firstName: 'Ada',
  lastName: 'Rider',
  stripeCustomerId: null,
};

describe('BookingsService.paymentSheetCustomer', () => {
  it('creates a customer on first use and attaches it to the payment', async () => {
    const { service, stripe, userRepo } = makeService({
      pi: {
        id: 'pi_1',
        metadata: { travelerId: 't1' },
        customer: null,
        status: 'requires_payment_method',
      },
      user: traveler,
    });
    await expect(service.paymentSheetCustomer('t1', 'pi_1')).resolves.toEqual({
      customerId: 'cus_new',
      customerSessionClientSecret: 'cuss_secret',
    });
    expect(stripe.createCustomer).toHaveBeenCalledWith({
      email: 'rider@example.com',
      name: 'Ada Rider',
      userId: 't1',
    });
    expect(userRepo.update).toHaveBeenCalledWith('t1', {
      stripeCustomerId: 'cus_new',
    });
    expect(stripe.setPaymentIntentCustomer).toHaveBeenCalledWith(
      'pi_1',
      'cus_new',
    );
  });

  it('reuses the saved customer', async () => {
    const { service, stripe } = makeService({
      pi: {
        id: 'pi_1',
        metadata: { travelerId: 't1' },
        customer: 'cus_old',
        status: 'requires_payment_method',
      },
      user: { ...traveler, stripeCustomerId: 'cus_old' },
    });
    await service.paymentSheetCustomer('t1', 'pi_1');
    expect(stripe.createCustomer).not.toHaveBeenCalled();
    expect(stripe.setPaymentIntentCustomer).not.toHaveBeenCalled();
    expect(stripe.createMobileCustomerSession).toHaveBeenCalledWith('cus_old');
  });

  it("refuses another traveler's payment", async () => {
    const { service } = makeService({
      pi: { id: 'pi_1', metadata: { travelerId: 'someone-else' } },
      user: traveler,
    });
    await expect(service.paymentSheetCustomer('t1', 'pi_1')).rejects.toThrow(
      NotFoundException,
    );
  });

  it('refuses a payment tied to a different customer', async () => {
    const { service } = makeService({
      pi: {
        id: 'pi_1',
        metadata: { travelerId: 't1' },
        customer: 'cus_other',
        status: 'requires_payment_method',
      },
      user: { ...traveler, stripeCustomerId: 'cus_old' },
    });
    await expect(service.paymentSheetCustomer('t1', 'pi_1')).rejects.toThrow(
      BadRequestException,
    );
  });
});
