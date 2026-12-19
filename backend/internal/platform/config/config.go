// Package config reads the process configuration from the environment.
//
// Secrets never live in the repository: production supplies them through the
// environment or mounted secret files, development uses a local .env that is
// git-ignored.
package config

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"net/url"
	"os"
	"strconv"
	"time"
)

type Config struct {
	// HTTP
	Addr         string
	TrustProxyIP bool // Caddy overwrites X-Real-IP and the API is private.

	// PostgreSQL
	DatabaseURL    string
	ZenDatabaseURL string

	// Telegram
	BotToken         string
	BotUsername      string
	WebhookSecret    string
	AllowedBotID     int64
	InitDataMaxAge   time.Duration
	SessionTTL       time.Duration
	MiniAppShortName string
	PublicURL        string

	// WebDir is the built SPA bundle. Empty means the API serves only JSON,
	// which is what a local dev run wants: Vite serves the front end there.
	WebDir           string
	FarmStarsEnabled bool

	// Existing services SruNal adapts to.
	DocAPIURL   string
	DocAPIToken string
	DayAPIURL   string
	DayAPIToken string

	// Optional FORUMST bot confirmation integration over the private Docker network.
	ForumstEnabled   bool
	ForumstURL       string
	ForumstBotSecret string

	// Image imports use a dedicated DeepSeek credential, never a frontend key.
	DeepSeekBaseURL   string
	DeepSeekAPIKey    string
	DayDeepSeekAPIKey string
	DeepSeekModel     string
	WeatherAPIKey     string

	// SruZen generation is opt-in. The test adapter is restricted to the same
	// explicitly insecure development mode as ephemeral keys.
	ZenGenerationEnabled     bool
	ZenProviderApproved      bool
	ZenBeamApproved          bool
	ZenAdminPreview          bool
	ZenDeepSeekCheckApproved bool
	ZenTestAdapter           bool
	ZenOpenCodeAPIKey        string
	ZenOpenCodeBaseURL       string
	ZenModel                 string

	// Cryptography: base64-encoded 32-byte keys. Empty in development means
	// the process refuses to start unless DevInsecureKeys is set.
	ContentKey      string
	IdentityKey     string
	DeliveryKey     string
	HMACIndexKey    string
	DevInsecureKeys bool
}

func Load() (Config, error) {
	return load(false)
}

func LoadWorker() (Config, error) { return load(true) }

func LoadDatabase() (Config, error) {
	dsn := env("SRUNAL_DATABASE_URL", "")
	if dsn == "" {
		return Config{}, fmt.Errorf("SRUNAL_DATABASE_URL is required")
	}
	return Config{DatabaseURL: dsn}, nil
}

func load(worker bool) (Config, error) {
	cfg := Config{
		Addr:                     env("SRUNAL_ADDR", ":8080"),
		TrustProxyIP:             envBool("SRUNAL_TRUST_PROXY_IP", false),
		DatabaseURL:              env("SRUNAL_DATABASE_URL", ""),
		ZenDatabaseURL:           env("SRUNAL_ZEN_DATABASE_URL", ""),
		BotToken:                 env("SRUNAL_BOT_TOKEN", ""),
		BotUsername:              env("SRUNAL_BOT_USERNAME", ""),
		WebhookSecret:            env("SRUNAL_WEBHOOK_SECRET", ""),
		AllowedBotID:             envInt("SRUNAL_BOT_ID", 0),
		InitDataMaxAge:           envDuration("SRUNAL_INITDATA_MAX_AGE", 24*time.Hour),
		SessionTTL:               envDuration("SRUNAL_SESSION_TTL", 30*24*time.Hour),
		MiniAppShortName:         env("SRUNAL_MINIAPP_NAME", ""),
		PublicURL:                env("SRUNAL_PUBLIC_URL", ""),
		WebDir:                   env("SRUNAL_WEB_DIR", ""),
		FarmStarsEnabled:         envBool("SRUNAL_FARM_STARS_ENABLED", false),
		DocAPIURL:                env("SRUNAL_DOC_API_URL", ""),
		DocAPIToken:              env("SRUNAL_DOC_API_TOKEN", ""),
		DayAPIURL:                env("SRUNAL_DAY_API_URL", ""),
		DayAPIToken:              env("SRUNAL_DAY_API_TOKEN", ""),
		ForumstEnabled:           envBool("SRUNAL_FORUMST_ENABLED", false),
		ForumstURL:               env("SRUNAL_FORUMST_URL", ""),
		ForumstBotSecret:         env("SRUNAL_FORUMST_BOT_SECRET", ""),
		DeepSeekBaseURL:          env("SRUNAL_DEEPSEEK_BASE_URL", "https://api.deepseek.com"),
		DeepSeekAPIKey:           env("SRUNAL_DEEPSEEK_API_KEY", ""),
		DayDeepSeekAPIKey:        env("SRUNAL_DAY_DEEPSEEK_API_KEY", env("SRUNAL_DEEPSEEK_API_KEY", "")),
		DeepSeekModel:            env("SRUNAL_DEEPSEEK_MODEL", "deepseek-flash"),
		WeatherAPIKey:            env("SRUNAL_WEATHER_API_KEY", ""),
		ZenGenerationEnabled:     envBool("SRUNAL_ZEN_GENERATION_ENABLED", false),
		ZenProviderApproved:      envBool("SRUNAL_ZEN_PROVIDER_APPROVED", false),
		ZenBeamApproved:          envBool("SRUNAL_ZEN_BEAM_APPROVED", false),
		ZenAdminPreview:          envBool("SRUNAL_ZEN_ADMIN_PREVIEW", false),
		ZenDeepSeekCheckApproved: envBool("SRUNAL_ZEN_DEEPSEEK_CHECK_APPROVED", false),
		ZenTestAdapter:           envBool("SRUNAL_ZEN_TEST_ADAPTER", false),
		ZenOpenCodeAPIKey:        env("OPENCODE_API_KEY", env("SRUNAL_ZEN_OPENCODE_API_KEY", "")),
		ZenOpenCodeBaseURL:       env("OPENCODE_BASE_URL", "https://opencode.ai/inference/go/openai/v1"),
		ZenModel:                 env("OPENCODE_MODEL", "deepseek-v4.1-flash"),
		ContentKey:               env("SRUNAL_CONTENT_KEY", ""),
		IdentityKey:              env("SRUNAL_IDENTITY_KEY", ""),
		DeliveryKey:              env("SRUNAL_DELIVERY_KEY", ""),
		HMACIndexKey:             env("SRUNAL_HMAC_INDEX_KEY", ""),
		DevInsecureKeys:          envBool("SRUNAL_DEV_INSECURE_KEYS", false),
	}

	if cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("SRUNAL_DATABASE_URL is required")
	}
	if cfg.ZenTestAdapter && !cfg.DevInsecureKeys {
		return Config{}, fmt.Errorf("SRUNAL_ZEN_TEST_ADAPTER requires SRUNAL_DEV_INSECURE_KEYS=1")
	}
	if cfg.PublicURL != "" {
		address, err := url.Parse(cfg.PublicURL)
		if err != nil || address.Scheme != "https" || address.Hostname() == "" || address.User != nil || address.Fragment != "" {
			return Config{}, fmt.Errorf("SRUNAL_PUBLIC_URL must be an HTTPS URL without credentials or fragment")
		}
	}
	if cfg.ForumstEnabled {
		address, err := url.Parse(cfg.ForumstURL)
		if err != nil || (address.Scheme != "http" && address.Scheme != "https") || address.Host == "" || address.User != nil {
			return Config{}, fmt.Errorf("SRUNAL_FORUMST_URL must be an http(s) URL when SRUNAL_FORUMST_ENABLED=1")
		}
		if cfg.ForumstBotSecret == "" {
			return Config{}, fmt.Errorf("SRUNAL_FORUMST_BOT_SECRET is required when SRUNAL_FORUMST_ENABLED=1")
		}
	}

	if cfg.DevInsecureKeys {
		// Local development without a secret store: generate ephemeral keys so the
		// process starts. They are lost on restart, which is the point: nothing
		// encrypted in a dev database survives a restart, and no key ever lands
		// in the repository.
		for name, target := range map[string]*string{
			"SRUNAL_CONTENT_KEY":    &cfg.ContentKey,
			"SRUNAL_IDENTITY_KEY":   &cfg.IdentityKey,
			"SRUNAL_DELIVERY_KEY":   &cfg.DeliveryKey,
			"SRUNAL_HMAC_INDEX_KEY": &cfg.HMACIndexKey,
		} {
			if *target == "" {
				key, err := devKey()
				if err != nil {
					return Config{}, fmt.Errorf("generate %s: %w", name, err)
				}
				*target = key
			}
		}
	}

	if !worker && cfg.ContentKey == "" {
		return Config{}, fmt.Errorf("SRUNAL_CONTENT_KEY is required (or set SRUNAL_DEV_INSECURE_KEYS=1 for local development)")
	}
	if !worker && cfg.HMACIndexKey == "" {
		return Config{}, fmt.Errorf("SRUNAL_HMAC_INDEX_KEY is required (or set SRUNAL_DEV_INSECURE_KEYS=1 for local development)")
	}
	if cfg.IdentityKey == "" {
		return Config{}, fmt.Errorf("SRUNAL_IDENTITY_KEY is required")
	}
	if cfg.DeliveryKey == "" {
		return Config{}, fmt.Errorf("SRUNAL_DELIVERY_KEY is required")
	}
	return cfg, nil
}

// devKey returns a base64-encoded 32-byte key for local development only.
//
// Deterministic on purpose: a random key per process would make everything
// encrypted in the dev database unreadable after a restart. This value is public
// and must never be used outside SRUNAL_DEV_INSECURE_KEYS=1.
func devKey() (string, error) {
	sum := sha256.Sum256([]byte("srunal-dev-insecure-key"))
	return base64.StdEncoding.EncodeToString(sum[:]), nil
}

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func envInt(key string, fallback int64) int64 {
	raw := os.Getenv(key)
	if raw == "" {
		return fallback
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return fallback
	}
	return value
}

func envBool(key string, fallback bool) bool {
	raw := os.Getenv(key)
	if raw == "" {
		return fallback
	}
	value, err := strconv.ParseBool(raw)
	if err != nil {
		return fallback
	}
	return value
}

func envDuration(key string, fallback time.Duration) time.Duration {
	raw := os.Getenv(key)
	if raw == "" {
		return fallback
	}
	value, err := time.ParseDuration(raw)
	if err != nil {
		return fallback
	}
	return value
}
