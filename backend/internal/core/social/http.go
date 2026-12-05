package social

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
)

type Handler struct {
	service *Service
	auth    *auth.Service
}

func NewHandler(service *Service, authService *auth.Service) *Handler {
	return &Handler{service: service, auth: authService}
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/feed", h.auth.Middleware(http.HandlerFunc(h.feed)))
	mux.Handle("GET /api/v1/feed/new", h.auth.Middleware(http.HandlerFunc(h.feedNew)))
	mux.Handle("POST /api/v1/posts", h.auth.Middleware(http.HandlerFunc(h.createPost)))
	mux.Handle("GET /api/v1/posts/{id}", h.auth.Middleware(http.HandlerFunc(h.post)))
	mux.Handle("PUT /api/v1/posts/{id}/pinned-comment", h.auth.Middleware(http.HandlerFunc(h.setPinnedComment)))
	mux.Handle("DELETE /api/v1/posts/{id}/pinned-comment", h.auth.Middleware(http.HandlerFunc(h.setPinnedComment)))
	mux.Handle("PUT /api/v1/posts/{id}/poll/vote", h.auth.Middleware(http.HandlerFunc(h.pollVote)))
	mux.Handle("GET /api/v1/polls/results", h.auth.Middleware(http.HandlerFunc(h.pollResults)))
	mux.Handle("GET /api/v1/posts/{id}/poll/voters", h.auth.Middleware(http.HandlerFunc(h.pollVoters)))
	mux.Handle("PATCH /api/v1/posts/{id}", h.auth.Middleware(http.HandlerFunc(h.editPost)))
	mux.Handle("PUT /api/v1/posts/{id}/save", h.auth.Middleware(http.HandlerFunc(h.savePost)))
	mux.Handle("DELETE /api/v1/posts/{id}/save", h.auth.Middleware(http.HandlerFunc(h.savePost)))
	mux.Handle("POST /api/v1/posts/{id}/share", h.auth.Middleware(http.HandlerFunc(h.sharePost)))
	mux.Handle("POST /api/v1/posts/{id}/view", h.auth.Middleware(http.HandlerFunc(h.view)))
	mux.Handle("GET /api/v1/posts/{id}/comments", h.auth.Middleware(http.HandlerFunc(h.comments)))
	mux.Handle("POST /api/v1/posts/{id}/comments", h.auth.Middleware(http.HandlerFunc(h.createComment)))
	mux.Handle("GET /api/v1/posts/{id}/watch", h.auth.Middleware(http.HandlerFunc(h.discussionWatch)))
	mux.Handle("PUT /api/v1/posts/{id}/watch", h.auth.Middleware(http.HandlerFunc(h.discussionWatch)))
	mux.Handle("DELETE /api/v1/posts/{id}/watch", h.auth.Middleware(http.HandlerFunc(h.discussionWatch)))
	mux.Handle("POST /api/v1/posts/{id}/watch/read", h.auth.Middleware(http.HandlerFunc(h.readDiscussion)))
	mux.Handle("GET /api/v1/me/discussions", h.auth.Middleware(http.HandlerFunc(h.discussions)))
	mux.Handle("DELETE /api/v1/comments/{id}", h.auth.Middleware(http.HandlerFunc(h.deleteComment)))
	mux.Handle("DELETE /api/v1/posts/{id}", h.auth.Middleware(http.HandlerFunc(h.deletePost)))
	mux.Handle("POST /api/v1/posts/{id}/reactions", h.auth.Middleware(http.HandlerFunc(h.react)))
	mux.Handle("POST /api/v1/authors/{id}/follow", h.auth.Middleware(http.HandlerFunc(h.follow)))
	mux.Handle("DELETE /api/v1/authors/{id}/follow", h.auth.Middleware(http.HandlerFunc(h.unfollow)))
	mux.Handle("GET /api/v1/people", h.auth.Middleware(http.HandlerFunc(h.people)))
	mux.Handle("GET /api/v1/people/{id}", h.auth.Middleware(http.HandlerFunc(h.person)))
	mux.Handle("GET /api/v1/people/{id}/posts", h.auth.Middleware(http.HandlerFunc(h.authorPosts)))
	mux.Handle("POST /api/v1/posts/{id}/attachment", h.auth.Middleware(http.HandlerFunc(h.uploadPostAttachment)))
	mux.Handle("POST /api/v1/comments/{id}/attachment", h.auth.Middleware(http.HandlerFunc(h.uploadCommentAttachment)))
	mux.Handle("GET /api/v1/attachments/{id}", h.auth.Middleware(http.HandlerFunc(h.downloadAttachment)))
	mux.Handle("HEAD /api/v1/attachments/{id}", h.auth.Middleware(http.HandlerFunc(h.downloadAttachment)))
	h.registerFriends(mux)
}

type postDTO struct {
	ID          string    `json:"id"`
	AuthorID    string    `json:"author_id"`
	AuthorName  string    `json:"author_name"`
	Body        string    `json:"body"`
	Audience    string    `json:"audience"`
	CommunityID string    `json:"community_id,omitempty"`
	CreatedAt   string    `json:"created_at"`
	EditedAt    string    `json:"edited_at,omitempty"`
	Likes       int       `json:"likes"`
	Comments    int       `json:"comments"`
	LikedByMe   bool      `json:"liked_by_me"`
	Views       int       `json:"views"`
	Shares      int64     `json:"shares"`
	Saved       bool      `json:"saved"`
	Watching    bool      `json:"watching,omitempty"`
	Poll        *pollView `json:"poll,omitempty"`
	// Attachment is metadata only: the bytes are fetched per card when it nears
	// the viewport, so a feed page never carries image data.
	Attachment *attachmentDTO `json:"attachment,omitempty"`
}

func toDTO(post Post) postDTO {
	dto := postDTO{
		ID:         strconv.FormatInt(post.ID, 10),
		AuthorID:   strconv.FormatInt(post.AuthorID, 10),
		AuthorName: post.AuthorName,
		Body:       post.Body,
		Audience:   post.Audience,
		CreatedAt:  post.CreatedAt.UTC().Format("2006-01-02T15:04:05Z07:00"),
		Likes:      post.Likes,
		Comments:   post.Comments,
		LikedByMe:  post.LikedByMe,
		Views:      post.Views,
		Shares:     post.Shares,
		Saved:      post.Saved,
		Watching:   post.Watching,
		Poll:       post.Poll,
	}
	if post.Attachment != nil {
		attachment := toAttachmentDTO(*post.Attachment)
		dto.Attachment = &attachment
	}
	if post.CommunityID != nil {
		dto.CommunityID = strconv.FormatInt(*post.CommunityID, 10)
	}
	if post.EditedAt != nil {
		dto.EditedAt = editTimestamp(*post.EditedAt)
	}
	return dto
}

func (h *Handler) feed(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}

	before, err := cursorID(r.URL.Query().Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 50 {
		limit = 20
	}

	mode := r.URL.Query().Get("mode")
	if mode != "" && mode != "saved" && mode != "friends" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_feed_mode", "Некорректный режим ленты"))
		return
	}
	pattern, err := feedSearchPattern(r.URL.Query().Get("q"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var through *int64
	if raw := r.URL.Query().Get("through"); raw != "" {
		value, err := feedCursor(raw)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		through = &value
	}
	posts, err := h.service.postsThrough(r.Context(), user.ID, 0, before, limit+1, mode, pattern, through)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}

	var next *string
	if len(posts) > limit {
		posts = posts[:limit]
		value := itoa(posts[limit-1].ID)
		next = &value
	}
	out := make([]postDTO, 0, len(posts))
	// One query for the whole page, never one per card.
	attachments, err := h.service.attachmentsFor(r.Context(), postIDs(posts))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	for _, post := range posts {
		dto := toDTO(post)
		if attachment, ok := attachments[post.ID]; ok {
			value := toAttachmentDTO(attachment)
			dto.Attachment = &value
		}
		out = append(out, dto)
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"posts": out, "next_before": next})
}

func postIDs(posts []Post) []int64 {
	out := make([]int64, 0, len(posts))
	for _, post := range posts {
		out = append(out, post.ID)
	}
	return out
}

type createPostRequest struct {
	Body      string   `json:"body"`
	Audience  string   `json:"audience"`
	Community string   `json:"community_id"`
	Poll      *newPoll `json:"poll"`
}

func (h *Handler) createPost(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}

	multipart := httpapi.IsMultipart(r)
	key, err := httpapi.RequestKey(r, multipart)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var body createPostRequest
	var image []byte
	if multipart {
		release, ok := media.TryAcquireUpload()
		if !ok {
			w.Header().Set("Retry-After", "5")
			httpapi.WriteError(w, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "image_busy", Message: "Попробуйте загрузить ещё раз через несколько секунд"})
			return
		}
		defer release()
		invalid := httpapi.BadRequest("invalid_post_form", "Проверьте текст и файл публикации")
		fields, file, err := httpapi.ReadImageForm(w, r, maxAttachmentBytes, invalid, "body", "audience", "community_id", "poll")
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		body = createPostRequest{Body: fields["body"], Audience: fields["audience"], Community: fields["community_id"]}
		if raw, exists := fields["poll"]; exists {
			var poll newPoll
			if err := json.Unmarshal([]byte(raw), &poll); err != nil {
				httpapi.WriteError(w, invalid)
				return
			}
			body.Poll = &poll
		}
		image = file
	} else if err := httpapi.DecodeJSON(w, r, &body, 32<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}

	if body.Poll != nil && key == "" {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_request_key", "Для опроса нужен ключ отправки"))
		return
	}
	input := NewPost{Body: body.Body, Audience: body.Audience, image: image, requestKey: key, Poll: body.Poll}
	if body.Community != "" {
		id, err := strconv.ParseInt(body.Community, 10, 64)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_community", "Некорректный ID сообщества"))
			return
		}
		input.Community = &id
	}

	post, err := h.service.CreatePost(r.Context(), user.ID, input)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, toDTO(post))
}

func (h *Handler) deletePost(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	postID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.DeletePost(r.Context(), user.ID, postID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type reactionRequest struct {
	Kind string `json:"kind"`
}

func (h *Handler) react(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	postID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	var body reactionRequest
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	added, err := h.service.ToggleReaction(r.Context(), user.ID, postID, body.Kind)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"added": added})
}

func (h *Handler) follow(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	authorID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Follow(r.Context(), user.ID, authorID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) unfollow(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	authorID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_id", "Некорректный ID"))
		return
	}
	if err := h.service.Unfollow(r.Context(), user.ID, authorID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}
