package art

import (
	"encoding/base64"
	"fmt"
	"html"
	"net/http"
	"strconv"
	"strings"

	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
)

const shareAAD = "sruart:share"
const sharePath = "/api/v1/art/preview/"

type shareCard struct {
	title, author string
	cover         int64
}

func (h *Handler) RegisterSharing(mux *http.ServeMux, origin, miniApp string) {
	origin = strings.TrimRight(origin, "/")
	mux.Handle("POST /api/v1/art/share/{kind}/{id}", h.auth.ArtMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		viewer, _ := auth.UserFrom(r.Context())
		target, err := pathID(r)
		kind := r.PathValue("kind")
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		owner, card, err := h.loadShare(r, viewer.ID, target, kind)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		link := origin + "/apps/art/" + kind + "/" + strconv.FormatInt(target, 10)
		if launch := telegram.DeepLink(miniApp, "art_"+kind+"_"+strconv.FormatInt(target, 10)); launch != "" {
			link = launch
		}
		if owner == viewer.ID && origin != "" && miniApp != "" {
			sealed, err := h.service.content.SealString(fmt.Sprintf("%d:%s:%d", owner, kind, target), shareAAD)
			if err != nil {
				httpapi.WriteError(w, err)
				return
			}
			link = origin + sharePath + sealed.KeyID + "." + base64.RawURLEncoding.EncodeToString(sealed.Ciphertext)
		}
		httpapi.WriteJSON(w, 200, map[string]string{"url": link, "text": card.title + " · " + card.author})
	})))
	preview := func(w http.ResponseWriter, r *http.Request) {
		token := r.PathValue("ticket")
		key, encoded, _ := strings.Cut(token, ".")
		if len(token) > 256 {
			http.NotFound(w, r)
			return
		}
		ciphertext, err := base64.RawURLEncoding.DecodeString(encoded)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		value, err := h.service.content.OpenString(secure.Sealed{KeyID: key, Ciphertext: ciphertext}, shareAAD)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		parts := strings.Split(value, ":")
		if len(parts) != 3 {
			http.NotFound(w, r)
			return
		}
		owner, ownerErr := id(parts[0])
		target, targetErr := id(parts[2])
		if ownerErr != nil || targetErr != nil {
			http.NotFound(w, r)
			return
		}
		actual, card, err := h.loadShare(r, owner, target, parts[1])
		if err != nil || actual != owner {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "private, no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		if strings.HasSuffix(r.URL.Path, "/cover") {
			if card.cover == 0 {
				http.NotFound(w, r)
				return
			}
			data, mime, err := h.service.OpenMedia(r.Context(), owner, card.cover)
			if err != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", mime)
			_, _ = w.Write(data)
			return
		}
		title := html.EscapeString(card.title)
		author := html.EscapeString(card.author)
		link := html.EscapeString(telegram.DeepLink(miniApp, "art_"+parts[1]+"_"+parts[2]))
		cover := ""
		if card.cover != 0 {
			cover = `<meta property="og:image" content="` + html.EscapeString(origin+sharePath+token+"/cover") + `">`
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		// The preview is a standalone page: it loads nothing and frames nobody.
		w.Header().Set("Content-Security-Policy", "default-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		w.Header().Set("X-Frame-Options", "DENY")
		fmt.Fprintf(w, `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>%s</title><meta property="og:title" content="%s"><meta property="og:description" content="%s · SruArt">%s<h1>%s</h1><p>%s</p><a href="%s">Открыть SruArt в Telegram</a></html>`, title, title, author, cover, title, author, link)
	}
	if origin != "" && miniApp != "" {
		mux.HandleFunc("GET "+sharePath+"{ticket}", preview)
		mux.HandleFunc("GET "+sharePath+"{ticket}/cover", preview)
	}
}

func (h *Handler) loadShare(r *http.Request, viewer, target int64, kind string) (int64, shareCard, error) {
	switch kind {
	case "post":
		post, err := h.service.Post(r.Context(), viewer, target)
		card := shareCard{title: post.Title, author: post.Author.Name}
		if card.title == "" {
			card.title = "SruArt"
		}
		if !post.NSFW && len(post.Pictures) > 0 {
			card.cover = post.Pictures[0].ID
		}
		return post.Author.ID, card, err
	case "gallery":
		profile, err := h.service.Profile(r.Context(), viewer, target)
		if err != nil {
			return 0, shareCard{}, err
		}
		cover, _ := id(profile.Settings.Banner)
		if cover == 0 {
			posts, err := h.service.Feed(r.Context(), viewer, FeedFilter{Author: target})
			if err != nil {
				return 0, shareCard{}, err
			}
			for _, post := range posts {
				if !post.NSFW && len(post.Pictures) > 0 {
					cover = post.Pictures[0].ID
					break
				}
			}
		}
		return profile.ID, shareCard{title: "SruArt · " + profile.Settings.Name, author: profile.Settings.Name, cover: cover}, nil
	default:
		return 0, shareCard{}, httpapi.NotFound("Страница не найдена")
	}
}

func (h *Handler) recordShare(_ http.ResponseWriter, r *http.Request, viewer int64) (any, error) {
	id, err := pathID(r)
	if err != nil {
		return nil, err
	}
	var shares int64
	err = h.service.pool.QueryRow(r.Context(), `UPDATE art_posts p SET shares=p.shares+1 FROM users u
	 WHERE p.id=$2 AND u.id=p.author_id AND `+VisiblePostSQL+` RETURNING p.shares`, viewer, id).Scan(&shares)
	if err != nil {
		return nil, notFound(err, "Работа не найдена")
	}
	return map[string]int64{"shares": shares}, nil
}
