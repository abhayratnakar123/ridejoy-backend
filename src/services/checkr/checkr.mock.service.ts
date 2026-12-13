import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CheckrService, CheckrReportSnapshot } from './checkr.service';
import axios from 'axios';

@Injectable()
export class CheckrMockService extends CheckrService {
  private readonly logger = new Logger(CheckrMockService.name);
  private readonly webhookUrl: string;

  constructor(private configService: ConfigService) {
    super();
    this.webhookUrl = `${this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000'}/api/v1/webhooks/checkr`;
  }

  async initiateReport(
    userId: string,
  ): Promise<{ checkrCandidateId: string; checkrReportId: string }> {
    const checkrCandidateId = `mock_candidate_${crypto.randomUUID()}`;
    const checkrReportId = `mock_report_${crypto.randomUUID()}`;

    this.logger.log(
      `[MOCK] Checkr report initiated for user ${userId}: candidateId=${checkrCandidateId}, reportId=${checkrReportId}`,
    );
    this.logger.log(
      `[MOCK] To simulate completion, POST to ${this.webhookUrl} with:`,
    );
    this.logger.log(
      JSON.stringify({
        id: checkrReportId,
        object: 'report',
        status: 'clear',
        result: 'clear',
        created_at: new Date().toISOString(),
      }),
    );

    // Auto-complete after 5 seconds
    setTimeout(async () => {
      try {
        this.logger.log(
          `[MOCK] Auto-completing Checkr report ${checkrReportId} for user ${userId}`,
        );
        await axios.post(this.webhookUrl, {
          id: checkrReportId,
          object: 'report',
          status: 'clear',
          result: 'clear',
          created_at: new Date().toISOString(),
        });
        this.logger.log(
          `[MOCK] Successfully auto-completed Checkr report ${checkrReportId}`,
        );
      } catch (error) {
        this.logger.error(
          `[MOCK] Failed to auto-complete Checkr report ${checkrReportId}:`,
          error,
        );
      }
    }, 5000);

    return { checkrCandidateId, checkrReportId };
  }

  async getReport(checkrReportId: string): Promise<CheckrReportSnapshot> {
    this.logger.log(`[MOCK] Getting Checkr report ${checkrReportId}`);
    return {
      checkrCandidateId: `mock_candidate_${checkrReportId}`,
      checkrReportId,
      status: 'completed',
      result: 'clear',
    };
  }

  async verifyWebhookSignature(
    _rawBody: Buffer,
    _signature: string,
  ): Promise<boolean> {
    this.logger.warn(
      '[MOCK] Signature verification skipped - always returning true in mock mode',
    );
    return true;
  }
}
