package art

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/danii1kq/srunal/internal/core/auth"
	"golang.org/x/image/draw"
)

func TestThumbnailPreservesResizedPixels(t *testing.T) {
	source := image.NewNRGBA(image.Rect(0, 0, 900, 600))
	draw.Draw(source, image.Rect(70, 60, 710, 410), image.NewUniform(color.NRGBA{R: 30, G: 120, B: 230, A: 117}), image.Point{}, draw.Src)
	draw.Draw(source, image.Rect(250, 140, 750, 450), image.NewUniform(color.NRGBA{R: 190, G: 22, B: 63, A: 255}), image.Point{}, draw.Src)
	var original bytes.Buffer
	if err := png.Encode(&original, source); err != nil {
		t.Fatal(err)
	}
	for _, size := range []thumbnailSize{artPreview, artAvatar} {
		t.Run(size.name, func(t *testing.T) {
			encoded, err := makeThumbnail(original.Bytes(), 900, 600, size)
			if err != nil {
				t.Fatal(err)
			}
			decoded, format, err := image.Decode(bytes.NewReader(encoded))
			if err != nil || format != "webp" {
				t.Fatalf("%s: %v", format, err)
			}
			edge := size.edges[0]
			want := image.NewNRGBA(image.Rect(0, 0, edge, 600*edge/900))
			draw.CatmullRom.Scale(want, want.Bounds(), source, source.Bounds(), draw.Src, nil)
			got, ok := decoded.(*image.NRGBA)
			if !ok || got.Bounds() != want.Bounds() || !bytes.Equal(got.Pix, want.Pix) {
				t.Fatalf("decoded %T %v does not match resized pixels", decoded, decoded.Bounds())
			}
			if len(encoded) > size.limit {
				t.Fatalf("%d bytes exceeds limit %d", len(encoded), size.limit)
			}
			t.Logf("%d B source, %d B %s", original.Len(), len(encoded), size.name)
		})
	}
}

func TestPreviewBudgetAndHiddenMedia(t *testing.T) {
	s, mux := fixture(t)
	frame := image.NewNRGBA(image.Rect(0, 0, 1200, 900))
	random := rand.New(rand.NewSource(42))
	_, _ = random.Read(frame.Pix)
	var raw bytes.Buffer
	if err := png.Encode(&raw, frame); err != nil {
		t.Fatal(err)
	}
	p, err := s.Upload(t.Context(), 1, raw.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	path := "/media/" + strconv.FormatInt(p.ID, 10)
	if denied := request(t, mux, 2, "GET", path+"?size=preview", nil); denied.Code != 404 {
		t.Fatalf("draft preview status %d", denied.Code)
	}
	n := post(t, s, 1, p)
	original := request(t, mux, 2, "GET", path, nil)
	if original.Code != 200 {
		t.Fatal(original.Code)
	}
	for _, state := range []string{"ready", "missing", "legacy JPEG"} {
		if state == "missing" {
			if _, err := s.pool.Exec(t.Context(), `UPDATE art_media SET preview_sealed=NULL,preview_key_id=NULL,preview_mime=NULL,preview_bytes=0 WHERE id=$1`, p.ID); err != nil {
				t.Fatal(err)
			}
		}
		if state == "legacy JPEG" {
			if _, err := s.pool.Exec(t.Context(), `UPDATE art_media SET preview_mime='image/jpeg' WHERE id=$1`, p.ID); err != nil {
				t.Fatal(err)
			}
		}
		preview := request(t, mux, 2, "GET", path+"?size=preview", nil)
		image, _, err := image.Decode(bytes.NewReader(preview.Body.Bytes()))
		if preview.Code != 200 || err != nil {
			t.Fatal(preview.Code, err)
		}
		if preview.Body.Len() > previewLimit || max(image.Bounds().Dx(), image.Bounds().Dy()) > previewEdge || preview.Header().Get("Content-Type") != "image/webp" {
			t.Fatalf("invalid transparent preview: %v, %d bytes", image.Bounds(), preview.Body.Len())
		}
		t.Logf("%s: %d B original, %d B preview", state, original.Body.Len(), preview.Body.Len())
	}
	if after := request(t, mux, 2, "GET", path, nil); !bytes.Equal(after.Body.Bytes(), original.Body.Bytes()) {
		t.Fatal("full artwork changed")
	}
	if _, err := s.pool.Exec(t.Context(), `UPDATE art_posts SET hidden_at=now() WHERE id=$1`, n); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"", "?size=preview"} {
		if w := request(t, mux, 1, "GET", path+suffix, nil); w.Code != 404 {
			t.Fatalf("hidden media still visible: %d", w.Code)
		}
	}
}

func TestAvatarBudgetAndVisibility(t *testing.T) {
	s, mux := fixture(t)
	frame := image.NewNRGBA(image.Rect(0, 0, 460, 340))
	_, _ = rand.New(rand.NewSource(42)).Read(frame.Pix)
	var raw bytes.Buffer
	if err := png.Encode(&raw, frame); err != nil {
		t.Fatal(err)
	}
	p, err := s.Upload(t.Context(), 1, raw.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	path := "/media/" + strconv.FormatInt(p.ID, 10) + "?size=avatar"
	if denied := request(t, mux, 2, "GET", path, nil); denied.Code != 404 {
		t.Fatalf("draft avatar: %d", denied.Code)
	}
	profile := defaults()
	profile.Avatar = strconv.FormatInt(p.ID, 10)
	if err := s.SaveProfile(t.Context(), 1, profile); err != nil {
		t.Fatal(err)
	}
	first := request(t, mux, 2, "GET", path, nil)
	decoded, format, err := image.Decode(bytes.NewReader(first.Body.Bytes()))
	if err != nil || first.Code != 200 || format != "webp" {
		t.Fatalf("avatar status=%d, format=%s: %v", first.Code, format, err)
	}
	if first.Body.Len() > avatarLimit || max(decoded.Bounds().Dx(), decoded.Bounds().Dy()) > avatarEdge {
		t.Fatalf("avatar exceeds budget: %d bytes, %v", first.Body.Len(), decoded.Bounds())
	}
	var savedBytes int
	if err := s.pool.QueryRow(t.Context(), `SELECT avatar_bytes FROM art_media WHERE id=$1`, p.ID).Scan(&savedBytes); err != nil || savedBytes != first.Body.Len() {
		t.Fatalf("avatar was not stored: %d bytes, %v", savedBytes, err)
	}
	if w := request(t, mux, 2, "GET", path, nil); w.Code != 200 || !bytes.Equal(w.Body.Bytes(), first.Body.Bytes()) {
		t.Fatalf("stored avatar status %d", w.Code)
	}
	if _, err := s.pool.Exec(t.Context(), `INSERT INTO social_blocks(blocker_id,blocked_id)VALUES(1,2)`); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 2, "GET", path, nil); w.Code != 404 {
		t.Fatalf("blocked viewer received avatar: %d", w.Code)
	}
}

func TestRulesGatePersistsEachScope(t *testing.T) {
	s, _ := fixture(t)
	sessions := auth.NewService(s.pool, nil, s.content, time.Hour)
	sessions.EnforceRules()
	mux := http.NewServeMux()
	auth.NewHandler(nil, sessions, false).Register(mux)
	NewHandler(s, sessions).Register(mux)

	call := func(method, path, body string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/api/v1"+path, strings.NewReader(body))
		r.Header.Set("Authorization", "Bearer art-1")
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		return w
	}
	for _, scenario := range []struct {
		method, url, body, scope string
		code                     int
	}{
		{"GET", "/art/feed", "", "srunal", 403},
		{"PUT", "/me/rules/art", `{"version":1}`, "srunal", 403},
		{"PUT", "/me/rules/srunal", `{"version":2}`, "", 409},
		{"PUT", "/me/rules/srunal", `{"version":1}`, "", 200},
		{"GET", "/art/feed", "", "art", 403},
		{"PUT", "/me/rules/art", `{"version":1}`, "", 200},
		{"GET", "/art/feed", "", "", 200},
	} {
		response := call(scenario.method, scenario.url, scenario.body)
		if response.Code != scenario.code || scenario.scope != "" && !strings.Contains(response.Body.String(), `"scope":"`+scenario.scope+`"`) {
			t.Fatalf("%s %s: %d %s", scenario.method, scenario.url, response.Code, response.Body.String())
		}
	}
}

func TestShareFallbackUsesBotStart(t *testing.T) {
	s, _ := fixture(t)
	mux := http.NewServeMux()
	NewHandler(s, auth.NewService(s.pool, nil, s.content, time.Hour)).RegisterSharing(mux, "https://app.example", "https://t.me/srunal_test_bot")
	n := post(t, s, 1, picture(t, s, 1))
	response := request(t, mux, 2, "POST", "/share/post/"+strconv.FormatInt(n, 10), nil)
	if response.Code != 200 || !strings.Contains(response.Body.String(), "?start=art_post_"+strconv.FormatInt(n, 10)) {
		t.Fatalf("fallback share: %d %s", response.Code, response.Body.String())
	}
}

func TestSharedArtReplyChecksPostAndHiddenParents(t *testing.T) {
	s, mux := fixture(t)
	ctx := t.Context()
	n := post(t, s, 1, picture(t, s, 1))
	root, err := s.createComment(ctx, 1, n, artCommentInput{body: "Parent"})
	if err != nil {
		t.Fatal(err)
	}
	reply, err := s.createComment(ctx, 2, n, artCommentInput{body: "Reply", replyTo: root})
	if err != nil {
		t.Fatal(err)
	}
	path := "/posts/" + strconv.FormatInt(n, 10) + "/comments?view=focus&comment_id="
	res := request(t, mux, 2, "GET", path+strconv.FormatInt(reply, 10), nil)
	if res.Code != 200 || !strings.Contains(res.Body.String(), "Parent") || !strings.Contains(res.Body.String(), "Reply") {
		t.Fatalf("focus %d %s", res.Code, res.Body.String())
	}
	if _, err = s.pool.Exec(ctx, "UPDATE art_comments SET hidden_at=now() WHERE id=$1", root); err != nil {
		t.Fatal(err)
	}
	res = request(t, mux, 2, "GET", path+strconv.FormatInt(reply, 10), nil)
	if res.Code != 200 || strings.Contains(res.Body.String(), "Parent") || strings.Contains(res.Body.String(), "reply_to_id") {
		t.Fatalf("focus for promoted reply %d %s", res.Code, res.Body.String())
	}
	res = request(t, mux, 2, "GET", path+strconv.FormatInt(root, 10), nil)
	if res.Code != 404 {
		t.Fatalf("hidden target status %d", res.Code)
	}
}

func TestArtPostShareCountIgnoresLinkGeneration(t *testing.T) {
	s, mux := fixture(t)
	n := post(t, s, 1, picture(t, s, 1))
	id := strconv.FormatInt(n, 10)
	NewHandler(s, auth.NewService(s.pool, nil, s.content, time.Hour)).RegisterSharing(mux, "", "https://t.me/srunal_test_bot")
	if w := request(t, mux, 2, "POST", "/share/post/"+id, nil); w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request(t, mux, 2, "POST", "/posts/"+id+"/share", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"shares":1`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if w := request(t, mux, 2, "GET", "/posts/"+id, nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"shares":1`) {
		t.Fatal(w.Code, w.Body.String())
	}
	if _, err := s.pool.Exec(t.Context(), "UPDATE art_posts SET hidden_at=now() WHERE id=$1", n); err != nil {
		t.Fatal(err)
	}
	if w := request(t, mux, 2, "POST", "/posts/"+id+"/share", nil); w.Code != 404 {
		t.Fatal(w.Code, w.Body.String())
	}
}
