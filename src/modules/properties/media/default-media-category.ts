/**
 * Which photo bucket a photo lands in when the uploader didn't say.
 *
 * The listing editors in the app and on the website only show photos whose
 * `category` they recognise, so an uncategorised photo (Quick photos, older
 * uploads) was invisible there — and the 5-photo minimum then locked the host
 * out of saving. Every reader accepts `guest` for guest stays and
 * experiences, and `horse_facility` for horse accommodation.
 */
export function defaultMediaCategory(listingCategory: string | null | undefined): string {
  return listingCategory === 'horse_accommodation' ? 'horse_facility' : 'guest';
}

