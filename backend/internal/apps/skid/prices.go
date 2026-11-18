package skid

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"time"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/jackc/pgx/v5"
)

var offerIDPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,150}$`)

type Watch struct {
	OfferID     string `json:"offer_id"`
	Title       string `json:"title"`
	Store       string `json:"store"`
	TargetPrice int64  `json:"target_price"`
	Price       int64  `json:"price"`
	Available   bool   `json:"available"`
}
type Watches struct {
	Watches  []Watch `json:"watches"`
	BotOptIn bool    `json:"bot_opt_in"`
}
type PricePoint struct {
	At    time.Time `json:"at"`
	Price int64     `json:"price"`
}
type History struct {
	Points  []PricePoint `json:"points"`
	Minimum *int64       `json:"minimum"`
}

func (s *Service) Watches(ctx context.Context, userID int64) (Watches, error) {
	out := Watches{Watches: []Watch{}}
	if err := s.pool.QueryRow(ctx, `SELECT bot_notifications_opt_in FROM user_settings WHERE user_id=$1`, userID).Scan(&out.BotOptIn); err != nil {
		return out, err
	}
	rows, err := s.pool.Query(ctx, `SELECT w.offer_id,p.title,p.store,w.target_price,p.price,p.available AND p.expires_at>$2 FROM skid_price_watches w JOIN skid_current_prices p ON p.offer_id=w.offer_id WHERE w.user_id=$1 ORDER BY p.title,w.offer_id`, userID, s.now())
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var watch Watch
		if err := rows.Scan(&watch.OfferID, &watch.Title, &watch.Store, &watch.TargetPrice, &watch.Price, &watch.Available); err != nil {
			return out, err
		}
		out.Watches = append(out.Watches, watch)
	}
	return out, rows.Err()
}

func (s *Service) SetWatch(ctx context.Context, userID int64, id string, target *int64) error {
	if !offerIDPattern.MatchString(id) || target != nil && (*target <= 0 || *target >= 10_000_000_000) {
		return httpapi.BadRequest("invalid_price_watch", "Укажите товар и корректную цену")
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := userLock(ctx, tx, userID); err != nil {
			return err
		}
		changed := false
		if target == nil {
			tag, err := tx.Exec(ctx, `DELETE FROM skid_price_watches WHERE user_id=$1 AND offer_id=$2`, userID, id)
			if err != nil {
				return err
			}
			changed = tag.RowsAffected() > 0
		} else {
			var valid bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM skid_current_prices WHERE offer_id=$1 AND available AND expires_at>$2)`, id, s.now()).Scan(&valid); err != nil {
				return err
			}
			if !valid {
				return httpapi.NotFound("Актуальная цена товара недоступна")
			}
			var count int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM skid_price_watches WHERE user_id=$1 AND offer_id<>$2`, userID, id).Scan(&count); err != nil {
				return err
			}
			if count >= 100 {
				return httpapi.BadRequest("watch_limit", "Можно отслеживать до 100 товаров")
			}
			tag, err := tx.Exec(ctx, `INSERT INTO skid_price_watches(user_id,offer_id,target_price) VALUES($1,$2,$3) ON CONFLICT(user_id,offer_id) DO UPDATE SET target_price=EXCLUDED.target_price,triggered=false,version=skid_price_watches.version+1 WHERE skid_price_watches.target_price<>EXCLUDED.target_price`, userID, id, *target)
			if err != nil {
				return err
			}
			changed = tag.RowsAffected() > 0
		}
		if changed {
			if _, err := tx.Exec(ctx, `UPDATE notification_delivery SET state='skipped',last_error='price watch changed' WHERE user_id=$1 AND kind='skid.price' AND subject=$2 AND state='pending'`, userID, "skid:price:"+id); err != nil {
				return err
			}
		}
		if target != nil {
			return s.queuePriceAlerts(ctx, tx, userID)
		}
		return nil
	})
}

func (s *Service) History(ctx context.Context, id string) (History, error) {
	out := History{Points: []PricePoint{}}
	if !offerIDPattern.MatchString(id) {
		return out, httpapi.BadRequest("invalid_offer", "Некорректный товар")
	}
	since := s.now().AddDate(0, 0, -30)
	rows, err := s.pool.Query(ctx, `SELECT observed_at,price FROM (SELECT observed_at,price FROM skid_price_history WHERE offer_id=$1 AND observed_at>=$2 AND observed_at<=$3 ORDER BY observed_at DESC LIMIT 120) p ORDER BY observed_at`, id, since, s.now().Add(5*time.Minute))
	if err != nil {
		return out, err
	}
	for rows.Next() {
		var point PricePoint
		if err := rows.Scan(&point.At, &point.Price); err != nil {
			rows.Close()
			return out, err
		}
		out.Points = append(out.Points, point)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, err
	}
	err = s.pool.QueryRow(ctx, `SELECT min(price) FROM skid_price_history WHERE offer_id=$1 AND observed_at>=$2 AND observed_at<=$3`, id, since, s.now().Add(5*time.Minute)).Scan(&out.Minimum)
	return out, err
}

func (s *Service) recordPrice(ctx context.Context, tx pgx.Tx, offer Offer, observed time.Time) error {
	if offer.Price == nil {
		return nil
	}
	expires := observed.Add(48 * time.Hour)
	if offer.EndsAt != nil {
		end, _ := time.ParseInLocation("2006-01-02", *offer.EndsAt, time.FixedZone("Almaty", 5*60*60))
		end = end.AddDate(0, 0, 1)
		if end.Before(expires) {
			expires = end
		}
	}
	_, err := tx.Exec(ctx, `WITH saved AS (INSERT INTO skid_current_prices(offer_id,title,store,price,observed_at,expires_at,available) VALUES($1,$2,$3,$4,$5,$6,true) ON CONFLICT(offer_id) DO UPDATE SET title=EXCLUDED.title,store=EXCLUDED.store,price=EXCLUDED.price,observed_at=EXCLUDED.observed_at,expires_at=EXCLUDED.expires_at,available=true WHERE EXCLUDED.observed_at>=skid_current_prices.observed_at RETURNING offer_id) INSERT INTO skid_price_history(offer_id,observed_at,price) VALUES($1,$5,$4) ON CONFLICT DO NOTHING`, offer.ID, offer.Title, offer.Store, *offer.Price, observed, expires)
	return err
}

func (s *Service) queuePriceAlerts(ctx context.Context, tx pgx.Tx, userID int64) error {
	rows, err := tx.Query(ctx, `SELECT user_id,offer_id FROM skid_price_watches WHERE ($1::bigint=0 OR user_id=$1) ORDER BY user_id,offer_id`, userID)
	if err != nil {
		return err
	}
	type key struct {
		user  int64
		offer string
	}
	keys := []key{}
	for rows.Next() {
		var k key
		if err := rows.Scan(&k.user, &k.offer); err != nil {
			rows.Close()
			return err
		}
		keys = append(keys, k)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	now := s.now()
	for _, k := range keys {
		if err := userLock(ctx, tx, k.user); err != nil {
			return err
		}
		var title, lang, status string
		var target, price int64
		var available, triggered, allowed bool
		var expires time.Time
		err := tx.QueryRow(ctx, `SELECT p.title,w.target_price,p.price,p.available AND p.expires_at>$3,w.triggered,u.bot_notifications_opt_in,u.lang,a.status,p.expires_at FROM skid_price_watches w JOIN skid_current_prices p ON p.offer_id=w.offer_id JOIN user_settings u ON u.user_id=w.user_id JOIN users a ON a.id=w.user_id WHERE w.user_id=$1 AND w.offer_id=$2`, k.user, k.offer, now).Scan(&title, &target, &price, &available, &triggered, &allowed, &lang, &status, &expires)
		if err == pgx.ErrNoRows {
			continue
		}
		if err != nil {
			return err
		}
		if !available || price > target {
			if _, err := tx.Exec(ctx, `UPDATE skid_price_watches SET triggered=false WHERE user_id=$1 AND offer_id=$2`, k.user, k.offer); err != nil {
				return err
			}
			continue
		}
		if triggered || !allowed || status != "active" {
			continue
		}
		if _, err := tx.Exec(ctx, `UPDATE notification_delivery SET state='skipped',last_error='newer price alert' WHERE user_id=$1 AND kind='skid.price' AND subject=$2 AND state='pending'`, k.user, "skid:price:"+k.offer); err != nil {
			return err
		}
		var version, sequence int64
		if err := tx.QueryRow(ctx, `UPDATE skid_price_watches SET triggered=true,alert_count=alert_count+1 WHERE user_id=$1 AND offer_id=$2 RETURNING version,alert_count`, k.user, k.offer).Scan(&version, &sequence); err != nil {
			return err
		}
		limit := fmt.Sprintf("%d.%02d ₸", target/100, target%100)
		message, button := "Цена достигла твоего порога "+limit+". Открой предложение, чтобы проверить цену и наличие.", "Посмотреть товар"
		if lang == "en" {
			message, button = "The price reached your target of "+limit+". Open the offer to check price and availability.", "View product"
		}
		if lang == "kk" {
			message, button = "Баға "+limit+" шегіне жетті. Баға мен қолжетімділікті ұсыныстан тексер.", "Тауарды қарау"
		}
		if len([]rune(title)) > 180 {
			title = string([]rune(title)[:180]) + "…"
		}
		if expires.After(now.Add(24 * time.Hour)) {
			expires = now.Add(24 * time.Hour)
		}
		body := digest{Text: "SruSkid\n" + title + "\n" + message, ButtonURL: "/apps/skid?offer=" + k.offer, ButtonText: button, ExpiresAt: expires.UTC().Format(time.RFC3339), OfferID: k.offer, TargetPrice: &target}
		raw, err := json.Marshal(body)
		if err != nil {
			return err
		}
		dedupe := fmt.Sprintf("skid:price:%s:%d:%d", k.offer, version, sequence)
		sealed, err := s.delivery.Seal(raw, "skid_notice:"+strconv.FormatInt(k.user, 10)+":"+dedupe)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO notification_delivery(user_id,kind,payload_sealed,payload_key_id,dedupe_key,subject) VALUES($1,'skid.price',$2,$3,$4,$5) ON CONFLICT(user_id,dedupe_key) DO NOTHING`, k.user, sealed.Ciphertext, sealed.KeyID, dedupe, "skid:price:"+k.offer); err != nil {
			return err
		}
	}
	return nil
}
