package art

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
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
