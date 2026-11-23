package social

import "testing"

func TestFriendsFeedUsesAcceptedFriendships(t *testing.T) {
	s, ctx := socialTestService(t)
	users := attachmentIDs(t, s, ctx, "feed-viewer", "feed-friend", "feed-request")
	viewer, friend, requester := users[0], users[1], users[2]
	for _, author := range users {
		if _, err := s.CreatePost(ctx, author, NewPost{Body: "Public", Audience: "public"}); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_friend_requests(user_low,user_high,requester_id) VALUES($1,$2,$2)`, viewer, requester); err != nil {
		t.Fatal(err)
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO social_friends(user_low,user_high) VALUES($1,$2)`, viewer, friend); err != nil {
		t.Fatal(err)
	}
	if posts, err := s.posts(ctx, viewer, 0, 0, 20, "friends", ""); err != nil || len(posts) != 1 || posts[0].AuthorID != friend {
		t.Fatal(posts, err)
	}
}
