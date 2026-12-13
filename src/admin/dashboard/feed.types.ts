export type FeedKind =
  | 'identity'
  | 'listing'
  | 'insurance'
  | 'report'
  | 'refund'
  | 'payout'
  | 'support'
  | 'booking'
  | 'cancellation_policy';
export type FeedPriority = 'high' | 'medium' | 'low';
/** One record waiting on a human. `ageHours` counts from when it entered its queue. */
export interface FeedItem {
  kind: FeedKind;
  id: string;
  title: string;
  subtitle: string;
  href: string;
  ageHours: number;
  priority: FeedPriority;
}
export interface FeedResponse {
  items: FeedItem[];
}
