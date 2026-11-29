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
	t.Setenv("SRUNAL_ZEN_TEST_ADAPTER", "")
	t.Setenv("SRUNAL_ZEN_OPENCODE_BASE_URL", "")
	t.Setenv("SRUNAL_ZEN_MODEL", "")
	cfg, err := Load()
	if err != nil || cfg.ZenGenerationEnabled || cfg.ZenTestAdapter || cfg.ZenOpenCodeBaseURL != "https://opencode.ai/inference/openai/v1" || cfg.ZenModel != "hungerg-free" {
		t.Fatalf("unexpected Zen defaults: %+v, %v", cfg, err)
	}
	t.Setenv("SRUNAL_ZEN_TEST_ADAPTER", "true")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "false")
	if _, err := Load(); err == nil {
		t.Fatal("test adapter allowed outside insecure development")
	}
}

func TestPublicURLRequiresHTTPS(t *testing.T) {
	t.Setenv("SRUNAL_DATABASE_URL", "postgres://localhost/test")
	t.Setenv("SRUNAL_DEV_INSECURE_KEYS", "true")
	for _, address := range []string{"https://srunal.example/", "http://srunal.example", "https://user:secret@srunal.example", "https://srunal.example/#bad"} {
		t.Setenv("SRUNAL_PUBLIC_URL", address)
		_, err := Load()
		if (address == "https://srunal.example/") != (err == nil) {
			t.Fatalf("URL validation: %q: %v", address, err)
		}
	}
}
