package social

import (
	"bytes"
	"strings"
	"testing"
)

func TestAtomicCommentAttachment(t *testing.T) {
	s, ctx := socialTestService(t)
	people := attachmentIDs(t, s, ctx, "author", "stranger")
	author, stranger := people[0], people[1]
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Private with photo", Audience: "followers"})
	if err != nil {
		t.Fatal(err)
	}
	input := NewComment{image: gifBytes(t), requestKey: "227aec72-a78d-44da-ad9a-28f05239f748"}
	type result struct {
		comment Comment
		err     error
	}
	results := make(chan result, 2)
	for range 2 {
		go func() {
			comment, err := s.CreateComment(ctx, author, post.ID, input)
			results <- result{comment, err}
		}()
	}
	first, replay := <-results, <-results
	if first.err != nil || replay.err != nil || first.comment.ID != replay.comment.ID ||
		first.comment.Attachment == nil || replay.comment.Attachment == nil || *first.comment.Attachment != *replay.comment.Attachment {
		t.Fatalf("upload was duplicated or incomplete: %#v %#v", first, replay)
	}
	_, _, err = s.OpenAttachment(ctx, stranger, first.comment.Attachment.ID)
	requireHidden(t, err)
	roots, err := s.comments(ctx, author, post.ID, 0, new(int64))
	if err != nil || len(roots) != 1 || roots[0].Body != "" || roots[0].Attachment == nil {
		t.Fatalf("image-only comment was not stored: %#v %v", roots, err)
	}
}

func TestCommentRepliesRespectVisibility(t *testing.T) {
	s, ctx := socialTestService(t)
	people := attachmentIDs(t, s, ctx, "author", "parent", "reader", "stranger")
	author, parentAuthor, reader, stranger := people[0], people[1], people[2], people[3]
	for _, follower := range []int64{parentAuthor, reader} {
		if err := s.Follow(ctx, follower, author); err != nil {
			t.Fatal(err)
		}
	}
	post, err := s.CreatePost(ctx, author, NewPost{Body: "For followers", Audience: "followers"})
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.CreatePost(ctx, author, NewPost{Body: "Other post", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	if items, err := s.Comments(ctx, reader, other.ID, 0); err != nil || len(items) != 0 {
		t.Fatalf("visible empty discussion: %#v %v", items, err)
	}
	_, err = s.Comments(ctx, stranger, post.ID, 0)
	requireHidden(t, err)
	parent, err := s.CreateComment(ctx, parentAuthor, post.ID, NewComment{Body: strings.Repeat("я", 170)})
	if err != nil {
		t.Fatal(err)
	}
	image := gifBytes(t)
	attachment, err := s.AddAttachment(ctx, parentAuthor, 0, parent.ID, image)
	if err != nil {
		t.Fatal(err)
	}
	items, err := s.Comments(ctx, reader, post.ID, 0)
	if err != nil || len(items) != 1 || items[0].Attachment == nil || *items[0].Attachment != attachment {
		t.Fatalf("missing comment attachment metadata: %#v %v", items, err)
	}
	if dto := commentToDTO(items[0]); dto.Attachment == nil || dto.Attachment.ID != itoa(attachment.ID) {
		t.Fatalf("missing attachment DTO: %#v", dto)
	}
	_, data, err := s.OpenAttachment(ctx, reader, attachment.ID)
	if err != nil || !bytes.Equal(data, image) {
		t.Fatalf("visible GIF was unavailable or changed: %v", err)
	}
	_, _, err = s.OpenAttachment(ctx, stranger, attachment.ID)
	requireHidden(t, err)
	for range 20 {
		if _, err := s.CreateComment(ctx, reader, post.ID, NewComment{Body: "Another comment"}); err != nil {
			t.Fatal(err)
		}
	}
	input := NewComment{Body: "A reply", ReplyToID: parent.ID}
	_, err = s.CreateComment(ctx, author, other.ID, input)
	requireHidden(t, err)
	_, err = s.CreateComment(ctx, stranger, post.ID, input)
	requireHidden(t, err)

	reply, err := s.CreateComment(ctx, author, post.ID, input)
	wantQuote := CommentQuote{ID: parent.ID, AuthorName: "parent", Body: strings.Repeat("я", 160) + "…"}
	if err != nil || reply.ReplyTo == nil || *reply.ReplyTo != wantQuote {
		t.Fatalf("create reply: %#v %v", reply, err)
	}
	dto := commentToDTO(reply)
	if dto.ReplyTo == nil || dto.ReplyTo.ID != itoa(parent.ID) || dto.ReplyTo.Body != wantQuote.Body {
		t.Fatalf("wrong reply DTO: %#v", dto.ReplyTo)
	}
	var publicBody *string
	var ciphertext []byte
	if err := s.pool.QueryRow(ctx, `SELECT body_public, body_sealed FROM social_comments WHERE id = $1`, reply.ID).Scan(&publicBody, &ciphertext); err != nil {
		t.Fatal(err)
	}
	if publicBody != nil || len(ciphertext) == 0 {
		t.Fatal("private replies must remain encrypted")
	}
	comments, err := s.Comments(ctx, reader, post.ID, 0)
	if err != nil || len(comments) != 21 || comments[0].ID != reply.ID ||
		comments[0].ReplyTo == nil || *comments[0].ReplyTo != wantQuote || comments[20].ID == parent.ID {
		t.Fatalf("reply quote for a parent on the next page: %#v %v", comments, err)
	}
	next, err := s.Comments(ctx, reader, post.ID, comments[19].ID)
	if err != nil || len(next) != 2 || next[1].ID != parent.ID {
		t.Fatalf("cursor skipped comments: %#v %v", next, err)
	}

	if _, err := s.pool.Exec(ctx, `INSERT INTO social_blocks (blocker_id, blocked_id) VALUES ($1, $2)`, reader, parentAuthor); err != nil {
		t.Fatal(err)
	}
	_, _, err = s.OpenAttachment(ctx, reader, attachment.ID)
	requireHidden(t, err)
	_, err = s.CreateComment(ctx, reader, post.ID, input)
	requireHidden(t, err)
	comments, err = s.Comments(ctx, reader, post.ID, 0)
	if err != nil || len(comments) != 21 || comments[0].ReplyTo != nil {
		t.Fatalf("blocked comment must not appear in a quote: %#v %v", comments, err)
	}

	if _, err := s.pool.Exec(ctx, `UPDATE social_comments SET hidden_at = now() WHERE id = $1`, parent.ID); err != nil {
		t.Fatal(err)
	}
	_, _, err = s.OpenAttachment(ctx, author, attachment.ID)
	requireHidden(t, err)
	_, err = s.CreateComment(ctx, author, post.ID, input)
	requireHidden(t, err)
	comments, err = s.Comments(ctx, author, post.ID, 0)
	if err != nil || len(comments) != 21 || comments[0].ReplyTo != nil {
		t.Fatalf("hidden comment must not appear in a quote: %#v %v", comments, err)
	}

	nested, err := s.CreateComment(ctx, reader, post.ID, NewComment{Body: "Nested answer", ReplyToID: reply.ID})
	if err != nil {
		t.Fatal(err)
	}
	roots, err := s.comments(ctx, reader, post.ID, 0, new(int64))
	if err != nil || len(roots) != 21 || roots[0].ID != reply.ID || roots[0].ReplyTo != nil ||
		roots[0].ReplyCount == nil || *roots[0].ReplyCount != 1 {
		t.Fatalf("visible reply becomes a root: %#v %v", roots, err)
	}
	answers, err := s.comments(ctx, reader, post.ID, 0, &reply.ID)
	if err != nil || len(answers) != 1 || answers[0].ID != nested.ID {
		t.Fatalf("direct replies: %#v %v", answers, err)
	}
	_, err = s.comments(ctx, reader, post.ID, 0, &parent.ID)
	requireHidden(t, err)
	_, err = s.comments(ctx, reader, other.ID, 0, &reply.ID)
	requireHidden(t, err)
}

func TestDeleteOwnCommentPreservesReplies(t *testing.T) {
	s, ctx := socialTestService(t)
	people := attachmentIDs(t, s, ctx, "post author", "comment author")
	postAuthor, commentAuthor := people[0], people[1]
	post, err := s.CreatePost(ctx, postAuthor, NewPost{Body: "Discussion", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	input := NewComment{Body: "Parent", image: gifBytes(t), requestKey: "f4cd807d-5d63-4cd5-8963-dd5d4dc26269"}
	parent, err := s.CreateComment(ctx, commentAuthor, post.ID, input)
	if err != nil {
		t.Fatal(err)
	}
	reply, err := s.CreateComment(ctx, postAuthor, post.ID, NewComment{Body: "Answer", ReplyToID: parent.ID})
	if err != nil {
		t.Fatal(err)
	}
	requireHidden(t, s.DeleteComment(ctx, postAuthor, parent.ID))
	if err := s.DeleteComment(ctx, commentAuthor, parent.ID); err != nil {
		t.Fatal(err)
	}
	roots, err := s.comments(ctx, postAuthor, post.ID, 0, new(int64))
	if err != nil || len(roots) != 1 || roots[0].ID != reply.ID || roots[0].ReplyTo != nil {
		t.Fatalf("the reply should become a root without a quote: %#v %v", roots, err)
	}
	_, err = s.comments(ctx, postAuthor, post.ID, 0, &parent.ID)
	requireHidden(t, err)
	_, err = s.CreateComment(ctx, commentAuthor, post.ID, input)
	requireHidden(t, err)
	var cleared bool
	err = s.pool.QueryRow(ctx, `SELECT body_public IS NULL AND body_sealed IS NULL
		AND NOT EXISTS (SELECT 1 FROM social_attachments WHERE comment_id = $1)
		FROM social_comments WHERE id = $1`, parent.ID).Scan(&cleared)
	if err != nil || !cleared {
		t.Fatalf("deleted content was retained: %v", err)
	}
	if err := s.DeleteComment(ctx, postAuthor, reply.ID); err != nil {
		t.Fatal(err)
	}
	updatedPost, err := s.byID(ctx, post.ID, postAuthor)
	if err != nil || updatedPost.Comments != 0 {
		t.Fatalf("post should have no comments: %#v %v", updatedPost, err)
	}
}

func TestFullReplyBranchOrderAndCursor(t *testing.T) {
	s, ctx := socialTestService(t)
	author := attachmentIDs(t, s, ctx, "author")[0]
	post, err := s.CreatePost(ctx, author, NewPost{Body: "Thread", Audience: "public"})
	if err != nil {
		t.Fatal(err)
	}
	root, err := s.CreateComment(ctx, author, post.ID, NewComment{Body: "Root"})
	if err != nil {
		t.Fatal(err)
	}
	parent := root.ID
	for range 33 {
		child, err := s.CreateComment(ctx, author, post.ID, NewComment{Body: "Reply", ReplyToID: parent})
		if err != nil {
			t.Fatal(err)
		}
		parent = child.ID
	}
	items, err := s.commentPage(ctx, author, post.ID, 0, &root.ID, "branch")
	if err != nil || len(items) != 31 {
		t.Fatal(len(items), err)
	}
	for i, item := range items {
		if i == 0 {
			parent = root.ID
		}
		if item.ParentID == nil || *item.ParentID != parent || item.ReplyTo != nil {
			t.Fatal(i, item)
		}
		parent = item.ID
	}
	next, err := s.commentPage(ctx, author, post.ID, items[29].ID, &root.ID, "branch")
	if err != nil || len(next) != 3 || next[0].ID != items[30].ID {
		t.Fatal(next, err)
	}
	_, err = s.commentPage(ctx, author, post.ID, 0, &next[0].ID, "branch")
	requireHidden(t, err)
	target := next[2].ID
	focus, err := s.commentPage(ctx, author, post.ID, 0, &target, "focus")
	if err != nil || len(focus) != 34 || focus[0].ID != root.ID || focus[33].ID != target {
		t.Fatalf("focus: %d rows, %v", len(focus), err)
	}
	_, err = s.commentPage(ctx, author, post.ID+1, 0, &target, "focus")
	requireHidden(t, err)
	if err := s.DeleteComment(ctx, author, next[0].ID); err != nil {
		t.Fatal(err)
	}
	focus, err = s.commentPage(ctx, author, post.ID, 0, &target, "focus")
	if err != nil || len(focus) != 2 || focus[0].ID != next[1].ID || focus[0].ParentID != nil {
		t.Fatalf("focus after hidden ancestor: %+v, %v", focus, err)
	}
	_, err = s.commentPage(ctx, author, post.ID, 0, &next[0].ID, "focus")
	requireHidden(t, err)
}
