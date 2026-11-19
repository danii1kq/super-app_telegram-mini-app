package app

import (
	"io/fs"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// Serve only variants of existing Vite assets, with the original MIME type.
func serveEncodedAsset(w http.ResponseWriter, r *http.Request, original string, info fs.FileInfo) bool {
	ext := filepath.Ext(original)
	if ext != ".js" && ext != ".css" {
		return false
	}
	w.Header().Add("Vary", "Accept-Encoding")
	weights := encodingWeights(strings.Join(r.Header.Values("Accept-Encoding"), ","))
	identity, explicit := weights["identity"]
	if !explicit {
		if wildcard, present := weights["*"]; !present || wildcard != 0 {
			identity = 1
		}
	}
	best := float64(0)
	if explicit {
		best = identity
	}
	var selected, suffix string
	for _, candidate := range []struct{ name, suffix string }{{"br", ".br"}, {"gzip", ".gz"}} {
		weight, present := weights[candidate.name]
		if !present {
			weight = weights["*"]
		}
		if weight <= 0 || weight < best || (weight == best && selected != "") {
			continue
		}
		variant, err := os.Stat(original + candidate.suffix)
		if err == nil && variant.Mode().IsRegular() {
			selected, suffix, best = candidate.name, candidate.suffix, weight
		}
	}
	if selected != "" {
		file, err := os.Open(original + suffix)
		if err == nil {
			defer file.Close()
			w.Header().Set("Content-Type", mime.TypeByExtension(ext))
			w.Header().Set("Content-Encoding", selected)
			http.ServeContent(w, r, filepath.Base(original), info.ModTime(), file)
			return true
		}
	}
	// Caddy can still supply its dynamic zstd encoding for the original.
	zstd, specified := weights["zstd"]
	if !specified {
		zstd = weights["*"]
	}
	if identity == 0 && zstd == 0 {
		w.Header().Set("Cache-Control", "no-cache")
		http.Error(w, "No acceptable encoding", http.StatusNotAcceptable)
		return true
	}
	return false
}

func encodingWeights(header string) map[string]float64 {
	weights := make(map[string]float64)
	for _, value := range strings.Split(header, ",") {
		encoding, attributes, _ := strings.Cut(value, ";")
		encoding = strings.ToLower(strings.TrimSpace(encoding))
		if encoding == "" {
			continue
		}
		weight := float64(1)
		if attributes != "" {
			key, raw, ok := strings.Cut(strings.TrimSpace(attributes), "=")
			q, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
			if ok && strings.EqualFold(strings.TrimSpace(key), "q") && err == nil && q >= 0 && q <= 1 {
				weight = q
			} else {
				weight = 0
			}
		}
		weights[encoding] = weight
	}
	return weights
}
