import {
  registerDecorator,
  ValidationArguments,
  ValidationOptions,
} from 'class-validator';
import { CancellationTierDto } from '../dto/cancellation-tier.dto';

/**
 * Rejects refund ladders that cannot mean what the host thinks they mean.
 *
 * Two rules, checked after sorting by `daysBefore` descending:
 *
 *   - no duplicate `daysBefore` — two rungs starting on the same day makes the
 *     winner depend on array order, which the host cannot see;
 *   - `refundPercent` must not increase as `daysBefore` decreases — otherwise
 *     a traveler is refunded MORE for cancelling later, which rewards delay
 *     and is almost always a transposed pair rather than an intent.
 *
 * The message names the offending pair so the host can fix it without
 * guessing which rung is wrong.
 */
export function IsValidTierLadder(validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'isValidTierLadder',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(value: unknown) {
          return describeLadderProblem(value) === null;
        },
        defaultMessage(args: ValidationArguments) {
          return (
            describeLadderProblem(args.value) ??
            'tiers must form a valid refund ladder'
          );
        },
      },
    });
  };
}

/**
 * Returns a host-facing description of what is wrong with the ladder, or null
 * when it is valid. Shared by `validate` and `defaultMessage` so the check and
 * the explanation can never disagree.
 *
 * Per-rung range checks (`@Min`/`@Max` on the DTO) run separately; this only
 * looks at the relationship between rungs, and skips malformed entries so the
 * host sees the specific range error rather than a confusing ladder error.
 */
function describeLadderProblem(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0) return null;

  const tiers = value.filter(
    (t): t is CancellationTierDto =>
      !!t &&
      typeof t === 'object' &&
      Number.isInteger((t as CancellationTierDto).daysBefore) &&
      Number.isInteger((t as CancellationTierDto).refundPercent),
  );
  if (tiers.length !== value.length) return null;

  const sorted = [...tiers].sort((a, b) => b.daysBefore - a.daysBefore);

  for (let i = 1; i < sorted.length; i++) {
    const wider = sorted[i - 1];
    const tighter = sorted[i];

    if (wider.daysBefore === tighter.daysBefore) {
      return `tiers must not repeat a window — two tiers both start at ${wider.daysBefore} days before check-in`;
    }

    if (tighter.refundPercent > wider.refundPercent) {
      return `tiers must not refund more for cancelling later — ${tighter.daysBefore} days before check-in refunds ${tighter.refundPercent}%, but ${wider.daysBefore} days before refunds only ${wider.refundPercent}%`;
    }
  }

  return null;
}
