export interface CheckrReportSnapshot {
  checkrCandidateId: string;
  checkrReportId: string;
  status: string;
  result?: string;
}

export abstract class CheckrService {
  abstract initiateReport(
    userId: string,
  ): Promise<{ checkrCandidateId: string; checkrReportId: string }>;
  abstract getReport(checkrReportId: string): Promise<CheckrReportSnapshot>;
  abstract verifyWebhookSignature(
    rawBody: Buffer,
    signature: string,
  ): Promise<boolean>;
}
