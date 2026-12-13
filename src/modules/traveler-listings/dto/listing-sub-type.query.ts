import { ListingSubType } from '../../properties/entities/property.entity';

/**
 * The mobile app's filter uses the host wizard's ids, which differ from the
 * stored `listingSubType` for three types. Both spellings are accepted.
 */
const SUB_TYPE_ALIASES: Record<string, ListingSubType> = {
  entire_house_lodge: ListingSubType.entire_house,
  private_cabin_bunk: ListingSubType.private_cabin,
  multi_day_lodging: ListingSubType.multi_day_experience,
};

/** `?listingSubType=a,b` or repeated params → stored sub-type values. */
export const toListingSubTypeArray = ({
  value,
}: {
  value: unknown;
}): unknown => {
  let list: unknown[];
  if (Array.isArray(value)) list = value as unknown[];
  else if (typeof value === 'string') list = value.split(',');
  else return value;
  return list
    .map((s): unknown => (typeof s === 'string' ? s.trim() : s))
    .filter((s) => s !== '')
    .map((s): unknown =>
      typeof s === 'string' ? (SUB_TYPE_ALIASES[s] ?? s) : s,
    );
};
