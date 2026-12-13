import { CancellationPolicy } from '../cancellation-policies/entities/cancellation-policy.entity';

/**
 * The publish gate for unreviewed cancellation policies.
 *
 * A listing must not take bookings while its own custom ladder is unreviewed:
 * the traveler would be quoted whatever the fallback rung resolves to, and the
 * host believes their submitted terms are in force. Two different answers to
 * "what happens if I cancel", with real money between them.
 *
 * Rather than refuse to publish, `PropertiesService.publish` parks the listing
 * at `pending_review` and `AdminCancellationPoliciesService.approve` releases
 * it. Every other precondition (ownership, ID verification, insurance) has
 * already passed by the time a listing parks — policy approval is genuinely
 * the last one outstanding, which is what makes releasing it on approval safe.
 *
 * This file holds the pieces both the host and admin paths share so their
 * answers cannot drift.
 */

/** The subset of a policy row the gate needs. */
export type PendingPolicyRef = Pick<
  CancellationPolicy,
  'id' | 'version' | 'submittedAt'
>;

/**
 * The `details` blob on a gate rejection, identical for host and admin callers.
 *
 * Clients switch on `error.code` (`CANCELLATION_POLICY_PENDING_REVIEW`) and
 * `remedies`, never on the message string.
 */
export function buildPendingPolicyDetails(policy: PendingPolicyRef) {
  return {
    reason: 'cancellation_policy_pending_review' as const,
    scope: 'listing' as const,
    policyId: policy.id,
    version: policy.version,
    submittedAt: policy.submittedAt?.toISOString() ?? null,
    /**
     * What the host can actually do about it, in the order the app should
     * offer them. `switch_to_preset` and `withdraw_submission` both clear the
     * block immediately and are already shipped endpoints.
     */
    remedies: [
      'await_approval',
      'switch_to_preset',
      'withdraw_submission',
    ] as const,
  };
}
