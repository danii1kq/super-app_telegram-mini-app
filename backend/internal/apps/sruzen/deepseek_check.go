package sruzen

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
)

func (h *Handler) deepSeekStatus(w http.ResponseWriter, _ *http.Request) {
	options := h.service.options
	httpapi.WriteJSON(w, http.StatusOK, struct {
		KeyConfigured bool   `json:"key_configured"`
		CheckEnabled  bool   `json:"check_enabled"`
		Model         string `json:"model"`
	}{
		KeyConfigured: strings.TrimSpace(options.OpenCodeAPIKey) != "",
		CheckEnabled:  options.AdminPreview && options.DeepSeekCheckApproved,
		Model:         OpenCodeDeepSeekModel,
	})
}

func (h *Handler) deepSeekCheck(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Language string `json:"language"`
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 512))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&body); err != nil || decoder.Decode(new(json.RawMessage)) != io.EOF {
		writeZenError(w, httpapi.BadRequest("invalid_json", "Некорректное тело запроса"))
		return
	}
	sample := deepSeekSample(body.Language)
	if sample == "" {
		writeZenError(w, httpapi.BadRequest("zen_invalid_language", "Доступны ru, kk или en"))
		return
	}
	answer, err := h.service.checkDeepSeek(r.Context(), body.Language, sample)
	if err != nil {
		writeZenError(w, err)
		return
	}
	httpapi.WriteJSON(w, http.StatusOK, map[string]string{
		"answer": answer, "model": OpenCodeDeepSeekModel, "reasoning_effort": "low",
	})
}

// Only the requested language selects text. This route never reads a chat,
// session history or memory and never forwards caller-supplied prose.
func deepSeekSample(language string) string {
	switch language {
	case "ru":
		return "Мне сложно начать готовиться к вымышленной презентации. Помоги выбрать один небольшой шаг."
	case "kk":
		return "Ойдан шығарылған таныстырылымға дайындықты бастау қиын. Бір шағын қадам таңдауға көмектес."
	case "en":
		return "I'm having trouble getting started on a fictional presentation. Help me pick one small step."
	default:
		return ""
	}
}

func (s *Service) checkDeepSeek(ctx context.Context, language, sample string) (string, error) {
	if !s.options.AdminPreview {
		return "", checkError(http.StatusServiceUnavailable, "zen_deepseek_disabled", "Проверка DeepSeek отключена")
	}
	if strings.TrimSpace(s.options.OpenCodeAPIKey) == "" {
		return "", checkError(http.StatusServiceUnavailable, "zen_deepseek_key_missing", "Ключ OpenCode отсутствует")
	}
	if !s.options.DeepSeekCheckApproved {
		return "", checkError(http.StatusServiceUnavailable, "zen_deepseek_disabled", "Внешняя проверка DeepSeek пока отключена")
	}
	provider, err := NewOpenCodeProvider(s.options.OpenCodeBaseURL, s.options.OpenCodeAPIKey, OpenCodeDeepSeekModel)
	if err != nil {
		return "", checkError(http.StatusServiceUnavailable, "zen_deepseek_config", "Проверьте настройки OpenCode")
	}
	select {
	case <-ctx.Done():
		return "", ctx.Err()
	case s.deepSeekSlot <- struct{}{}:
		defer func() { <-s.deepSeekSlot }()
	default:
		return "", checkError(http.StatusConflict, "zen_deepseek_busy", "Проверка DeepSeek уже выполняется")
	}
	reserved, err := s.reserveDeepSeekCheck(ctx)
	if err != nil {
		return "", err
	}
	if !reserved {
		return "", checkError(http.StatusTooManyRequests, "zen_deepseek_daily_limit", "Дневной лимит проверок DeepSeek исчерпан")
	}
	answer, err := provider.CheckDeepSeek(ctx, buildPrompt(language, sample, nil))
	if err != nil {
		var apiError *httpapi.Error
		if errors.As(err, &apiError) {
			slog.InfoContext(ctx, "sruzen deepseek check rejected", "code", apiError.Code)
		}
	}
	return answer, err
}

func (s *Service) reserveDeepSeekCheck(ctx context.Context) (bool, error) {
	tag, err := s.pool.Exec(ctx, `INSERT INTO sruzen_deepseek_checks (day_utc, calls)
	  VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date, 1)
	  ON CONFLICT (singleton) DO UPDATE SET day_utc=excluded.day_utc,
	    calls=CASE WHEN sruzen_deepseek_checks.day_utc=excluded.day_utc THEN sruzen_deepseek_checks.calls+1 ELSE 1 END
	  WHERE sruzen_deepseek_checks.day_utc<excluded.day_utc
	     OR (sruzen_deepseek_checks.day_utc=excluded.day_utc AND sruzen_deepseek_checks.calls<20)`)
	return tag.RowsAffected() == 1, err
}

func checkError(status int, code, message string) *httpapi.Error {
	return &httpapi.Error{Status: status, Code: code, Message: message}
}
