import { sharedDestination, validShareId } from '../core/social/shareLinks.ts';

export function launchDestination(value: string): string | undefined {
  const destination = sharedDestination(value);
  if (value === 'tinder') return '/apps/tinder';
  if (value === 'art') return '/apps/art';
  if (destination) return destination;
  if (value === 'friends_requests') return '/friends/requests';
  if (value === 'friends') return '/friends';
  if (value.startsWith('announcement_') && validShareId(value.slice(13))) return '/profile/news/' + value.slice(13);
  if (value === 'skid') return '/apps/skid';
  if (/^work_task_[1-9][0-9]{0,18}$/.test(value)) return '/apps/work/task/' + value.slice(10);
  if (/^skid_offer_[A-Za-z0-9_-]{1,150}$/.test(value)) return '/apps/skid?source=all&offer=' + value.slice(11);
  if (/^skid_[a-z]{2,20}$/.test(value)) return '/apps/skid?section=' + value.slice(5);
  if (/^docgen_(orders|support|new)$/.test(value)) return '/apps/doc/' + value.slice(7);
  if (/^docgen_order_[A-Za-z0-9-]{1,48}$/.test(value)) return '/apps/doc/order/' + value.slice(13);
  if (/^docgen_review_[A-Za-z0-9-]{1,47}$/.test(value)) return '/apps/doc/reviews?order=' + value.slice(14);
  if (/^split_join_[A-Za-z0-9_-]{32,64}$/.test(value)) return '/apps/split/join/' + value.slice(11);
  if (/^split_receipt_[0-9]+$/.test(value)) return '/apps/split/open/' + value.slice(14);
  if (/^split_debts_[0-9]+$/.test(value)) return '/apps/split/' + value.slice(12) + '/debts';
}
