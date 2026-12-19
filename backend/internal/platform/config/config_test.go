package config

import "testing"

func TestWorkerAndMigrationsDoNotRequireContentKeys(t *testing.T) {
	t.Setenv("SRUNAL_DATABASE_URL", "postgres://localhost/test")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "")
	t.Setenv("SRUNAL_CONTENT_KEY", "")
	t.Setenv("SRUNAL_HMAC_INDEX_KEY", "")
	t.Setenv("SRUNAL_IDENTITY_KEY", "identity")
	t.Setenv("SRUNAL_DELIVERY_KEY", "delivery")
	cfg, err := LoadWorker()
	if err != nil || cfg.ContentKey != "" || cfg.HMACIndexKey != "" {
		t.Fatal("worker requires unrelated keys", err)
	}
	if _, err = Load(); err == nil {
		t.Fatal("API accepted missing keys")
	}
	t.Setenv("SRUNAL_IDENTITY_KEY", "")
	t.Setenv("SRUNAL_DELIVERY_KEY", "")
	if _, err = LoadDatabase(); err != nil {
		t.Fatal("migration requires encryption keys", err)
	}
	if _, err = LoadWorker(); err == nil {
		t.Fatal("worker accepted missing identity and delivery keys")
	}
}

func TestZenDefaultsAndTestAdapterGuard(t *testing.T) {
	t.Setenv("SRUNAL_DATABASE_URL", "postgres://localhost/test")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "true")
	t.Setenv("SRUNAL_ZEN_GENERATION_ENABLED", "")
	t.Setenv("SRUNAL_ZEN_PROVIDER_APPROVED", "")
	t.Setenv("SRUNAL_ZEN_BEAM_APPROVED", "")
	t.Setenv("SRUNAL_ZEN_ADMIN_PREVIEW", "")
	t.Setenv("SRUNAL_ZEN_DEEPSEEK_CHECK_APPROVED", "")
	t.Setenv("SRUNAL_ZEN_TEST_ADAPTER", "")
	t.Setenv("OPENCODE_BASE_URL", "")
	t.Setenv("OPENCODE_MODEL", "")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ZenGenerationEnabled || cfg.ZenProviderApproved || cfg.ZenBeamApproved || cfg.ZenAdminPreview ||
		cfg.ZenDeepSeekCheckApproved || cfg.ZenTestAdapter || cfg.ZenOpenCodeBaseURL != "https://opencode.ai/inference/go/openai/v1" || cfg.ZenModel != "deepseek-v4.1-flash" {
		t.Fatal("unexpected Zen defaults")
	}
	t.Setenv("SRUNAL_ZEN_TEST_ADAPTER", "true")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "false")
	if _, err := Load(); err == nil {
		t.Fatal("test adapter allowed outside insecure development")
	}
}

func TestZenProviderConfiguration(t *testing.T) {
	t.Setenv("SRUNAL_DATABASE_URL", "postgres://localhost/test")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "true")
	t.Setenv("OPENCODE_API_KEY", "synthetic-key")
	t.Setenv("SRUNAL_ZEN_OPENCODE_API_KEY", "unused-test-key")
	t.Setenv("OPENCODE_MODEL", "beam-free")
	t.Setenv("SRUNAL_ZEN_PROVIDER_APPROVED", "true")
	t.Setenv("SRUNAL_ZEN_BEAM_APPROVED", "false")
	t.Setenv("SRUNAL_ZEN_ADMIN_PREVIEW", "true")
	t.Setenv("SRUNAL_ZEN_DEEPSEEK_CHECK_APPROVED", "true")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ZenOpenCodeAPIKey != "synthetic-key" || cfg.ZenModel != "beam-free" ||
		!cfg.ZenProviderApproved || cfg.ZenBeamApproved || !cfg.ZenAdminPreview || !cfg.ZenDeepSeekCheckApproved {
		t.Fatal("unexpected Zen configuration")
	}
}

func TestPublicURLRequiresHTTPS(t *testing.T) {
	t.Setenv("SRUNAL_DATABASE_URL", "postgres://localhost/test")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "true")
	t.Setenv("SRUNAL_PUBLIC_URL", "")
	t.Setenv("SRUNAL_FORUMST_ENABLED", "")
	t.Setenv("SRUNAL_FORUMST_URL", "")
	t.Setenv("SRUNAL_FORUMST_BOT_SECRET", "")
	for _, address := range []string{"https://srunal.example/", "http://srunal.example", "https://user:secret@srunal.example", "https://srunal.example/#bad"} {
		t.Setenv("SRUNAL_PUBLIC_URL", address)
		_, err := Load()
		if (address == "https://srunal.example/") != (err == nil) {
			t.Fatalf("URL validation: %q: %v", address, err)
		}
	}
}

func TestForumstConfigValidation(t *testing.T) {
	t.Setenv("SRUNAL_DATABASE_URL", "postgres://localhost/test")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "true")
	t.Setenv("SRUNAL_FORUMST_ENABLED", "1")
	t.Setenv("SRUNAL_FORUMST_URL", "")
	t.Setenv("SRUNAL_FORUMST_BOT_SECRET", "")
	if _, err := Load(); err == nil {
		t.Fatal("enabled FORUMST integration accepted missing URL and secret")
	}
	t.Setenv("SRUNAL_FORUMST_URL", "http://forumst:3000")
	if _, err := Load(); err == nil {
		t.Fatal("enabled FORUMST integration accepted missing secret")
	}
	t.Setenv("SRUNAL_FORUMST_BOT_SECRET", "shared-secret")
	for _, address := range []string{"ftp://forumst:3000", "http://user:secret@forumst:3000", "forumst:3000"} {
		t.Setenv("SRUNAL_FORUMST_URL", address)
		if _, err := Load(); err == nil {
			t.Fatalf("FORUMST URL accepted invalid address %q", address)
		}
	}
	t.Setenv("SRUNAL_FORUMST_URL", "http://forumst:3000")
	cfg, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.ForumstEnabled || cfg.ForumstURL != "http://forumst:3000" || cfg.ForumstBotSecret != "shared-secret" {
		t.Fatal("unexpected FORUMST configuration")
	}
}
