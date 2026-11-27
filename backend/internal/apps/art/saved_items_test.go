package art

import (
	"strings"
	"testing"
)

func TestArtCollectionItemsArePrivateAndRecheckModeration(t *testing.T) {
	s, mux := fixture(t)
	if _, err := s.pool.Exec(t.Context(), `INSERT INTO art_posts(author_id,title,nsfw)
	 VALUES (1,'Visible',false),(1,'Hidden',false),(1,'Spoiler title',true),(1,'Other bookmark',false);
	 INSERT INTO art_saves(user_id,post_id) VALUES (2,1),(2,2),(2,3),(3,4);
	 UPDATE art_posts SET hidden_at=now() WHERE id=2`); err != nil {
		t.Fatal(err)
	}
	path := "/feed/saved-items?ids=1,2,3,4"
	result := request(t, mux, 2, "GET", path, nil)
	body := result.Body.String()
	if result.Code != 200 || result.Header().Get("Cache-Control") != "private, no-store" ||
		!strings.Contains(body, "Visible") || !strings.Contains(body, `"sensitive":true`) {
		t.Fatalf("unexpected reply: %d %s", result.Code, body)
	}
	for _, excluded := range []string{"Hidden", "Spoiler title", "Other bookmark", `"pictures"`} {
		if strings.Contains(body, excluded) {
			t.Fatalf("%q leaked in %s", excluded, body)
		}
	}
	if _, err := s.pool.Exec(t.Context(), `INSERT INTO social_blocks(blocker_id,blocked_id) VALUES(1,2)`); err != nil {
		t.Fatal(err)
	}
	result = request(t, mux, 2, "GET", path, nil)
	if result.Code != 200 || strings.TrimSpace(result.Body.String()) != `{"items":[]}` {
		t.Fatalf("old access leaked into art collections: %d %s", result.Code, result.Body.String())
	}
}
