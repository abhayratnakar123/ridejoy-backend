import { Injectable, Logger } from '@nestjs/common';
import { EmailService } from '../services/email/email.service';
import { CreateInsuranceRequestDto } from './dto/create-insurance-request.dto';

@Injectable()
export class InsuranceService {
  private readonly logger = new Logger(InsuranceService.name);

  constructor(private readonly emailService: EmailService) {}

  /**
   * Emails admin that a host requested insurance while creating a listing.
   * The email carries the host's name, email and phone number so admin can
   * follow up.
   */
  async requestInsurance(
    dto: CreateInsuranceRequestDto,
  ): Promise<{ sent: true }> {
    await this.emailService.sendInsuranceRequestNotification({
      name: dto.name,
      email: dto.email,
      phoneNumber: dto.phoneNumber,
      listingId: dto.listingId,
    });
    this.logger.log(`Insurance request submitted by ${dto.email}`);
    return { sent: true };
  }
}
