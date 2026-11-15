package worker

import (
	"strings"

	"github.com/srunal/srunal-go/internal/config"
)

// Pass only runtime settings and the selected model credential. In particular,
// the document agent must not inherit DATABASE_URL, TOKEN_PEPPER, bot tokens,
// deployment credentials or unrelated cloud/provider keys from the API.
// This reduces accidental exposure; it is not an OS/filesystem sandbox.
func agentEnvironment(cfg config.WorkerConfig, inherited []string) []string {
	allowed := map[string]bool{}
	for _, key := range []string{"PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC", "HOME", "USERPROFILE", "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "TZ", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS"} {
		allowed[key] = true
	}
	for _, key := range apiKeyEnvNames(cfg) {
		allowed[strings.ToUpper(key)] = true
	}
	result := make([]string, 0, len(allowed)+4)
	for _, entry := range inherited {
		key, _, ok := strings.Cut(entry, "=")
		if ok && allowed[strings.ToUpper(key)] {
			result = append(result, entry)
		}
	}
	result = append(result, "NO_COLOR=1", "CLINE_NO_AUTO_UPDATE=1", "NPM_CONFIG_UPDATE_NOTIFIER=false", "NODE_OPTIONS=--max-old-space-size=512")
	if cfg.GeneratorAPIKey != "" {
		for _, key := range apiKeyEnvNames(cfg) {
			result = append(result, key+"="+cfg.GeneratorAPIKey)
		}
	}
	return result
}
