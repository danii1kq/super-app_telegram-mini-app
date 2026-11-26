package app

import (
	"net/http"
	"time"

	"github.com/danii1kq/srunal/internal/apps/day"
	"github.com/danii1kq/srunal/internal/apps/work"
	"github.com/danii1kq/srunal/internal/core/activity"
	"github.com/danii1kq/srunal/internal/core/auth"
	"github.com/danii1kq/srunal/internal/core/notify"
	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
)

type todayEvent struct {
	ID       string    `json:"id"`
	Title    string    `json:"title"`
	StartsAt time.Time `json:"starts_at"`
	AllDay   bool      `json:"all_day"`
}

func registerToday(mux *http.ServeMux, session *auth.Service, pool *postgres.Pool, calendar *day.Service, tasks *work.Service) {
	mux.Handle("GET /api/v1/me/today", session.Middleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "private, no-store")
		user, _ := auth.UserFrom(r.Context())
		zone := r.URL.Query().Get("tz")
		if zone == "Local" || len(zone) > 100 {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_timezone", "Некорректный часовой пояс"))
			return
		}
		location, err := time.LoadLocation(zone)
		if err != nil {
			httpapi.WriteError(w, httpapi.BadRequest("invalid_timezone", "Некорректный часовой пояс"))
			return
		}
		ctx := r.Context()
		now := time.Now().In(location)
		start, end := todayBounds(now)
		events, err := calendar.UpcomingLocal(ctx, user.ID, now, end)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		deadlines, err := tasks.UpcomingDeadlines(ctx, user.ID, start.Format(time.DateOnly), start.AddDate(0, 0, 7).Format(time.DateOnly))
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		unread, err := activity.UnreadCount(ctx, pool, user.ID)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		reminders, err := notify.TodayPostReminders(ctx, pool, user.ID, start, end)
		if err != nil {
			httpapi.WriteError(w, err)
			return
		}
		plans := make([]todayEvent, 0, len(events))
		for _, event := range events {
			plans = append(plans, todayEvent{ID: event.ID, Title: event.Title, StartsAt: event.StartsAt, AllDay: event.AllDay})
		}
		httpapi.WriteJSON(w, http.StatusOK, map[string]any{
			"date": start.Format(time.DateOnly), "events": plans, "deadlines": deadlines,
			"unread": unread, "builtin_calendar": calendar.Builtin(), "reminders": reminders,
		})
	})))
}

func todayBounds(now time.Time) (time.Time, time.Time) {
	start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	return start, start.AddDate(0, 0, 1)
}
