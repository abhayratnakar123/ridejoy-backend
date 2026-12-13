import { InsuranceVerificationStatus } from './entities/business-profile.entity';

/**
 * Insurance only gates a host when they uploaded a document for admin review.
 * A host who answered "no" on the app has no document, nothing for an admin to
 * verify, and so is not blocked — a host with a document must wait for
 * `approved` (pending and rejected both stay blocked).
 */
export function isInsuranceCleared(bp: {
  insuranceDocumentKey: string | null;
  insuranceVerificationStatus: InsuranceVerificationStatus;
}): boolean {
  return (
    !bp.insuranceDocumentKey ||
    bp.insuranceVerificationStatus === InsuranceVerificationStatus.approved
  );
}

/** Same rule as {@link isInsuranceCleared}, as a query-builder condition on alias `bp`. */
export const INSURANCE_CLEARED_SQL = `(bp.insuranceDocumentKey IS NULL OR bp.insuranceVerificationStatus = 'approved')`;
