package work

import (
	"net/http"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

type Handler struct {
	service *Service
	auth    *auth.Service
}

func NewHandler(service *Service, authService *auth.Service) *Handler {
	return &Handler{service: service, auth: authService}
}

func (h *Handler) Register(mux *http.ServeMux) {
	mux.Handle("GET /api/v1/work/tasks", h.auth.Middleware(http.HandlerFunc(h.list)))
	mux.Handle("POST /api/v1/work/tasks", h.auth.Middleware(http.HandlerFunc(h.create)))
	mux.Handle("GET /api/v1/work/tasks/{id}", h.auth.Middleware(http.HandlerFunc(h.task)))
	mux.Handle("POST /api/v1/work/tasks/{id}/cancel", h.auth.Middleware(http.HandlerFunc(h.cancel)))
	mux.Handle("GET /api/v1/work/tasks/{id}/offers", h.auth.Middleware(http.HandlerFunc(h.offers)))
	mux.Handle("POST /api/v1/work/tasks/{id}/offers", h.auth.Middleware(http.HandlerFunc(h.offer)))
	mux.Handle("DELETE /api/v1/work/tasks/{id}/offers", h.auth.Middleware(http.HandlerFunc(h.withdraw)))
	mux.Handle("POST /api/v1/work/tasks/{id}/assign", h.auth.Middleware(http.HandlerFunc(h.assign)))
	mux.Handle("POST /api/v1/work/tasks/{id}/submit", h.auth.Middleware(http.HandlerFunc(h.submit)))
	mux.Handle("POST /api/v1/work/tasks/{id}/complete", h.auth.Middleware(http.HandlerFunc(h.complete)))
	mux.Handle("POST /api/v1/work/tasks/{id}/rework", h.auth.Middleware(http.HandlerFunc(h.rework)))
	mux.Handle("GET /api/v1/work/tasks/{id}/files", h.auth.Middleware(http.HandlerFunc(h.files)))
	mux.Handle("POST /api/v1/work/tasks/{id}/files", h.auth.Middleware(http.HandlerFunc(h.uploadFile)))
	mux.Handle("GET /api/v1/work/tasks/{id}/files/{file}", h.auth.Middleware(http.HandlerFunc(h.downloadFile)))
	mux.Handle("GET /api/v1/work/mine", h.auth.Middleware(http.HandlerFunc(h.mine)))
}

type taskDTO struct {
	ID           string  `json:"id"`
	AuthorID     string  `json:"author_id"`
	AuthorName   string  `json:"author_name"`
	Title        string  `json:"title"`
	Category     string  `json:"category"`
	Kind         string  `json:"kind"`
	Body         string  `json:"body,omitempty"`
	Deadline     *string `json:"deadline,omitempty"`
	BudgetMinor  *string `json:"budget_minor,omitempty"`
	State        string  `json:"state"`
	AssigneeID   *string `json:"assignee_id,omitempty"`
	AssigneeName *string `json:"assignee_name,omitempty"`
	Version      int     `json:"version"`
	CreatedAt    string  `json:"created_at"`
	Offers       int     `json:"offers"`
	Files        int     `json:"files"`
	Mine         bool    `json:"mine"`
	Assigned     bool    `json:"assigned"`
	MyOfferID    *string `json:"my_offer_id,omitempty"`
	TelegramURL  *string `json:"telegram_url,omitempty"`

	Portfolio *portfolioDTO `json:"portfolio,omitempty"`
}

type portfolioDTO struct {
	Kind   string `json:"kind"`
	PostID string `json:"post_id,omitempty"`
}

func toPortfolioDTO(ref *Portfolio) *portfolioDTO {
	if ref == nil {
		return nil
	}
	result := &portfolioDTO{Kind: ref.Kind}
	if ref.PostID != nil {
		result.PostID = strconv.FormatInt(*ref.PostID, 10)
	}
	return result
}

func toTaskDTO(task Task, withBody bool) taskDTO {
	dto := taskDTO{
		ID:         strconv.FormatInt(task.ID, 10),
		AuthorID:   strconv.FormatInt(task.AuthorID, 10),
		AuthorName: task.AuthorName,
		Title:      task.Title,
		Category:   task.Category,
		Kind:       task.Kind,
		State:      task.State,
		Version:    task.Version,
		CreatedAt:  task.CreatedAt.UTC().Format(time.RFC3339),
		Offers:     task.Offers,
		Files:      task.Files,
		Mine:       task.Mine,
		Assigned:   task.Assigned,
	}
	if withBody {
		dto.Body = task.Body
	}
	if task.Deadline != nil {
		value := task.Deadline.UTC().Format("2006-01-02")
		dto.Deadline = &value
	}
	if task.BudgetMinor != nil {
		// Money travels as a string: a JSON number would lose precision in a
		// client that parses it as a float.
		value := strconv.FormatInt(*task.BudgetMinor, 10)
		dto.BudgetMinor = &value
	}
	if task.AssigneeID != nil {
		value := strconv.FormatInt(*task.AssigneeID, 10)
		dto.AssigneeID = &value
	}
	dto.AssigneeName = task.AssigneeName
	if task.MyOfferID != nil {
		value := strconv.FormatInt(*task.MyOfferID, 10)
		dto.MyOfferID = &value
	}
	// The button writes to the other side: the doer writes to the author, the
	// author writes to the doer.
	if task.Mine {
		dto.TelegramURL = task.AssigneeTelegram
	} else {
		dto.TelegramURL = task.AuthorTelegram
	}
	return dto
}

type offerDTO struct {
	ID         string  `json:"id"`
	AuthorID   string  `json:"author_id"`
	AuthorName string  `json:"author_name"`
	PriceMinor *string `json:"price_minor,omitempty"`
	Days       *int    `json:"days,omitempty"`
	Message    string  `json:"message"`
	State      string  `json:"state"`
	CreatedAt  string  `json:"created_at"`
	TelegramURL *string `json:"telegram_url,omitempty"`
	Mine       bool    `json:"mine"`
}

func toOfferDTO(offer Offer) offerDTO {
	dto := offerDTO{
		ID:         strconv.FormatInt(offer.ID, 10),
		AuthorID:   strconv.FormatInt(offer.AuthorID, 10),
		AuthorName: offer.AuthorName,
		Days:       offer.Days,
		Message:    offer.Message,
		State:      offer.State,
		CreatedAt:  offer.CreatedAt.UTC().Format(time.RFC3339),
		TelegramURL: offer.Telegram,
		Mine:       offer.Mine,
	}
	if offer.PriceMinor != nil {
		value := strconv.FormatInt(*offer.PriceMinor, 10)
		dto.PriceMinor = &value
	}
	return dto
}

func (h *Handler) list(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	before, err := parseCursor(r.URL.Query().Get("before"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	tasks, err := h.service.List(r.Context(), user.ID, r.URL.Query().Get("kind"), r.URL.Query().Get("category"), r.URL.Query().Get("q"), before, limit+1)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var next *string
	if limit > 0 && len(tasks) > limit {
		tasks = tasks[:limit]
		value := strconv.FormatInt(tasks[limit-1].ID, 10)
		next = &value
	}
	out := make([]taskDTO, 0, len(tasks))
	for _, task := range tasks {
		out = append(out, toTaskDTO(task, false))
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"tasks": out, "next_before": next})
}

type createTaskRequest struct {
	Title    string  `json:"title"`
	Category string  `json:"category"`
	Kind     string  `json:"kind"`
	Body     string  `json:"body"`
	Deadline *string `json:"deadline"`
	Budget   *string `json:"budget_minor"`

	Portfolio *portfolioDTO `json:"portfolio"`
}

func (h *Handler) create(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	var body createTaskRequest
	if err := httpapi.DecodeJSON(w, r, &body, 32<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	key, err := httpapi.RequestKey(r, false)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	input := NewTask{RequestKey: key, Title: body.Title, Category: body.Category, Body: body.Body, Kind: body.Kind}
	if body.Portfolio != nil {
		if err := auth.CheckArtRules(user); err != nil {
			httpapi.WriteError(w, err)
			return
		}
		ref := &Portfolio{Kind: body.Portfolio.Kind}
		if rawID := body.Portfolio.PostID; rawID != "" {
			id, err := strconv.ParseInt(rawID, 10, 64)
			if err != nil || id <= 0 || strconv.FormatInt(id, 10) != rawID {
				httpapi.WriteError(w, httpapi.BadRequest("invalid_portfolio", "Некорректная ссылка на работу"))
				return
			}
			ref.PostID = &id
		}
		input.Portfolio = ref
	}
	if body.Deadline != nil && *body.Deadline != "" {
		value, err := time.Parse("2006-01-02", *body.Deadline)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_deadline", "Некорректный срок"))
			return
		}
		input.Deadline = &value
	}
	if body.Budget != nil && *body.Budget != "" {
		value, err := strconv.ParseInt(*body.Budget, 10, 64)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_budget", "Некорректный бюджет"))
			return
		}
		input.BudgetMinor = &value
	}
	task, err := h.service.Create(r.Context(), user.ID, input)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	dto := toTaskDTO(task, true)
	dto.Portfolio = toPortfolioDTO(task.Portfolio)
	httpapi.WriteJSON(w, http.StatusCreated, dto)
}

func (h *Handler) task(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	task, err := h.service.Task(r.Context(), user.ID, taskID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	dto := toTaskDTO(task, true)
	if task.Portfolio != nil && h.service.portfolioVisible != nil && auth.CheckArtRules(user) == nil {
		visible, err := h.service.portfolioVisible(r.Context(), user.ID, task.AuthorID, task.Portfolio.PostID)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		if visible {
			dto.Portfolio = toPortfolioDTO(task.Portfolio)
		}
	}
	httpapi.WriteJSON(w, http.StatusOK, dto)
}

func (h *Handler) mine(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	asDoer := r.URL.Query().Get("role") == "doer"
	tasks, err := h.service.MyTasks(r.Context(), user.ID, asDoer)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]taskDTO, 0, len(tasks))
	for _, task := range tasks {
		out = append(out, toTaskDTO(task, false))
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"tasks": out})
}

type cancelRequest struct {
	Reason string `json:"reason"`
}

func (h *Handler) cancel(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var body cancelRequest
	if err := httpapi.DecodeJSON(w, r, &body, 8<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.Cancel(r.Context(), user.ID, taskID, body.Reason); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (h *Handler) offers(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	offers, err := h.service.Offers(r.Context(), user.ID, taskID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]offerDTO, 0, len(offers))
	for _, offer := range offers {
		out = append(out, toOfferDTO(offer))
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"offers": out})
}

type offerRequest struct {
	Price   *string `json:"price_minor"`
	Days    *int    `json:"days"`
	Message string  `json:"message"`
}

func (h *Handler) offer(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var body offerRequest
	if err := httpapi.DecodeJSON(w, r, &body, 16<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	input := NewOffer{Days: body.Days, Message: body.Message}
	if body.Price != nil && *body.Price != "" {
		value, err := strconv.ParseInt(*body.Price, 10, 64)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_price", "Некорректная цена"))
			return
		}
		input.PriceMinor = &value
	}
	offer, err := h.service.Offer(r.Context(), user.ID, taskID, input)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, toOfferDTO(offer))
}

func (h *Handler) withdraw(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	if err := h.service.Withdraw(r.Context(), user.ID, taskID); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

type assignRequest struct {
	OfferID string `json:"offer_id"`
}

func (h *Handler) assign(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var body assignRequest
	if err := httpapi.DecodeJSON(w, r, &body, 4<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	offerID, err := parseID(body.OfferID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	task, err := h.service.Assign(r.Context(), user.ID, taskID, offerID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toTaskDTO(task, true))
}

func (h *Handler) submit(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	task, err := h.service.Submit(r.Context(), user.ID, taskID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toTaskDTO(task, true))
}

func (h *Handler) complete(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	task, err := h.service.Complete(r.Context(), user.ID, taskID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toTaskDTO(task, true))
}

func (h *Handler) rework(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	var body cancelRequest
	if err := httpapi.DecodeJSON(w, r, &body, 8<<10); err != nil {
		httpapi.WriteError(w, err)
		return
	}
	task, err := h.service.RequestRework(r.Context(), user.ID, taskID, body.Reason)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, toTaskDTO(task, true))
}

type fileDTO struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Mime      string `json:"mime"`
	Size      int64  `json:"size"`
	Kind      string `json:"kind"`
	CreatedAt string `json:"created_at"`
}

func (h *Handler) files(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	files, err := h.service.Files(r.Context(), user.ID, taskID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	out := make([]fileDTO, 0, len(files))
	for _, file := range files {
		out = append(out, fileDTO{
			ID: strconv.FormatInt(file.ID, 10), Name: file.Name, Mime: file.Mime,
			Size: file.Size, Kind: file.Kind, CreatedAt: file.CreatedAt,
		})
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]any{"files": out})
}

func (h *Handler) uploadFile(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	kind := r.URL.Query().Get("kind")
	key, err := httpapi.RequestKey(r, false)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	name, mime, content, err := readUpload(r)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	file, err := h.service.addFile(r.Context(), user.ID, taskID, kind, name, mime, content, key)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusCreated, fileDTO{
		ID: strconv.FormatInt(file.ID, 10), Name: file.Name, Mime: file.Mime,
		Size: file.Size, Kind: file.Kind, CreatedAt: file.CreatedAt,
	})
}
func (h *Handler) downloadFile(w http.ResponseWriter, r *http.Request) {
	user, ok := auth.UserFrom(r.Context())
	if !ok {
		httpapi.WriteError(w, httpapi.Unauthorized("Требуется вход"))
		return
	}
	taskID, err := parseID(r.PathValue("id"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	fileID, err := parseID(r.PathValue("file"))
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	file, content, err := h.service.OpenFile(r.Context(), user.ID, taskID, fileID)
	if err != nil {
		httpapi.WriteError(w, err)
		return
	}
	// Never render an uploaded file in the browser: it is a download, and the
	// declared type is not trusted to be safe.
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", "attachment; filename=\""+sanitizeFilename(file.Name)+"\"")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(content)
}

func parseID(raw string) (int64, error) {
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value <= 0 {
		return 0, httpapi.BadRequest("invalid_id", "Некорректный ID")
	}
	return value, nil
}

func parseCursor(raw string) (int64, error) {
	if raw == "" {
		return 0, nil
	}
	return parseID(raw)
}

// sanitizeFilename keeps the header safe: quotes and control characters in a
// name would otherwise break out of the Content-Disposition value.
func sanitizeFilename(name string) string {
	out := make([]rune, 0, len(name))
	for _, r := range name {
		if r < 32 || r == '"' || r == '\\' || r == 127 {
			continue
		}
		out = append(out, r)
	}
	if len(out) == 0 {
		return "file"
	}
	return string(out)
}
