import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CheckrService, CheckrReportSnapshot } from './checkr.service';
import { CheckrReport } from './entities/checkr-report.entity';
import { User } from '../../users/entities/user.entity';
import axios, { AxiosInstance } from 'axios';
import { createHmac, timingSafeEqual } from 'crypto';

@Injectable()
export class CheckrHttpService extends CheckrService {
  private readonly logger = new Logger(CheckrHttpService.name);
  private readonly client: AxiosInstance;
  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly packageSlug: string;

  constructor(
    private configService: ConfigService,
    @InjectRepository(CheckrReport)
    private readonly checkrRepo: Repository<CheckrReport>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {
    super();
    this.apiKey = this.configService.get<string>('CHECKR_API_KEY') || '';
    this.webhookSecret =
      this.configService.get<string>('CHECKR_WEBHOOK_SECRET') || '';
    this.packageSlug =
      this.configService.get<string>('CHECKR_PACKAGE_SLUG') || 'tasker_pro';

    this.client = axios.create({
      baseURL: 'https://api.checkr.com/v1',
      auth: {
        username: this.apiKey,
        password: '',
      },
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  async initiateReport(
    userId: string,
  ): Promise<{ checkrCandidateId: string; checkrReportId: string }> {
    this.logger.log(`Initiating Checkr report for user ${userId}`);

    const user = await this.userRepo.findOneOrFail({ where: { id: userId } });

    const dob = user.dateOfBirth
      ? user.dateOfBirth.toISOString().split('T')[0]
      : '';

    const candidateResponse = await this.client.post('/candidates', {
      first_name: user.firstName ?? '',
      last_name: user.lastName ?? '',
      email: user.email ?? '',
      dob,
      zipcode: user.addressZipcode ?? '',
    });

    const checkrCandidateId = candidateResponse.data.id;

    const invitationResponse = await this.client.post('/invitations', {
      candidate_id: checkrCandidateId,
      package: this.packageSlug,
    });

    const checkrReportId = invitationResponse.data.report_id;

    this.logger.log(
      `Checkr report initiated: candidateId=${checkrCandidateId}, reportId=${checkrReportId}`,
    );

    return { checkrCandidateId, checkrReportId };
  }

  async getReport(checkrReportId: string): Promise<CheckrReportSnapshot> {
    this.logger.log(`Fetching Checkr report ${checkrReportId}`);

    const response = await this.client.get(`/reports/${checkrReportId}`);

    return {
      checkrCandidateId: response.data.candidate_id,
      checkrReportId: response.data.id,
      status: response.data.status,
      result: response.data.result,
    };
  }

  async verifyWebhookSignature(
    rawBody: Buffer,
    signature: string,
  ): Promise<boolean> {
    // An empty secret makes the HMAC key public knowledge — never accept then.
    if (!this.webhookSecret) {
      this.logger.error(
        'CHECKR_WEBHOOK_SECRET is not set; rejecting Checkr webhook',
      );
      return false;
    }

    // Checkr signs the exact bytes it sent, so this must be the raw body.
    const expected = createHmac('sha256', this.webhookSecret)
      .update(rawBody)
      .digest();
    const provided = Buffer.from(signature ?? '', 'hex');

    const isValid =
      provided.length === expected.length && timingSafeEqual(provided, expected);

    if (!isValid) {
      this.logger.warn('Invalid Checkr webhook signature');
    }

    return isValid;
  }
}
