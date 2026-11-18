// Package skid owns opt-in deal subscriptions and their encrypted notifications.
package skid

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

//go:embed sections.json
var sectionsJSON []byte

type Section struct {
	ID     string            `json:"id"`
	Labels map[string]string `json:"labels"`
}

var Sections = func() []Section {
	var out []Section
	if err := json.Unmarshal(sectionsJSON, &out); err != nil {
		panic(err)
	}
	return out
}()

func ValidSection(id string) bool {
	for _, section := range Sections {
		if section.ID == id {
			return true
		}
	}
	return false
}

type Service struct {
	pool     *postgres.Pool
	delivery *secure.Cipher
	path     string
	now      func() time.Time
	lastHash [32]byte
}

func NewService(pool *postgres.Pool, delivery *secure.Cipher, path string) *Service {
	return &Service{pool: pool, delivery: delivery, path: path, now: time.Now}
}

type Subscriptions struct {
	Sections []string `json:"sections"`
	BotOptIn bool     `json:"bot_opt_in"`
}

func (s *Service) Subscriptions(ctx context.Context, userID int64) (Subscriptions, error) {
	out := Subscriptions{Sections: []string{}}
	if err := s.pool.QueryRow(ctx, `SELECT bot_notifications_opt_in FROM user_settings WHERE user_id=$1`, userID).Scan(&out.BotOptIn); err != nil {
		return out, err
	}
	rows, err := s.pool.Query(ctx, `SELECT section FROM skid_subscriptions WHERE user_id=$1 ORDER BY section`, userID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var section string
		if err := rows.Scan(&section); err != nil {
			return out, err
		}
		out.Sections = append(out.Sections, section)
	}
	return out, rows.Err()
}

func userLock(ctx context.Context, tx pgx.Tx, id int64) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('skid:user:' || $1::text,0))`, strconv.FormatInt(id, 10))
	return err
}

func (s *Service) SetSubscription(ctx context.Context, userID int64, section string, enabled bool) error {
	if !ValidSection(section) {
		return httpapi.BadRequest("invalid_section", "Неизвестный раздел")
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := userLock(ctx, tx, userID); err != nil {
			return err
		}
		statement := `DELETE FROM skid_subscriptions WHERE user_id=$1 AND section=$2`
		if enabled {
			statement = `INSERT INTO skid_subscriptions(user_id,section) VALUES($1,$2) ON CONFLICT DO NOTHING`
		}
		changed, err := tx.Exec(ctx, statement, userID, section)
		if err != nil || changed.RowsAffected() == 0 {
			return err
		}
		// A changed selection must not deliver an old, already queued digest.
		_, err = tx.Exec(ctx, `UPDATE notification_delivery SET state='skipped',last_error='subscriptions changed' WHERE user_id=$1 AND kind='skid.digest' AND state='pending'`, userID)
		return err
	})
}

type Offer struct {
	ID         string     `json:"id"`
	Store      string     `json:"store"`
	Title      string     `json:"title"`
	Section    string     `json:"section"`
	Kind       string     `json:"kind"`
	Price      *int64     `json:"price"`
	Bonus      *int64     `json:"bonus"`
	StartsAt   *string    `json:"startsAt"`
	EndsAt     *string    `json:"endsAt"`
	VerifiedAt *time.Time `json:"verifiedAt,omitempty"`
}
type catalogStore struct {
	ID        string    `json:"id"`
	Status    string    `json:"status"`
	UpdatedAt time.Time `json:"updatedAt"`
}
type Catalog struct {
	Version int            `json:"version"`
	City    string         `json:"city"`
	Stores  []catalogStore `json:"stores"`
	Offers  []Offer        `json:"offers"`
}

func eventKey(offer Offer) string {
	offer.VerifiedAt = nil
	raw, _ := json.Marshal(offer)
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:])
}
func Eligible(offer Offer, now time.Time) bool {
	if offer.Price != nil && (*offer.Price <= 0 || *offer.Price >= 10_000_000_000) {
		return false
	}
	if offer.ID == "" || len(offer.ID) > 150 || offer.Title == "" || len(offer.Title) > 2000 || !ValidSection(offer.Section) {
		return false
	}
	if offer.Kind != "discount" && offer.Kind != "promotion" && offer.Kind != "bonus" {
		return false
	}
	if offer.Kind == "discount" && (offer.Price == nil || *offer.Price <= 0 || *offer.Price >= 10_000_000_000) {
		return false
	}
	if offer.Kind == "bonus" && (offer.Bonus == nil || *offer.Bonus <= 0) {
		return false
	}
	today := now.In(time.FixedZone("Almaty", 5*60*60)).Format("2006-01-02")
	for _, date := range []*string{offer.StartsAt, offer.EndsAt} {
		if date != nil {
			if _, err := time.Parse("2006-01-02", *date); err != nil {
				return false
			}
		}
	}
	return (offer.StartsAt == nil || *offer.StartsAt <= today) && (offer.EndsAt == nil || *offer.EndsAt >= today)
}

// SyncCatalog establishes a baseline on first use, then queues new offers only.
func (s *Service) SyncCatalog(ctx context.Context, raw []byte) error {
	var catalog Catalog
	if len(raw) > 4<<20 {
		return errors.New("skid catalogue too large")
	}
	if err := json.Unmarshal(raw, &catalog); err != nil {
		return err
	}
	if catalog.Version != 1 || catalog.City != "almaty" || len(catalog.Offers) > 5000 {
		return errors.New("invalid skid catalogue")
	}
	now := s.now()
	fresh := map[string]bool{}
	for _, store := range catalog.Stores {
		fresh[store.ID] = store.Status == "ok" && !store.UpdatedAt.IsZero() && now.Sub(store.UpdatedAt) <= 48*time.Hour && store.UpdatedAt.Sub(now) < 5*time.Minute
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('srunal:skid-feed',0))`); err != nil {
			return err
		}
		var initialized bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM skid_seen_offers)`).Scan(&initialized); err != nil {
			return err
		}
		newOffers := []Offer{}
		if _, err := tx.Exec(ctx, `UPDATE skid_current_prices SET available=false`); err != nil {
			return err
		}
		for _, offer := range catalog.Offers {
			current := fresh[offer.Store]
			if offer.VerifiedAt != nil {
				current = !offer.VerifiedAt.IsZero() && now.Sub(*offer.VerifiedAt) <= 48*time.Hour && offer.VerifiedAt.Sub(now) < 5*time.Minute
			}
			if !current || !Eligible(offer, now) {
				continue
			}
			observed := now
			if offer.VerifiedAt != nil {
				observed = *offer.VerifiedAt
			} else {
				for _, store := range catalog.Stores {
					if store.ID == offer.Store {
						observed = store.UpdatedAt
						break
					}
				}
			}
			if err := s.recordPrice(ctx, tx, offer, observed); err != nil {
				return err
			}
			var key string
			err := tx.QueryRow(ctx, `INSERT INTO skid_seen_offers(event_key) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_key`, eventKey(offer)).Scan(&key)
			if errors.Is(err, pgx.ErrNoRows) {
				continue
			}
			if err != nil {
				return err
			}
			newOffers = append(newOffers, offer)
		}
		if _, err := tx.Exec(ctx, `DELETE FROM skid_price_history WHERE observed_at<$1`, now.AddDate(0, 0, -90)); err != nil {
			return err
		}
		if err := s.queuePriceAlerts(ctx, tx, 0); err != nil {
			return err
		}
		if !initialized || len(newOffers) == 0 {
			return nil
		}
		rows, err := tx.Query(ctx, `SELECT DISTINCT s.user_id,u.lang FROM skid_subscriptions s JOIN user_settings u ON u.user_id=s.user_id JOIN users p ON p.id=s.user_id WHERE u.bot_notifications_opt_in AND p.status='active' ORDER BY s.user_id`)
		if err != nil {
			return err
		}
		type recipient struct {
			id   int64
			lang string
		}
		recipients := []recipient{}
		for rows.Next() {
			var r recipient
			if err := rows.Scan(&r.id, &r.lang); err != nil {
				rows.Close()
				return err
			}
			recipients = append(recipients, r)
		}
		err = rows.Err()
		rows.Close()
		if err != nil {
			return err
		}
		for _, r := range recipients {
			if err := userLock(ctx, tx, r.id); err != nil {
				return err
			}
			selected := []string{}
			subs, err := tx.Query(ctx, `SELECT section FROM skid_subscriptions WHERE user_id=$1 AND created_at<=$2 ORDER BY section`, r.id, now)
			if err != nil {
				return err
			}
			for subs.Next() {
				var section string
				if err := subs.Scan(&section); err != nil {
					subs.Close()
					return err
				}
				selected = append(selected, section)
			}
			err = subs.Err()
			subs.Close()
			if err != nil {
				return err
			}
			matched := []Offer{}
			for _, offer := range newOffers {
				for _, section := range selected {
					if offer.Section == section {
						matched = append(matched, offer)
						break
					}
				}
			}
			if len(matched) == 0 {
				continue
			}
			body := digestPayload(matched, r.lang, now)
			payload, err := json.Marshal(body)
			if err != nil {
				return err
			}
			keys := []string{}
			for _, offer := range matched {
				keys = append(keys, eventKey(offer))
			}
			sort.Strings(keys)
			hash := sha256.Sum256([]byte(strings.Join(keys, ":")))
			dedupe := "skid:" + hex.EncodeToString(hash[:])
			sealed, err := s.delivery.Seal(payload, "skid_notice:"+strconv.FormatInt(r.id, 10)+":"+dedupe)
			if err != nil {
				return err
			}
			_, err = tx.Exec(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key,subject) VALUES($1,'skid.digest',$2,$3,$4,'skid') ON CONFLICT(user_id,dedupe_key) DO NOTHING`, r.id, sealed.Ciphertext, sealed.KeyID, dedupe)
			if err != nil {
				return err
			}
		}
		return nil
	})
}

type digest struct {
	OfferID     string   `json:"offer_id,omitempty"`
	TargetPrice *int64   `json:"target_price,omitempty"`
	Text        string   `json:"text"`
	ButtonURL   string   `json:"button_url"`
	ButtonText  string   `json:"button_text"`
	Categories  []string `json:"categories"`
	ExpiresAt   string   `json:"expires_at"`
}

func digestPayload(offers []Offer, lang string, now time.Time) digest {
	counts := map[string]int{}
	for _, offer := range offers {
		counts[offer.Section]++
	}
	labels, categories := []string{}, []string{}
	for _, section := range Sections {
		if count := counts[section.ID]; count > 0 {
			label := section.Labels[lang]
			if label == "" {
				label = section.Labels["ru"]
			}
			labels = append(labels, fmt.Sprintf("%s (%d)", label, count))
			categories = append(categories, section.ID)
		}
	}
	title, button := "Новые предложения в твоих разделах:", "Открыть SruSkid"
	if lang == "kk" {
		title, button = "Таңдалған бөлімдерде жаңа ұсыныстар:", "SruSkid ашу"
	}
	if lang == "en" {
		title, button = "New offers in your sections:", "Open SruSkid"
	}
	lines := []string{"SruSkid · Алматы", title, strings.Join(labels, ", "), ""}
	expiry := now.Add(24 * time.Hour)
	for i, offer := range offers {
		if i < 3 {
			name := []rune(offer.Title)
			if len(name) > 100 {
				name = append(name[:97], '.', '.', '.')
			}
			lines = append(lines, "• "+string(name))
		}
		if offer.EndsAt != nil {
			end, _ := time.ParseInLocation("2006-01-02", *offer.EndsAt, time.FixedZone("Almaty", 5*60*60))
			end = end.AddDate(0, 0, 1)
			if end.Before(expiry) {
				expiry = end
			}
		}
	}
	route := "/apps/skid"
	if len(categories) == 1 {
		route += "?section=" + categories[0]
	}
	return digest{Text: strings.Join(lines, "\n"), ButtonURL: route, ButtonText: button, Categories: categories, ExpiresAt: expiry.UTC().Format(time.RFC3339)}
}

func (s *Service) Run(ctx context.Context) {
	tick := time.NewTicker(3 * time.Minute)
	defer tick.Stop()
	sync := func() {
		file, err := os.Open(s.path)
		if err != nil {
			slog.Warn("skid catalogue unavailable")
			return
		}
		raw, err := io.ReadAll(io.LimitReader(file, (4<<20)+1))
		closeErr := file.Close()
		if err != nil {
			return
		}
		if closeErr != nil {
			return
		}
		hash := sha256.Sum256(raw)
		if hash == s.lastHash {
			return
		}
		if err := s.SyncCatalog(ctx, raw); err != nil {
			slog.Error("skid subscriptions", "err", err)
			return
		}
		s.lastHash = hash
	}
	sync()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			sync()
		}
	}
}
