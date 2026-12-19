// Package app wires the services together and builds the HTTP handler.
//
// It is the only place that knows every module; modules never import each
// other directly.
package app

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/apps/art"
	"github.com/danii1kq/srunal/internal/apps/aura"
	"github.com/danii1kq/srunal/internal/apps/day"
	"github.com/danii1kq/srunal/internal/apps/doc"
	"github.com/danii1kq/srunal/internal/apps/farm"
	"github.com/danii1kq/srunal/internal/apps/notes"
	"github.com/danii1kq/srunal/internal/apps/pulse"
	"github.com/danii1kq/srunal/internal/apps/skid"
	"github.com/danii1kq/srunal/internal/apps/split"
	"github.com/danii1kq/srunal/internal/apps/sruzen"
	"github.com/danii1kq/srunal/internal/apps/tinder"
	"github.com/danii1kq/srunal/internal/apps/work"
	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/announcements"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/bot"
	"github.com/danii1kq/srunal/internal/core/moderation"
	"github.com/danii1kq/srunal/internal/core/notify"
	"github.com/danii1kq/srunal/internal/core/social"
	"github.com/danii1kq/srunal/internal/core/user"
	"github.com/danii1kq/srunal/internal/integration"
	"github.com/danii1kq/srunal/internal/platform/config"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/ocr"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/danii1kq/srunal/internal/platform/telegram"
	"github.com/danii1kq/srunal/internal/platform/vision"
)

// Deps carries what every module needs.
type Deps struct {
	Config  config.Config
	Pool    *postgres.Pool
	Content *secure.Cipher
	Index   *secure.LookupIndex
}

// NewAPI builds the root handler.
func NewAPI(ctx context.Context, cfg config.Config, pool *postgres.Pool) (http.Handler, error) {
	content, err := secure.NewCipher(cfg.ContentKey)
	if err != nil {
		return nil, err
	}
	index, err := secure.NewLookupIndex(cfg.HMACIndexKey)
	if err != nil {
		return nil, err
	}
	// The delivery key is separate from the content key: the worker can send a
	// notification without being able to read every expense in the app.
	delivery, err := secure.NewCipher(cfg.DeliveryKey)
	if err != nil {
		return nil, err
	}

	deps := Deps{Config: cfg, Pool: pool, Content: content, Index: index}

	verifier := auth.NewVerifier(cfg.BotToken, cfg.AllowedBotID, cfg.InitDataMaxAge)
	identity, err := secure.NewCipher(cfg.IdentityKey)
	if err != nil {
		return nil, err
	}
	authService := auth.NewService(pool, index, content, cfg.SessionTTL, identity)
	authService.EnforceRules()
	if pool != nil {
		if err = authService.MigrateIdentityKeys(ctx); err != nil {
			return nil, err
		}
	}

	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		if err := pool.Ping(r.Context()); err != nil {
			httpapi.WriteError(w, httpapi.Internal(err))
			return
		}
		httpapi.WriteJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	telegramAuth := auth.NewHandler(verifier, authService, cfg.TrustProxyIP)
	telegramAuth.Register(mux)
	mux.HandleFunc("GET /api/v1/config", func(w http.ResponseWriter, r *http.Request) {
		httpapi.WriteJSON(w, http.StatusOK, map[string]string{
			"bot_url":      telegram.MiniAppURL(cfg.BotUsername, ""),
			"mini_app_url": telegram.MiniAppURL(cfg.BotUsername, cfg.MiniAppShortName),
		})
	})
	if cfg.DevInsecureKeys {
		// Local development only: lets the Mini App be opened in a browser.
		auth.NewDevHandler(authService).Register(mux)
	}
	userService := user.NewService(pool)
	userService.SetCiphers(content, identity)
	userService.SetPhotoSource(telegram.NewClient(cfg.BotToken))
	user.NewHandler(userService, authService).Register(mux)
	activity.Register(mux, authService, pool)
	socialService := social.NewService(pool, content)
	socialService.SetDelivery(delivery)
	social.NewHandler(socialService, authService).Register(mux)
	// The panels need a database to resolve roles. Test builds pass a nil pool
	// to check routing only, so skip the privileged routes in that case.
	var moderationService *moderation.Service
	if pool != nil {
		moderationService = moderation.NewService(pool.Pool, content)
		moderationService.SetDelivery(delivery)
		if err := moderationService.EncryptLegacyReports(ctx); err != nil {
			return nil, err
		}
		moderationHandler := moderation.NewHandler(moderationService, authService)
		moderationHandler.Register(mux)
		moderationHandler.RegisterBlocked(mux, telegramAuth)
		announcements.Register(mux, pool, authService, moderationService)
	}

	var zenPool *postgres.Pool
	if pool != nil {
		switch {
		case cfg.ZenDatabaseURL != "":
			zenPool, err = postgres.ConnectWithLimit(ctx, cfg.ZenDatabaseURL, 3)
			if err != nil {
				return nil, errors.New("connect to the restricted SruZen database")
			}
			var restricted bool
			err = zenPool.QueryRow(ctx, `SELECT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user
			 AND rolname='srunal_zen_app' AND NOT rolsuper AND NOT rolbypassrls)`).Scan(&restricted)
			if err != nil || !restricted {
				zenPool.Close()
				return nil, errors.New("SruZen requires the restricted database role")
			}
			context.AfterFunc(ctx, zenPool.Close)
		case cfg.DevInsecureKeys:
			zenPool = pool
		default:
			return nil, errors.New("SRUNAL_ZEN_DATABASE_URL is required")
		}
	}
	zenService, err := sruzen.NewService(zenPool, content, sruzen.Options{
		GenerationEnabled:     cfg.ZenGenerationEnabled,
		TestAdapter:           cfg.ZenTestAdapter,
		DevInsecureKeys:       cfg.DevInsecureKeys,
		OpenCodeAPIKey:        cfg.ZenOpenCodeAPIKey,
		OpenCodeBaseURL:       cfg.ZenOpenCodeBaseURL,
		Model:                 cfg.ZenModel,
		ProviderApproved:      cfg.ZenProviderApproved,
		BeamApproved:          cfg.ZenBeamApproved,
		AdminPreview:          cfg.ZenAdminPreview,
		DeepSeekCheckApproved: cfg.ZenDeepSeekCheckApproved,
	})
	if err != nil {
		return nil, err
	}
	zenHandler := sruzen.NewHandler(zenService, authService)
	zenHandler.Register(mux)
	zenHandler.RegisterReports(mux)
	if pool != nil {
		zenService.SetReportReviewPool(pool)
		moderationService.SetSruZenAccessRevoked(zenService.CancelAccess)
		zenHandler.RegisterAdmin(mux, moderationService)
		go zenService.RunCleanup(ctx)
		go zenService.RunMemory(ctx)
	}

	docClient := doc.NewClient(cfg.DocAPIURL, cfg.DocAPIToken)
	docClient.RegisterWeb(mux)
	docService := doc.NewService(pool, docClient)
	doc.NewHandler(docService, authService).Register(mux)

	pulseService := pulse.NewService(pool, content, delivery)
	pulse.NewHandler(pulseService, authService).Register(mux)
	dayClient := day.NewClient(cfg.DayAPIURL, cfg.DayAPIToken)
	dayService := day.NewService(pool, dayClient, content)
	dayService.SetDelivery(delivery)
	visionClient := vision.NewClient(cfg.DeepSeekBaseURL, cfg.DeepSeekAPIKey, cfg.DeepSeekModel)
	dayVision := vision.NewClient(cfg.DeepSeekBaseURL, cfg.DayDeepSeekAPIKey, cfg.DeepSeekModel)
	dayHandler := day.NewHandler(dayService, authService, dayVision, day.NewWeatherClient(cfg.WeatherAPIKey))
	dayHandler.SetMeetings(func(ctx context.Context, userID int64, from, to time.Time) ([]day.CalendarMeeting, error) {
		meetings, err := pulseService.MeetingWindow(ctx, userID, from, to, true, 100)
		if err != nil {
			return nil, err
		}
		out := make([]day.CalendarMeeting, 0, len(meetings))
		for _, meeting := range meetings {
			out = append(out, day.CalendarMeeting{ID: meeting.ID, Title: meeting.Title, StartsAt: meeting.StartsAt, EndsAt: meeting.EndsAt})
		}
		return out, nil
	})
	dayHandler.Register(mux)

	notesService := notes.NewService(pool, content)
	notes.NewHandler(notesService, authService).Register(mux)

	workService := work.NewService(pool, content)
	workService.SetDelivery(delivery)
	work.NewHandler(workService, authService).Register(mux)
	registerToday(mux, authService, pool, dayService, workService, pulseService)
	notify.RegisterPostReminders(mux, authService, pool, delivery)

	splitService := split.NewService(pool, content, receiptReader(visionClient), delivery)
	splitService.MiniAppURL = telegram.MiniAppURL(cfg.BotUsername, cfg.MiniAppShortName)
	split.NewHandler(splitService, authService, pool).Register(mux)
	if pool != nil {
		go splitService.RunReminders(ctx)
	}

	artService := art.NewService(pool, content)
	workService.SetPortfolioVisibility(artService.WorkPortfolioVisible)
	artService.SetDelivery(delivery)
	artHandler := art.NewHandler(artService, authService)
	artHandler.Register(mux)
	artHandler.RegisterSharing(mux, cfg.PublicURL, telegram.MiniAppURL(cfg.BotUsername, cfg.MiniAppShortName))
	skidPath := filepath.Join(cfg.WebDir, "skid", "catalog.json")
	if cfg.WebDir == "" {
		skidPath = filepath.Join("..", "web", "public", "skid", "catalog.json")
	}
	skidService := skid.NewService(pool, delivery, skidPath)
	skid.NewHandler(skidService, authService).Register(mux)
	if pool != nil {
		go skidService.Run(ctx)
	}
	tinderService := tinder.NewService(pool, content)
	tinderService.SetDelivery(delivery)
	tinder.NewHandler(tinderService, authService).Register(mux)
	aura.NewHandler(aura.NewService(pool), authService).Register(mux)
	farmHandler := farm.NewHandler(pool, authService)
	if cfg.DevInsecureKeys && pool != nil {
		if err = farmHandler.SeedDevThemes(ctx); err != nil {
			return nil, err
		}
	}
	if cfg.FarmStarsEnabled {
		farmHandler.EnableStars(telegram.NewClient(cfg.BotToken), index, cfg.WebhookSecret)
	}
	farmHandler.Register(mux)

	// The bot answers /start and opens the Mini App. It is mounted only when a
	// token and a webhook secret exist, because the route trusts that header.
	botAppURL := cfg.PublicURL
	if botAppURL == "" {
		botAppURL = telegram.MiniAppURL(cfg.BotUsername, cfg.MiniAppShortName)
	}
	botHandler := bot.NewHandler(
		telegram.NewClient(cfg.BotToken),
		cfg.WebhookSecret,
		botAppURL,
		cfg.BotUsername,
	)
	botHandler.SetOperatorBinder(docClient)
	if cfg.ForumstEnabled {
		botHandler.SetForumst(bot.NewForumstClient(cfg.ForumstURL, cfg.ForumstBotSecret))
	}
	if pool != nil {
		botHandler.SetChatAvailable(func(ctx context.Context, telegramID int64) error {
			_, err := pool.Exec(ctx, `UPDATE user_settings s SET bot_chat_available=true,updated_at=now()
			 FROM users u WHERE u.id=s.user_id AND u.telegram_id_lookup=$1 AND NOT s.bot_chat_available`,
				index.Of(strconv.FormatInt(telegramID, 10)))
			return err
		})
	}
	if pool != nil && dayService.Builtin() {
		botHandler.SetCalendarForward(func(ctx context.Context, telegramID, updateID int64, text, lang string) (string, string, error) {
			return dayService.SaveForward(ctx, index, telegramID, updateID, text, lang)
		})
	}
	botHandler.Register(mux)

	integration.NewHandler(
		integration.NewService(pool, docService, dayService, notesService, authService),
		authService,
	).Register(mux)

	// Unknown API routes answer JSON, never the SPA shell.
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		httpapi.WriteError(w, httpapi.NotFound("Маршрут не найден"))
	})

	// The built Mini App, when the deployment provides it.
	//
	// One origin serves the SPA and the API, so the Mini App needs no CORS and
	// the session token story stays simple. An unknown path returns index.html
	// so a client-side route survives a reload.
	if cfg.WebDir != "" {
		serveSPA(mux, cfg.WebDir)
	}

	_ = ctx
	_ = deps
	return withSecurityHeaders(mux), nil
}

// serveSPA mounts the built front end on every path the API did not claim.
func serveSPA(mux *http.ServeMux, dir string) {
	files := http.FileServer(http.Dir(dir))
	index := filepath.Join(dir, "index.html")

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		// A real file (an asset) is served as is; anything else is a client route.
		path := filepath.Join(dir, filepath.Clean("/"+r.URL.Path))
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			// Hashed assets never change, so they can be cached hard.
			if strings.HasPrefix(r.URL.Path, "/assets/") {
				if strings.HasSuffix(path, ".br") || strings.HasSuffix(path, ".gz") {
					http.NotFound(w, r)
					return
				}
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
				if serveEncodedAsset(w, r, path, info) {
					return
				}
			}
			files.ServeHTTP(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, index)
	})
}

// receiptReader picks the recognizer for this process.
//
// No key means the Disabled reader: the API answers "unavailable" and the UI
// offers manual entry. There is deliberately no mock that returns invented
// lines, because a fake receipt would look like a successful reading.
func receiptReader(client *vision.Client) ocr.Reader {
	if !client.Configured() {
		return ocr.Disabled{}
	}
	return ocr.NewDeepSeek(client)
}
