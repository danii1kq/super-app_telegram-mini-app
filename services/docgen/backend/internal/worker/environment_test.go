package worker

import (
	"strings"
	"testing"

	"github.com/srunal/srunal-go/internal/config"
)

func TestAgentEnvironmentExcludesServiceSecrets(t *testing.T) {
	cfg := config.WorkerConfig{GeneratorProvider: "opencode-go", GeneratorAPIKey: "selected-test-key"}
	env := agentEnvironment(cfg, []string{
		"PATH=/usr/bin", "SystemRoot=C:/Windows", "LANG=ru_RU.UTF-8",
		"DATABASE_URL=private-db", "TOKEN_PEPPER=private-pepper", "TELEGRAM_BOT_TOKEN=private-bot",
		"GENERATOR_API_KEY=private-generic", "AWS_SECRET_ACCESS_KEY=private-cloud",
		"OPENAI_API_KEY=private-other-provider", "OPENCODE_API_KEY=old-selected-key",
		"NODE_OPTIONS=--require=untrusted-bootstrap.js",
	})
	joined := strings.Join(env, "\n")
	for _, secret := range []string{"private-db", "private-pepper", "private-bot", "private-generic", "private-cloud", "private-other-provider", "untrusted-bootstrap.js"} {
		if strings.Contains(joined, secret) {
			t.Fatalf("service secret leaked into agent environment: %s", secret)
		}
	}
	for _, needed := range []string{"PATH=/usr/bin", "SystemRoot=C:/Windows", "OPENCODE_API_KEY=selected-test-key", "CLINE_NO_AUTO_UPDATE=1", "NODE_OPTIONS=--max-old-space-size=512"} {
		if !strings.Contains(joined, needed) {
			t.Fatalf("runtime setting missing: %s", needed)
		}
	}
}
