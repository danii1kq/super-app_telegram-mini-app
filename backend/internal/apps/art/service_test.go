package art

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
)

func TestInputsAndTransparency(t *testing.T) {
	result, err := tags([]string{"#Скетч", " скетч ", "line_art"})
	if err != nil || len(result) != 2 || result[0] != "скетч" {
		t.Fatal(result, err)
	}
	for _, v := range []string{"<script>", "a b", "../x"} {
		if _, err := tags([]string{v}); err == nil {
			t.Fatal("unsafe tag", v)
		}
	}
	p := defaults()
	if err = validateSettings(&p); err != nil {
		t.Fatal(err)
	}
	p.Theme.Background = "url(https://example.com)"
	if validateSettings(&p) == nil {
		t.Fatal("CSS injection accepted")
	}
	p = defaults()
	p.Blocks = []string{"bio", "bio", "gallery", "pinned"}
	if validateSettings(&p) == nil {
		t.Fatal("duplicate blocks")
	}
	post := NewPost{Title: "art", Pictures: []string{"1", "1"}}
	if validatePost(&post) == nil {
		t.Fatal("duplicate media accepted")
	}
	img := image.NewNRGBA(image.Rect(0, 0, 10, 10))
	img.SetNRGBA(2, 2, color.NRGBA{R: 100, A: 90})
	var raw bytes.Buffer
	if err = png.Encode(&raw, img); err != nil {
		t.Fatal(err)
	}
	normalized, err := normalize(raw.Bytes())
	if err != nil || normalized.Mime != "image/png" {
		t.Fatal(err, normalized.Mime)
	}
	decoded, _, err := image.Decode(bytes.NewReader(normalized.Data))
	if err != nil {
		t.Fatal(err)
	}
	_, _, _, alpha := decoded.At(0, 0).RGBA()
	if alpha != 0 {
		t.Fatal("lost transparency")
	}
	if _, err = normalize([]byte("<svg onload=alert(1)>")); err == nil {
		t.Fatal("active content accepted")
	}
}

func TestAppearanceSettingsValidation(t *testing.T) {
	p := defaults()
	p.Tagline = "  Мой уголок  "
	p.Links = []Link{{Label: " Портфолио ", URL: " HTTPS://example.com/portfolio "}}
	p.Sections = []Section{{ID: "ink", Name: "Ink", Description: "  Line work  "}}
	p.HiddenBlocks = []string{"pinned", "links"}
	p.Blocks = []string{"pinned", "categories", "bio", "gallery"}
	p.Theme.Layout = "uniform"
	p.Theme.BannerX = new(0)
	p.Theme.BackgroundOpacity = new(0)
	if err := validateSettings(&p); err != nil {
		t.Fatal(err)
	}
	if p.Tagline != "Мой уголок" || p.Sections[0].Description != "Line work" || p.Links[0] != (Link{Label: "Портфолио", URL: "https://example.com/portfolio"}) {
		t.Fatalf("appearance text was not normalized: %+v", p)
	}
	if !reflect.DeepEqual(p.Blocks, []string{"pinned", "categories", "bio", "gallery", "links"}) || *p.Theme.BannerX != 0 || *p.Theme.BackgroundOpacity != 0 {
		t.Fatal("legacy normalization changed the chosen order or zero values")
	}

	cases := map[string]func(*Settings){
		"long tagline": func(p *Settings) { p.Tagline = strings.Repeat("Я", 101) },
		"long description": func(p *Settings) {
			p.Sections = []Section{{ID: "ink", Name: "Ink", Description: strings.Repeat("Я", 121)}}
		},
		"hidden gallery":    func(p *Settings) { p.HiddenBlocks = []string{"gallery"} },
		"duplicate hidden":  func(p *Settings) { p.HiddenBlocks = []string{"bio", "bio"} },
		"missing gallery":   func(p *Settings) { p.Blocks = []string{"bio", "pinned", "categories", "links"} },
		"bad header":        func(p *Settings) { p.Theme.Header = "fixed" },
		"bad banner focus":  func(p *Settings) { p.Theme.BannerY = new(101) },
		"bad background":    func(p *Settings) { p.Theme.BackgroundOpacity = new(71) },
		"bad backdrop":      func(p *Settings) { p.Theme.BackgroundStyle = "image" },
		"bad panel style":   func(p *Settings) { p.Theme.PanelStyle = "floating" },
		"bad banner size":   func(p *Settings) { p.Theme.BannerHeight = "150px" },
		"bad gap":           func(p *Settings) { p.Theme.Gap = new(0) },
		"too many links":    func(p *Settings) { p.Links = make([]Link, 5) },
		"insecure link":     func(p *Settings) { p.Links = []Link{{Label: "Link", URL: "http://example.com"}} },
		"script link":       func(p *Settings) { p.Links = []Link{{Label: "Link", URL: "javascript:alert(1)"}} },
		"credential link":   func(p *Settings) { p.Links = []Link{{Label: "Link", URL: "https://example.com@other.example"}} },
		"ambiguous link":    func(p *Settings) { p.Links = []Link{{Label: "Link", URL: `https://example.com\@other.example`}} },
		"missing link host": func(p *Settings) { p.Links = []Link{{Label: "Link", URL: "https:///portfolio"}} },
	}
	for name, change := range cases {
		t.Run(name, func(t *testing.T) {
			p := defaults()
			change(&p)
			if err := validateSettings(&p); err == nil {
				t.Fatal("invalid setting accepted")
			}
		})
	}
}
func TestRoutesNeedSession(t *testing.T) {
	mux := http.NewServeMux()
	NewHandler(NewService(nil, nil), auth.NewService(nil, nil, nil, time.Hour)).Register(mux)
	for _, route := range []struct{ method, path string }{{"GET", "feed"}, {"POST", "posts"}, {"PUT", "profile"}, {"POST", "media"}, {"GET", "media/1"}, {"PUT", "profiles/1/follow"}, {"PUT", "contests/1/vote"}, {"GET", "people"}} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(route.method, "/api/v1/art/"+route.path, nil))
		if w.Code != 401 {
			t.Fatal(route, w.Code)
		}
	}
}
