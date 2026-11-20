package story

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPromptIncludesMemoryAndBoundedRecentMessages(t *testing.T) {
	const action = "Кидаю камень в сторону гаражей, чтобы отвлечь заражённых"
	const facts = "The player already promised to return to the roof."
	campaign := campaigns["last-frequency"]
	save := run{Memory: facts, Messages: []Message{campaign.first("ru")}}
	for range 4 {
		save.Messages = append(save.Messages, Message{Role: "player", Text: "Проверяю лестницу"}, Message{Role: "story", Text: "На площадке тихо"})
	}
	system, user := campaign.prompt(save, action, "ru")
	var input struct {
		Memory string
		Recent []Message
		Action string
	}
	if err := json.Unmarshal([]byte(user), &input); err != nil {
		t.Fatal(err)
	}
	if input.Action != action || input.Memory != facts || len(input.Recent) != 6 || input.Recent[0].Role != "player" {
		t.Fatalf("unexpected prompt data: %+v", input)
	}
	if strings.Contains(system, action) || !strings.Contains(system, "Matching effect: radio.") {
		t.Fatal("action must stay separate from the narrator rules")
	}
}

func TestReadTurnProtectsContinuityAndFiltersEffects(t *testing.T) {
	campaign := campaigns["last-frequency"]
	const text = "Камень с грохотом падает за гаражами. Двое заражённых уходят на звук."
	const memory = "Both infected moved behind the garages. The entrance is clear."
	for _, effect := range []string{"system", "radio"} {
		encoded, err := json.Marshal(map[string]string{"text": text, "memory": memory, "effect": effect})
		if err != nil {
			t.Fatal(err)
		}
		scene, facts, err := campaign.readTurn(encoded)
		if err != nil {
			t.Fatal(err)
		}
		wantEffect := ""
		if effect == "radio" {
			wantEffect = effect
		}
		if scene.Role != "story" || scene.Text != text || scene.Effect != wantEffect || facts != memory {
			t.Fatalf("unexpected scene: %+v, memory %q", scene, facts)
		}
	}
	if _, _, err := campaign.readTurn(json.RawMessage(`{"text":"Сцена без памяти"}`)); err == nil {
		t.Fatal("accepted a turn without continuity notes")
	}
}
