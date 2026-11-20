package vision

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

func testImage(t *testing.T, width, height int) []byte {
	t.Helper()
	var out bytes.Buffer
	if err := png.Encode(&out, image.NewRGBA(image.Rect(0, 0, width, height))); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestVisionRejectsOversizedImageBeforeNetwork(t *testing.T) {
	_, err := NewClient("", "test-only-secret", "").Extract(context.Background(), testImage(t, 8193, 1), "image/png", "JSON")
	if !errors.Is(err, ErrUnreadable) {
		t.Fatal("oversized image accepted")
	}
}

func TestVisionRequestAndPrivateFailures(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/chat/completions" || r.Header.Get("Authorization") != "Bearer test-only-secret" {
			t.Error("wrong provider request")
		}
		var body struct {
			Model    string `json:"model"`
			Thinking struct {
				Type string `json:"type"`
			} `json:"thinking"`
			ResponseFormat struct {
				Type string `json:"type"`
			} `json:"response_format"`
			Messages []json.RawMessage `json:"messages"`
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != "deepseek-flash" || body.Thinking.Type != "disabled" || body.ResponseFormat.Type != "json_object" || len(body.Messages) != 2 {
			t.Error("wrong model or thinking enabled")
		}
		if calls == 2 {
			w.WriteHeader(400)
			w.Write([]byte("test-only-secret private image text"))
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": "{\"items\":[]}"}, "finish_reason": "stop"}}})
	}))
	defer server.Close()
	client := NewClient(server.URL, "test-only-secret", "")
	result, err := client.Extract(context.Background(), testImage(t, 2, 2), "image/png", "Return JSON items")
	if err != nil || string(result) != "{\"items\":[]}" {
		t.Fatalf("read: %s %v", result, err)
	}
	_, err = client.Extract(context.Background(), testImage(t, 2, 2), "image/png", "Return JSON items")
	if !errors.Is(err, ErrUnreadable) || strings.Contains(err.Error(), "secret") || strings.Contains(err.Error(), "private") {
		t.Fatal("provider error leaked private data")
	}
}

func TestVisionLimitsAndRedirects(t *testing.T) {
	if _, err := NewClient("", "", "").Extract(context.Background(), testImage(t, 2, 2), "image/png", ""); !errors.Is(err, ErrUnavailable) {
		t.Fatal("missing key accepted")
	}
	for _, target := range []string{"http://example.com", "https://user:pass@example.com", "https://example.com?token=x"} {
		if NewClient(target, "x", "").Configured() {
			t.Fatal("unsafe endpoint accepted")
		}
	}
	reached := false
	destination := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))
	defer destination.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, destination.URL, 307) }))
	defer source.Close()
	c := NewClient(source.URL, "test-only-secret", "")
	if _, err := c.Extract(context.Background(), testImage(t, 2, 2), "image/png", ""); !errors.Is(err, ErrUnreadable) || reached {
		t.Fatal("redirect followed")
	}
	for i := 0; i < cap(c.slots); i++ {
		c.slots <- struct{}{}
	}
	if _, err := c.Extract(context.Background(), testImage(t, 2, 2), "image/png", ""); !errors.Is(err, ErrBusy) {
		t.Fatal("unbounded parallel inference")
	}
	if _, err := c.Extract(context.Background(), testImage(t, 2, 2), "image/svg+xml", ""); !errors.Is(err, ErrUnreadable) {
		t.Fatal("unsafe image accepted")
	}
}

func TestVisionRejectsBrokenAndTruncatedJSON(t *testing.T) {
	for _, sample := range []struct{ content, finish string }{{"", "stop"}, {"[]", "stop"}, {"{broken}", "stop"}, {"{}", "length"}} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": sample.content}, "finish_reason": sample.finish}}})
		}))
		_, err := NewClient(server.URL, "x", "").Extract(context.Background(), testImage(t, 2, 2), "image/png", "")
		server.Close()
		if !errors.Is(err, ErrUnreadable) {
			t.Fatal("invalid model output accepted")
		}
	}
}

func TestCompleteStorySendsOnlyText(t *testing.T) {
	const action = "Бросаю камешек во двор."
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			MaxTokens int                 `json:"max_tokens"`
			Messages  []map[string]string `json:"messages"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Error(err)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		if body.MaxTokens != 1200 || len(body.Messages) != 2 || body.Messages[0]["role"] != "system" || body.Messages[0]["content"] != "Answer with a JSON object." || body.Messages[1]["role"] != "user" || body.Messages[1]["content"] != action {
			t.Error("expected a bounded request with two text-only messages")
		}
		json.NewEncoder(w).Encode(map[string]any{"choices": []any{map[string]any{"message": map[string]string{"content": `{"text":"Заражённые идут на звук.","memory":"Камешек во дворе."}`}, "finish_reason": "stop"}}})
	}))
	defer server.Close()
	client := NewClient(server.URL, "test-only-secret", "")
	result, err := client.CompleteStory(context.Background(), "Answer with a JSON object.", action)
	if err != nil || string(result) != `{"text":"Заражённые идут на звук.","memory":"Камешек во дворе."}` {
		t.Fatalf("complete story: %s %v", result, err)
	}
}

func TestLocalStoryRequiresLoopbackAndModel(t *testing.T) {
	for _, endpoint := range []string{"", "http://localhost:8088/v1", "http://192.0.2.1/v1", "https://example.com/v1", "http://user:pass@127.0.0.1/v1", "http://127.0.0.1/v1?forward=1"} {
		if NewLocalStoryClient(endpoint, "", "qwen").Configured() {
			t.Errorf("accepted invalid local endpoint %q", endpoint)
		}
	}
	for _, endpoint := range []string{"http://127.0.0.1:8088/v1", "http://[::1]:8088/v1"} {
		if !NewLocalStoryClient(endpoint, "", "qwen").Local() || NewLocalStoryClient(endpoint, "", " ").Configured() {
			t.Errorf("wrong local capability for %q", endpoint)
		}
	}
}

func TestCompleteLocalStoryUsesOpenAIFormat(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" || r.Header.Get("Authorization") != "Bearer test-local-key" {
			t.Error("wrong local provider request")
		}
		var body struct {
			Model          string          `json:"model"`
			Thinking       json.RawMessage `json:"thinking"`
			ResponseFormat struct {
				Type       string `json:"type"`
				JSONSchema struct {
					Name   string `json:"name"`
					Strict bool   `json:"strict"`
					Schema struct {
						Required []string `json:"required"`
					} `json:"schema"`
				} `json:"json_schema"`
			} `json:"response_format"`
		}
		if json.NewDecoder(r.Body).Decode(&body) != nil || body.Model != "qwen" || body.Thinking != nil || body.ResponseFormat.Type != "json_schema" {
			t.Error("expected local model and a JSON schema without the DeepSeek thinking field")
		}
		schema := body.ResponseFormat.JSONSchema
		if schema.Name != "story_turn" || !schema.Strict || !slices.Equal(schema.Schema.Required, []string{"text", "memory"}) {
			t.Error("expected a strict story schema with required text and memory")
		}
		w.Write([]byte(`{"choices":[{"message":{"content":"{\"text\":\"You listen to the rocks.\",\"memory\":\"recap\"}"},"finish_reason":"stop"}]}`))
	}))
	defer server.Close()
	client := NewLocalStoryClient(server.URL+"/v1/", "test-local-key", "qwen")
	result, err := client.CompleteStory(context.Background(), "Return JSON", "Look around")
	if err != nil || string(result) != `{"text":"You listen to the rocks.","memory":"recap"}` {
		t.Fatalf("complete local story: %s %v", result, err)
	}
}
