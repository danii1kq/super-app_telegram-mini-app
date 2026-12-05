import assert from 'node:assert/strict';
import test from 'node:test';
import { miniAppLaunchURL, sharedDestination } from './shareLinks.ts';

test('sharing reaches the exact post, profile or nested comment in both feeds', () => {
  const destinations = {
    feed_post_1: '/posts/1',
    feed_profile_2: '/people/2',
    feed_comment_1_23: '/posts/1?comment=23',
    art_post_4: '/apps/art/post/4',
    art_gallery_5: '/apps/art/gallery/5',
    art_comment_4_67: '/apps/art/post/4?comment=67',
    pulse_meeting_8: '/apps/pulse/meetings/8',
    pulse_vote_8: '/apps/pulse/status/8',
  };
  for (const [payload, expected] of Object.entries(destinations)) {
    assert.equal(sharedDestination(payload), expected);
  }
  for (const payload of ['feed_post_1_', 'feed_comment_1', 'art_post_9223372036854775808', 'art_gallery_0', 'feed_profile_1?comment=2']) {
    assert.equal(sharedDestination(payload), undefined);
  }
  assert.equal(miniAppLaunchURL('https://t.me/srunal_bot', 'feed_post_1'), 'https://t.me/srunal_bot?start=feed_post_1');
  assert.equal(miniAppLaunchURL('https://t.me/srunal_bot/app', 'feed_post_1'), 'https://t.me/srunal_bot/app?startapp=feed_post_1');
});

test('bot notifications open the calendar draft or unread activity', () => {
  const token = '_Test-Calendar_Draft_12345678901';
  assert.equal(token.length, 32);
  assert.equal(sharedDestination('day_forward_' + token), '/calendar/forward/' + token);
  assert.equal(sharedDestination('day_forward_' + token + '/'), undefined);
  assert.equal(sharedDestination('activity_replies'), '/profile/activity?unread=1');
});
