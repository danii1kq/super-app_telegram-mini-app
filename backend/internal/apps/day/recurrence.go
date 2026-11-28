package day

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

const seriesPrefix = "series:"

type timetableSeriesInput struct {
	Title           string `json:"title"`
	StartsAt        string `json:"starts_at"`
	EndsAt          string `json:"ends_at"`
	Location        string `json:"location"`
	AllDay          bool   `json:"all_day"`
	ReminderMinutes *int   `json:"reminder_minutes"`
}

type timetableConfirmInput struct {
	ClientID string                 `json:"client_id"`
	Timezone string                 `json:"timezone"`
	Repeat   bool                   `json:"repeat"`
	LastDate string                 `json:"last_date"`
	Items    []timetableSeriesInput `json:"items"`
}

type timetableSeriesResult struct {
	ID          string `json:"id"`
	Title       string `json:"title"`
	FirstDate   string `json:"first_date"`
	LastDate    string `json:"last_date"`
	Timezone    string `json:"timezone"`
	Occurrences int    `json:"occurrences"`
}

type seriesRecord struct {
	ID           int64
	Details      CreateEventInput
	Timezone     string
	Weekday      int
	StartMinutes int
	EndMinutes   int
	EndDayOffset int
	FirstDate    time.Time
	LastDate     time.Time
	AllDay       bool
	Version      int
}

func seriesAAD(userID, seriesID int64) string {
	return fmt.Sprintf("day_series:%d:user:%d", seriesID, userID)
}

func (s *Service) readSeries(userID int64, row pgx.Row) (seriesRecord, error) {
	var record seriesRecord
	var sealed secure.Sealed
	var firstDate, lastDate time.Time
	err := row.Scan(&record.ID, &sealed.Ciphertext, &sealed.KeyID, &record.Timezone, &record.Weekday,
		&record.StartMinutes, &record.EndMinutes, &record.EndDayOffset, &firstDate, &lastDate, &record.AllDay, &record.Version)
	if errors.Is(err, pgx.ErrNoRows) {
		return record, httpapi.NotFound("Серия занятий не найдена")
	}
	if err != nil {
		return record, err
	}
	raw, err := s.content.OpenString(sealed, seriesAAD(userID, record.ID))
	if err != nil {
		return record, err
	}
	if err = json.Unmarshal([]byte(raw), &record.Details); err != nil {
		return record, err
	}
	record.FirstDate, record.LastDate = firstDate, lastDate
	return record, nil
}

const seriesColumns = "id,details_sealed,key_id,timezone,weekday,start_minutes,end_minutes,end_day_offset,first_date,last_date,all_day,version"

func validateTimetable(input *timetableConfirmInput) (*time.Location, time.Time, error) {
	if input.ClientID == "" || len(input.ClientID) > 100 || strings.TrimSpace(input.ClientID) != input.ClientID {
		return nil, time.Time{}, httpapi.BadRequest("invalid_client_id", "Повторите сохранение расписания")
	}
	location, err := time.LoadLocation(input.Timezone)
	if input.Timezone == "" || input.Timezone == "Local" || len(input.Timezone) > 80 || err != nil {
		return nil, time.Time{}, httpapi.BadRequest("invalid_timezone", "Некорректный часовой пояс")
	}
	if len(input.Items) == 0 || len(input.Items) > 40 {
		return nil, time.Time{}, httpapi.BadRequest("invalid_timetable", "Выберите от 1 до 40 занятий")
	}
	last := time.Time{}
	if input.Repeat {
		last, err = time.ParseInLocation("2006-01-02", input.LastDate, location)
		if err != nil || last.Format("2006-01-02") != input.LastDate {
			return nil, time.Time{}, httpapi.BadRequest("invalid_semester_end", "Выберите дату конца семестра")
		}
	}
	for i := range input.Items {
		item := CreateEventInput{Title: input.Items[i].Title, StartsAt: input.Items[i].StartsAt, EndsAt: input.Items[i].EndsAt, Location: input.Items[i].Location, AllDay: input.Items[i].AllDay, ReminderMinutes: input.Items[i].ReminderMinutes}
		if err := validateEvent(&item); err != nil {
			return nil, time.Time{}, err
		}
		input.Items[i].Title, input.Items[i].Location = item.Title, item.Location
		start, _ := time.Parse(time.RFC3339, item.StartsAt)
		end, _ := time.Parse(time.RFC3339, item.EndsAt)
		localStart, localEnd := start.In(location), end.In(location)
		if localStart.Hour()*60+localStart.Minute() >= 1440 || localEnd.Hour()*60+localEnd.Minute() > 1440 {
			return nil, time.Time{}, httpapi.BadRequest("invalid_timetable", "Проверьте время занятий")
		}
		if input.Repeat && localStart.After(last.Add(24*time.Hour-time.Nanosecond)) {
			return nil, time.Time{}, httpapi.BadRequest("invalid_semester_end", "Конец семестра раньше первого занятия")
		}
		if !input.Repeat {
			week, err := time.ParseInLocation("2006-01-02", input.LastDate, location)
			if err != nil || week.Weekday() != time.Monday || localStart.Before(week) || !localStart.Before(week.AddDate(0, 0, 7)) {
				return nil, time.Time{}, httpapi.BadRequest("invalid_week", "Занятие не входит в выбранную неделю")
			}
		}
	}
	return location, last, nil
}

func timetableHash(input timetableConfirmInput) string {
	raw, _ := json.Marshal(input)
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func (s *Service) ConfirmTimetable(ctx context.Context, userID int64, input timetableConfirmInput) ([]timetableSeriesResult, error) {
	if !s.Builtin() {
		return nil, httpapi.Conflict("day_builtin_required", "Повторение доступно во встроенном календаре")
	}
	location, last, err := validateTimetable(&input)
	if err != nil {
		return nil, err
	}
	hash := timetableHash(input)
	result := []timetableSeriesResult{}
	err = s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))`, strconv.FormatInt(userID, 10), input.ClientID); err != nil {
			return err
		}
		var previousHash string
		var ids []int64
		err := tx.QueryRow(ctx, `SELECT request_hash,series_ids FROM day_timetable_imports WHERE user_id=$1 AND client_id=$2 FOR UPDATE`, userID, input.ClientID).Scan(&previousHash, &ids)
		if err == nil {
			if previousHash != hash {
				return httpapi.Conflict("timetable_request_changed", "Для нового расписания начните сохранение заново")
			}
			result, err = s.timetableResults(ctx, tx, userID, ids)
			return err
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		ids = make([]int64, 0, len(input.Items))
		for _, item := range input.Items {
			start, _ := time.Parse(time.RFC3339, item.StartsAt)
			end, _ := time.Parse(time.RFC3339, item.EndsAt)
			localStart, localEnd := start.In(location), end.In(location)
			first := time.Date(localStart.Year(), localStart.Month(), localStart.Day(), 0, 0, 0, 0, location)
			lastDate := first
			if input.Repeat {
				lastDate = last
			}
			var id int64
			if err := tx.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('day_event_series','id'))`).Scan(&id); err != nil {
				return err
			}
			details := CreateEventInput{Title: item.Title, StartsAt: item.StartsAt, EndsAt: item.EndsAt, Location: item.Location, AllDay: item.AllDay, ReminderMinutes: item.ReminderMinutes}
			raw, err := json.Marshal(details)
			if err != nil {
				return err
			}
			sealed, err := s.content.SealString(string(raw), seriesAAD(userID, id))
			if err != nil {
				return err
			}
			startMinutes := localStart.Hour()*60 + localStart.Minute()
			endMinutes := localEnd.Hour()*60 + localEnd.Minute()
			endDay := time.Date(localEnd.Year(), localEnd.Month(), localEnd.Day(), 0, 0, 0, 0, location)
			offset := int(endDay.Sub(first) / (24 * time.Hour))
			if _, err = tx.Exec(ctx, `INSERT INTO day_event_series
			 (id,user_id,details_sealed,key_id,timezone,weekday,start_minutes,end_minutes,end_day_offset,first_date,last_date,all_day)
			 OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
				id, userID, sealed.Ciphertext, sealed.KeyID, input.Timezone, int(localStart.Weekday()), startMinutes, endMinutes, offset, first, lastDate, item.AllDay); err != nil {
				return err
			}
			ids = append(ids, id)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO day_timetable_imports(user_id,client_id,request_hash,series_ids) VALUES($1,$2,$3,$4)`, userID, input.ClientID, hash, ids); err != nil {
			return err
		}
		result, err = s.timetableResults(ctx, tx, userID, ids)
		return err
	})
	return result, err
}

func (s *Service) timetableResults(ctx context.Context, tx pgx.Tx, userID int64, ids []int64) ([]timetableSeriesResult, error) {
	rows, err := tx.Query(ctx, `SELECT `+seriesColumns+` FROM day_event_series WHERE user_id=$1 AND id=any($2) ORDER BY id`, userID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []timetableSeriesResult{}
	for rows.Next() {
		record, err := s.readSeries(userID, rows)
		if err != nil {
			return nil, err
		}
		count := 0
		for date := record.FirstDate; !date.After(record.LastDate); date = date.AddDate(0, 0, 1) {
			if int(date.Weekday()) == record.Weekday {
				count++
			}
		}
		result = append(result, timetableSeriesResult{ID: strconv.FormatInt(record.ID, 10), Title: record.Details.Title,
			FirstDate: record.FirstDate.Format("2006-01-02"), LastDate: record.LastDate.Format("2006-01-02"), Timezone: record.Timezone, Occurrences: count})
	}
	return result, rows.Err()
}

func seriesOccurrence(record seriesRecord, date time.Time) (time.Time, time.Time) {
	start := time.Date(date.Year(), date.Month(), date.Day(), 0, 0, 0, 0, time.UTC).Add(time.Duration(record.StartMinutes) * time.Minute)
	location, err := time.LoadLocation(record.Timezone)
	if err == nil {
		start = time.Date(date.Year(), date.Month(), date.Day(), record.StartMinutes/60, record.StartMinutes%60, 0, 0, location)
	}
	endDay := start.AddDate(0, 0, record.EndDayOffset)
	end := time.Date(endDay.Year(), endDay.Month(), endDay.Day(), 0, 0, 0, 0, start.Location()).Add(time.Duration(record.EndMinutes) * time.Minute)
	return start, end
}

func (s *Service) nativeSeriesWindow(ctx context.Context, userID int64, from, to time.Time) ([]Event, error) {
	rows, err := s.pool.Query(ctx, `SELECT `+seriesColumns+` FROM day_event_series WHERE user_id=$1 AND last_date>=($2::timestamptz AT TIME ZONE timezone)::date-31 AND first_date<=($3::timestamptz AT TIME ZONE timezone)::date`, userID, from, to)
	if err != nil {
		return nil, err
	}
	events := []Event{}
	for rows.Next() {
		record, err := s.readSeries(userID, rows)
		if err != nil {
			rows.Close()
			return nil, err
		}
		location, err := time.LoadLocation(record.Timezone)
		if err != nil {
			rows.Close()
			return nil, err
		}
		first := record.FirstDate
		if from.In(location).AddDate(0, 0, -31).After(first) {
			first = from.In(location).AddDate(0, 0, -31)
		}
		for date := first; !date.After(record.LastDate) && !date.After(to.In(location)); date = date.AddDate(0, 0, 1) {
			if int(date.Weekday()) != record.Weekday {
				continue
			}
			dateKey := date.Format("2006-01-02")
			var eventID *int64
			var cancelled bool
			err := s.pool.QueryRow(ctx, `SELECT event_id,cancelled FROM day_event_exceptions WHERE series_id=$1 AND occurrence_date=$2`, record.ID, dateKey).Scan(&eventID, &cancelled)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				rows.Close()
				return nil, err
			}
			if cancelled || eventID != nil {
				continue
			}
			start, end := seriesOccurrence(record, date)
			if !start.Before(to) || !end.After(from) {
				continue
			}
			event := Event{ID: seriesPrefix + strconv.FormatInt(record.ID, 10) + ":" + dateKey, Title: record.Details.Title,
				Location: record.Details.Location, StartsAt: start, EndsAt: end, AllDay: record.AllDay, Recurring: true, Editable: true,
				Version: record.Version, SeriesID: strconv.FormatInt(record.ID, 10), OccurrenceDate: dateKey, SeriesVersion: record.Version,
				Timezone: record.Timezone, FirstDate: record.FirstDate.Format("2006-01-02"), LastDate: record.LastDate.Format("2006-01-02")}
			if record.Details.ReminderMinutes != nil {
				event.ReminderMinutes = *record.Details.ReminderMinutes
			}
			events = append(events, event)
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	// An exception belongs to its original slot, but its new time can be anywhere
	// in the requested window, including more than 30 days away from that slot.
	overrides, err := s.pool.Query(ctx, `SELECT x.series_id,x.occurrence_date,e.id,e.details_sealed,e.key_id,e.starts_at,e.ends_at,e.all_day,e.version FROM day_event_exceptions x
	 JOIN day_event_series r ON r.id=x.series_id AND r.user_id=$1
	 JOIN day_events e ON e.id=x.event_id AND e.user_id=$1
	 WHERE x.event_id IS NOT NULL AND e.starts_at<$3 AND e.ends_at>$2`, userID, from, to)
	if err != nil {
		return nil, err
	}
	defer overrides.Close()
	for overrides.Next() {
		var seriesID int64
		var occurrenceDate time.Time
		var id int64
		var event Event
		var sealed secure.Sealed
		if err := overrides.Scan(&seriesID, &occurrenceDate, &id, &sealed.Ciphertext, &sealed.KeyID, &event.StartsAt, &event.EndsAt, &event.AllDay, &event.Version); err != nil {
			return nil, err
		}
		raw, err := s.content.OpenString(sealed, nativeAAD(userID, id))
		if err != nil {
			return nil, err
		}
		var details CreateEventInput
		if err := json.Unmarshal([]byte(raw), &details); err != nil {
			return nil, err
		}
		record, err := s.readSeries(userID, s.pool.QueryRow(ctx, `SELECT `+seriesColumns+` FROM day_event_series WHERE id=$1 AND user_id=$2`, seriesID, userID))
		if err != nil {
			return nil, err
		}
		date := occurrenceDate.Format("2006-01-02")
		event.ID = seriesPrefix + strconv.FormatInt(seriesID, 10) + ":" + date
		event.Title, event.Location, event.Editable, event.Recurring = details.Title, details.Location, true, true
		event.Version = record.Version
		event.SeriesID, event.OccurrenceDate, event.SeriesVersion = strconv.FormatInt(seriesID, 10), date, record.Version
		event.Timezone, event.FirstDate, event.LastDate = record.Timezone, record.FirstDate.Format("2006-01-02"), record.LastDate.Format("2006-01-02")
		if details.ReminderMinutes != nil {
			event.ReminderMinutes = *details.ReminderMinutes
		}
		events = append(events, event)
	}
	return events, overrides.Err()
}

func parseSeriesEventID(raw string) (seriesID int64, date string, err error) {
	parts := strings.Split(raw, ":")
	if len(parts) != 3 || parts[0] != "series" {
		return 0, "", httpapi.NotFound("Событие не найдено")
	}
	seriesID, err = strconv.ParseInt(parts[1], 10, 64)
	if err != nil || seriesID <= 0 {
		return 0, "", httpapi.BadRequest("invalid_id", "Некорректное событие")
	}
	parsed, parseErr := time.Parse("2006-01-02", parts[2])
	if parseErr != nil || parsed.Format("2006-01-02") != parts[2] {
		return 0, "", httpapi.BadRequest("invalid_id", "Некорректная дата занятия")
	}
	return seriesID, parts[2], nil
}

func (s *Service) nativeSeriesEvent(ctx context.Context, userID, seriesID int64, date string) (Event, error) {
	record, err := s.readSeries(userID, s.pool.QueryRow(ctx, `SELECT `+seriesColumns+` FROM day_event_series WHERE id=$1 AND user_id=$2`, seriesID, userID))
	if err != nil {
		return Event{}, err
	}
	parsed, _ := time.Parse("2006-01-02", date)
	if parsed.Before(record.FirstDate) || parsed.After(record.LastDate) || int(parsed.Weekday()) != record.Weekday {
		return Event{}, httpapi.NotFound("Занятие не найдено")
	}
	var eventID *int64
	var cancelled bool
	err = s.pool.QueryRow(ctx, `SELECT event_id,cancelled FROM day_event_exceptions WHERE series_id=$1 AND occurrence_date=$2`, seriesID, date).Scan(&eventID, &cancelled)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return Event{}, err
	}
	if cancelled {
		return Event{}, httpapi.NotFound("Занятие отменено")
	}
	start, end := seriesOccurrence(record, parsed)
	event := Event{ID: seriesPrefix + strconv.FormatInt(seriesID, 10) + ":" + date, Title: record.Details.Title, Location: record.Details.Location,
		StartsAt: start, EndsAt: end, AllDay: record.AllDay, Recurring: true, Editable: true, Version: record.Version,
		SeriesID: strconv.FormatInt(seriesID, 10), OccurrenceDate: date, SeriesVersion: record.Version, Timezone: record.Timezone,
		FirstDate: record.FirstDate.Format("2006-01-02"), LastDate: record.LastDate.Format("2006-01-02")}
	if record.Details.ReminderMinutes != nil {
		event.ReminderMinutes = *record.Details.ReminderMinutes
	}
	if eventID != nil {
		override, err := s.readNative(userID, s.pool.QueryRow(ctx, `SELECT `+nativeColumns+` FROM day_events WHERE id=$1 AND user_id=$2`, *eventID, userID))
		if err != nil {
			return Event{}, err
		}
		override.ID = event.ID
		override.SeriesID, override.OccurrenceDate, override.SeriesVersion = event.SeriesID, date, record.Version
		override.Timezone, override.FirstDate, override.LastDate = event.Timezone, event.FirstDate, event.LastDate
		override.Recurring, override.Editable = true, true
		return override, nil
	}
	return event, nil
}

func (s *Service) nativeUpdateSeriesOccurrence(ctx context.Context, userID, seriesID int64, date string, version int, input CreateEventInput) (Event, error) {
	var result Event
	err := s.pool.InTx(ctx, func(tx pgx.Tx) error {
		record, err := s.readSeries(userID, tx.QueryRow(ctx, `SELECT `+seriesColumns+` FROM day_event_series WHERE id=$1 AND user_id=$2 FOR UPDATE`, seriesID, userID))
		if err != nil {
			return err
		}
		if record.Version != version {
			return httpapi.Conflict("day_event_changed", "Серия уже изменилась, обновите календарь")
		}
		parsed, _ := time.Parse("2006-01-02", date)
		if parsed.Before(record.FirstDate) || parsed.After(record.LastDate) || int(parsed.Weekday()) != record.Weekday {
			return httpapi.NotFound("Занятие не найдено")
		}
		var eventID *int64
		var cancelled bool
		if err := tx.QueryRow(ctx, `SELECT event_id,cancelled FROM day_event_exceptions WHERE series_id=$1 AND occurrence_date=$2 FOR UPDATE`, seriesID, date).Scan(&eventID, &cancelled); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if cancelled {
			return httpapi.NotFound("Занятие отменено")
		}
		if eventID == nil {
			var id int64
			if err := tx.QueryRow(ctx, `SELECT nextval(pg_get_serial_sequence('day_events','id'))`).Scan(&id); err != nil {
				return err
			}
			eventID = &id
		}
		sealed, err := s.sealNative(userID, *eventID, input)
		if err != nil {
			return err
		}
		result, err = s.readNative(userID, tx.QueryRow(ctx, `INSERT INTO day_events(id,user_id,details_sealed,key_id,starts_at,ends_at,all_day)
		 OVERRIDING SYSTEM VALUE VALUES($1,$2,$3,$4,$5,$6,$7)
		 ON CONFLICT(id) DO UPDATE SET details_sealed=excluded.details_sealed,key_id=excluded.key_id,starts_at=excluded.starts_at,ends_at=excluded.ends_at,all_day=excluded.all_day,version=day_events.version+1
		 RETURNING `+nativeColumns, *eventID, userID, sealed.Ciphertext, sealed.KeyID, input.StartsAt, input.EndsAt, input.AllDay))
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO day_event_exceptions(series_id,occurrence_date,event_id,cancelled) VALUES($1,$2,$3,false)
		 ON CONFLICT(series_id,occurrence_date) DO UPDATE SET event_id=excluded.event_id,cancelled=false`, seriesID, date, *eventID); err != nil {
			return err
		}
		result.ID = seriesPrefix + strconv.FormatInt(seriesID, 10) + ":" + date
		result.SeriesID, result.OccurrenceDate, result.SeriesVersion = strconv.FormatInt(seriesID, 10), date, record.Version
		result.Timezone, result.FirstDate, result.LastDate = record.Timezone, record.FirstDate.Format("2006-01-02"), record.LastDate.Format("2006-01-02")
		result.Recurring, result.Editable = true, true
		return s.queueReminder(ctx, tx, userID, result)
	})
	return result, err
}

func (s *Service) nativeCancelSeriesOccurrence(ctx context.Context, userID, seriesID int64, date string, version int) error {
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		record, err := s.readSeries(userID, tx.QueryRow(ctx, `SELECT `+seriesColumns+` FROM day_event_series WHERE id=$1 AND user_id=$2 FOR UPDATE`, seriesID, userID))
		if err != nil {
			return err
		}
		if record.Version != version {
			return httpapi.Conflict("day_event_changed", "Серия уже изменилась, обновите календарь")
		}
		var eventID *int64
		if err := tx.QueryRow(ctx, `SELECT event_id FROM day_event_exceptions WHERE series_id=$1 AND occurrence_date=$2 FOR UPDATE`, seriesID, date).Scan(&eventID); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if eventID != nil {
			if _, err := tx.Exec(ctx, `DELETE FROM day_events WHERE id=$1 AND user_id=$2`, *eventID, userID); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `INSERT INTO day_event_exceptions(series_id,occurrence_date,cancelled) VALUES($1,$2,true)
		 ON CONFLICT(series_id,occurrence_date) DO UPDATE SET cancelled=true,event_id=NULL`, seriesID, date)
		return err
	})
}

func sortNativeEvents(events []Event, limit int) []Event {
	sort.SliceStable(events, func(i, j int) bool {
		if events[i].StartsAt.Equal(events[j].StartsAt) {
			return events[i].ID < events[j].ID
		}
		return events[i].StartsAt.Before(events[j].StartsAt)
	})
	if limit > 0 && len(events) > limit {
		events = events[:limit]
	}
	return events
}
