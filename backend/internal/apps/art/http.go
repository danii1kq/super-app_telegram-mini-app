package art

import (
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/media"
)

type Handler struct {
	service *Service
	auth    *auth.Service
}

func NewHandler(s *Service, a *auth.Service) *Handler { return &Handler{s, a} }
func (h *Handler) Register(mux *http.ServeMux) {
	routes := map[string]func(http.ResponseWriter, *http.Request, int64) (any, error){
		"GET /art/feed": h.feed, "POST /art/posts": h.create, "GET /art/posts/{id}": h.post, "DELETE /art/posts/{id}": h.deletePost,
		"GET /art/feed/saved-items": h.savedItems,
		"PATCH /art/posts/{id}":     h.updatePost, "PUT /art/posts/{id}/like": h.react, "PUT /art/posts/{id}/save": h.react,
		"GET /art/posts/{id}/comments": h.comments, "POST /art/posts/{id}/comments": h.comment, "DELETE /art/comments/{id}": h.deleteComment,
		"GET /art/profiles/{id}": h.profile, "PUT /art/profile": h.saveProfile, "PUT /art/profiles/{id}/follow": h.follow,
		"GET /art/people": h.people, "GET /art/tags": h.tags,
		"GET /art/contests": h.contests, "POST /art/contests": h.createContest, "GET /art/contests/{id}": h.contest,
		"PUT /art/contests/{id}/entry": h.contestAction, "PUT /art/contests/{id}/vote": h.contestAction,
		"POST /art/posts/{id}/share":     h.recordShare,
		"DELETE /art/media/{id}":         h.deleteMedia,
		"DELETE /art/contest-files/{id}": h.deleteContestFile,
	}
	for route, fn := range routes {
		method, path, _ := strings.Cut(route, " ")
		mux.Handle(method+" /api/v1"+path, h.auth.ArtMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			user, _ := auth.UserFrom(r.Context())
			result, err := fn(w, r, user.ID)
			if err != nil {
				httpapi.WriteError(w, err)
				return
			}
			httpapi.WriteJSON(w, 200, result)
		})))
	}
	mux.Handle("POST /api/v1/art/media", h.auth.ArtMiddleware(http.HandlerFunc(h.upload)))
	mux.Handle("GET /api/v1/art/media/{id}", h.auth.ArtMiddleware(http.HandlerFunc(h.picture)))
	mux.Handle("GET /api/v1/art/comments/{id}/image", h.auth.ArtMiddleware(http.HandlerFunc(h.commentImage)))
	mux.Handle("POST /api/v1/art/contest-files", h.auth.ArtMiddleware(http.HandlerFunc(h.uploadContestFile)))
	mux.Handle("POST /api/v1/art/contests/{id}/files", h.auth.ArtMiddleware(http.HandlerFunc(h.uploadContestFile)))
	mux.Handle("GET /api/v1/art/contest-files/{id}", h.auth.ArtMiddleware(http.HandlerFunc(h.contestFile)))
}
func body(w http.ResponseWriter, r *http.Request, dst any) error {
	return httpapi.DecodeJSON(w, r, dst, 32<<10)
}
func pathID(r *http.Request) (int64, error) { return id(r.PathValue("id")) }
func (h *Handler) feed(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	q := r.URL.Query()
	f := FeedFilter{Mode: q.Get("mode"), Tag: q.Get("tag"), Query: q.Get("q"), Section: q.Get("section")}
	var err error
	for key, dst := range map[string]*int64{"before": &f.Before, "author": &f.Author, "contest": &f.Contest} {
		*dst, err = optionalID(q.Get(key))
		if err != nil {
			return nil, err
		}
	}
	items, err := h.service.Feed(r.Context(), v, f)
	if err != nil {
		return nil, err
	}
	items, next := cursor(items, 20, func(p Post) int64 { return p.ID })
	return map[string]any{"items": items, "next": next}, nil
}
func (h *Handler) post(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	return h.service.Post(r.Context(), v, n)
}
func (h *Handler) create(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	var p NewPost
	if err := body(w, r, &p); err != nil {
		return nil, err
	}
	n, err := h.service.Create(r.Context(), v, p)
	if err != nil {
		return nil, err
	}
	return h.service.Post(r.Context(), v, n)
}
func (h *Handler) deletePost(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, h.service.DeletePost(r.Context(), v, n)
}
func (h *Handler) updatePost(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	var p struct {
		Section *string `json:"section"`
		NSFW    *bool   `json:"nsfw"`
	}
	if err = body(w, r, &p); err != nil {
		return nil, err
	}
	if p.Section == nil && p.NSFW == nil {
		section := ""
		p.Section = &section
	}
	return map[string]bool{"ok": true}, h.service.UpdatePost(r.Context(), v, n, p.Section, p.NSFW)
}
func (h *Handler) react(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	var p struct {
		Enabled bool `json:"enabled"`
	}
	if err = body(w, r, &p); err != nil {
		return nil, err
	}
	kind := "like"
	if r.URL.Path[len(r.URL.Path)-4:] == "save" {
		kind = "save"
	}
	if err = h.service.React(r.Context(), v, n, kind, p.Enabled); err != nil {
		return nil, err
	}
	return h.service.Post(r.Context(), v, n)
}
func (h *Handler) profile(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	return h.service.Profile(r.Context(), v, n)
}
func (h *Handler) saveProfile(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	var p Settings
	if err := body(w, r, &p); err != nil {
		return nil, err
	}
	if err := h.service.SaveProfile(r.Context(), v, p); err != nil {
		return nil, err
	}
	return h.service.Profile(r.Context(), v, v)
}
func (h *Handler) follow(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	var p struct {
		Enabled bool `json:"enabled"`
	}
	if err = body(w, r, &p); err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, h.service.Follow(r.Context(), v, n, p.Enabled)
}
func (h *Handler) people(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	q := r.URL.Query()
	owner, err := optionalID(q.Get("owner"))
	if err != nil {
		return nil, err
	}
	before, err := optionalID(q.Get("before"))
	if err != nil {
		return nil, err
	}
	kind := q.Get("kind")
	if kind == "" {
		kind = "search"
	}
	items, err := h.service.People(r.Context(), v, owner, kind, q.Get("q"), before)
	if err != nil {
		return nil, err
	}
	items, next := cursor(items, 20, func(p Person) int64 { return p.ID })
	return map[string]any{"items": items, "next": next}, nil
}
func (h *Handler) tags(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	return h.service.Tags(r.Context(), v, r.URL.Query().Get("q"))
}
func (h *Handler) comments(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	if r.URL.Query().Get("view") == "focus" {
		target, err := httpapi.CommentFocus(r.URL.Query())
		if err != nil {
			return nil, err
		}
		items, err := h.service.commentPage(r.Context(), v, n, 0, &target, "focus")
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": items}, nil
	}
	if r.URL.Query().Get("view") == "branch" {
		parent, after, err := httpapi.BranchCursor(r.URL.Query())
		if err != nil {
			return nil, err
		}
		items, err := h.service.commentPage(r.Context(), v, n, after, &parent, "branch")
		if err != nil {
			return nil, err
		}
		items, next := cursor(items, httpapi.BranchPageSize, func(c Comment) int64 { return c.ID })
		return map[string]any{"items": items, "next_after": next}, nil
	}
	before, err := optionalID(r.URL.Query().Get("before"))
	if err != nil {
		return nil, err
	}
	thread, err := httpapi.ThreadParent(r.URL.Query())
	if err != nil {
		return nil, err
	}
	items, err := h.service.comments(r.Context(), v, n, before, thread)
	if err != nil {
		return nil, err
	}
	items, next := cursor(items, 30, func(c Comment) int64 { return c.ID })
	return map[string]any{"items": items, "next": next}, nil
}
func (h *Handler) comment(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	var p struct {
		Body    string `json:"body"`
		ReplyTo string `json:"reply_to"`
	}
	multipart := httpapi.IsMultipart(r)
	key, err := httpapi.RequestKey(r, multipart)
	if err != nil {
		return nil, err
	}
	input := artCommentInput{requestKey: key}
	if multipart {
		release, ok := media.TryAcquireUpload()
		if !ok {
			w.Header().Set("Retry-After", "5")
			return nil, &httpapi.Error{Status: http.StatusTooManyRequests, Code: "image_busy", Message: "Попробуйте загрузить ещё раз через несколько секунд"}
		}
		defer release()
		form, err := httpapi.ReadCommentForm(w, r, maxUpload)
		if err != nil {
			return nil, err
		}
		p.Body, p.ReplyTo, input.image = form.Body, form.ReplyTo, form.Image
	} else if err = body(w, r, &p); err != nil {
		return nil, err
	}
	input.body = p.Body
	input.replyTo, err = optionalID(p.ReplyTo)
	if err != nil {
		return nil, err
	}
	comment, err := h.service.createComment(r.Context(), v, n, input)
	if err != nil {
		return nil, err
	}
	if key == "" {
		return map[string]bool{"ok": true}, nil
	}
	return map[string]any{"ok": true, "id": strconv.FormatInt(comment, 10)}, nil
}
func (h *Handler) deleteComment(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, h.service.DeleteComment(r.Context(), v, n)
}
func (h *Handler) contests(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	before, err := optionalID(r.URL.Query().Get("before"))
	if err != nil {
		return nil, err
	}
	items, err := h.service.Contests(r.Context(), v, 0, before)
	if err != nil {
		return nil, err
	}
	items, next := cursor(items, 20, func(c Contest) int64 { return c.ID })
	return map[string]any{"items": items, "next": next}, nil
}
func (h *Handler) createContest(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	var p NewContest
	if err := body(w, r, &p); err != nil {
		return nil, err
	}
	n, err := h.service.CreateContest(r.Context(), v, p)
	if err != nil {
		return nil, err
	}
	items, err := h.service.Contests(r.Context(), v, n, 0)
	if err != nil {
		return nil, err
	}
	return items[0], nil
}
func (h *Handler) contest(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	items, err := h.service.Contests(r.Context(), v, n, 0)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, httpapi.NotFound("Конкурс не найден")
	}
	return items[0], nil
}
func (h *Handler) contestAction(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	var p struct {
		Post string `json:"post"`
	}
	if err = body(w, r, &p); err != nil {
		return nil, err
	}
	post, err := id(p.Post)
	if err != nil {
		return nil, err
	}
	vote := strings.HasSuffix(r.URL.Path, "/vote")
	return map[string]bool{"ok": true}, h.service.ContestAction(r.Context(), v, n, post, vote)
}
func (h *Handler) deleteMedia(w http.ResponseWriter, r *http.Request, v int64) (any, error) {
	n, err := pathID(r)
	if err != nil {
		return nil, err
	}
	return map[string]bool{"ok": true}, h.service.DeleteMedia(r.Context(), v, n)
}
func (h *Handler) upload(w http.ResponseWriter, r *http.Request) {
	release, ok := media.TryAcquireUpload()
	if !ok {
		w.Header().Set("Retry-After", "5")
		httpapi.WriteError(w, &httpapi.Error{Status: 429, Code: "image_busy", Message: "Попробуйте загрузить ещё раз через несколько секунд"})
		return
	}
	defer release()
	raw, err := io.ReadAll(io.LimitReader(r.Body, maxUpload+1))
	if err != nil {
		httpapi.WriteError(w, httpapi.BadRequest("invalid_image", "Не удалось прочитать изображение"))
		return
	}
	user, _ := auth.UserFrom(r.Context())
	p, err := h.service.Upload(r.Context(), user.ID, raw)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, 200, p)
}
func (h *Handler) picture(w http.ResponseWriter, r *http.Request) {
	n, err := pathID(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	user, _ := auth.UserFrom(r.Context())
	open := h.service.OpenMedia
	switch r.URL.Query().Get("size") {
	case "preview":
		open = h.service.OpenPreview
	case "avatar":
		open = h.service.OpenAvatar
	}
	data, mime, err := open(r.Context(), user.ID, n)
	if err != nil {
		if failure, ok := err.(*httpapi.Error); ok && failure.Code == "preview_busy" {
			w.Header().Set("Retry-After", "1")
		}
		httpapi.WriteError(w, err)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}
