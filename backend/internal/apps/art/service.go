// Package art owns public artist galleries. Private social posts are never reused.
package art

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/danii1kq/srunal/internal/platform/httpapi"
	"github.com/danii1kq/srunal/internal/platform/postgres"
	"github.com/danii1kq/srunal/internal/platform/secure"
	"github.com/jackc/pgx/v5"
)

type Service struct {
	pool    *postgres.Pool
	content *secure.Cipher
}

func NewService(pool *postgres.Pool, content *secure.Cipher) *Service { return &Service{pool, content} }

// $1 is always the viewer; u is the owner of the selected public content.
const visibleUser = `u.status='active' AND NOT EXISTS (
 SELECT 1 FROM user_restrictions r WHERE r.user_id=u.id AND r.kind='ban'
 AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 AND NOT EXISTS (SELECT 1 FROM social_blocks b WHERE
 (b.blocker_id=$1 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$1))`

// VisibleUserSQL checks art visibility for viewer $1 and owner alias u.
const VisibleUserSQL = visibleUser

// VisiblePostSQL also requires a publication alias p.
const VisiblePostSQL = `p.hidden_at IS NULL AND ` + VisibleUserSQL

func writable(ctx context.Context, tx pgx.Tx, user int64) error {
	var allowed bool
	err := tx.QueryRow(ctx, `SELECT status='active' AND NOT EXISTS (SELECT 1 FROM user_restrictions r
 WHERE r.user_id=users.id AND r.revoked_at IS NULL AND (r.expires_at IS NULL OR r.expires_at>now()))
 FROM users WHERE id=$1 FOR UPDATE`, user).Scan(&allowed)
	if err != nil {
		return err
	}
	if !allowed {
		return httpapi.Forbidden("Публикация временно недоступна")
	}
	return nil
}
func (s *Service) personVisible(ctx context.Context, viewer, owner int64) error {
	var ok bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users u WHERE u.id=$2 AND `+visibleUser+`)`, viewer, owner).Scan(&ok)
	if err != nil {
		return err
	}
	if !ok {
		return httpapi.NotFound("Галерея не найдена")
	}
	return nil
}
func id(value string) (int64, error) {
	n, err := strconv.ParseInt(value, 10, 64)
	if err != nil || n <= 0 || strconv.FormatInt(n, 10) != value {
		return 0, httpapi.BadRequest("invalid_id", "Некорректный ID")
	}
	return n, nil
}
func textOK(value string, max int) bool { return len([]rune(value)) <= max }
func tags(values []string) ([]string, error) {
	if len(values) > 10 {
		return nil, httpapi.BadRequest("invalid_tags", "Не больше 10 тегов")
	}
	result := []string{}
	seen := map[string]bool{}
	for _, value := range values {
		value = strings.ToLower(strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(value), "#")))
		if value == "" {
			continue
		}
		if !textOK(value, 32) {
			return nil, httpapi.BadRequest("invalid_tags", "Тег до 32 символов")
		}
		for _, r := range value {
			if !unicode.IsLetter(r) && !unicode.IsNumber(r) && r != '_' {
				return nil, httpapi.BadRequest("invalid_tags", "В тегах допустимы буквы, цифры и подчёркивание")
			}
		}
		if !seen[value] {
			seen[value] = true
			result = append(result, value)
		}
	}
	return result, nil
}

type Section struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Cover       string `json:"cover"`
	Description string `json:"description"`
}
type Link struct {
	Label string `json:"label"`
	URL   string `json:"url"`
}
type Theme struct {
	Background        string `json:"background"`
	Text              string `json:"text"`
	Accent            string `json:"accent"`
	Font              string `json:"font"`
	Layout            string `json:"layout"`
	Radius            int    `json:"radius"`
	Border            bool   `json:"border"`
	Header            string `json:"header"`
	AvatarShape       string `json:"avatar_shape"`
	BannerFit         string `json:"banner_fit"`
	BannerX           *int   `json:"banner_x"`
	BannerY           *int   `json:"banner_y"`
	Pattern           string `json:"pattern"`
	BackgroundOpacity *int   `json:"background_opacity"`
	Gap               *int   `json:"gap"`
	HideTitles        bool   `json:"hide_titles"`
	BackgroundStyle   string `json:"background_style"`
	PanelStyle        string `json:"panel_style"`
	BannerHeight      string `json:"banner_height"`
}
type Settings struct {
	Name            string    `json:"name"`
	Tagline         string    `json:"tagline"`
	Bio             string    `json:"bio"`
	Tags            []string  `json:"tags"`
	Status          string    `json:"status"`
	Avatar          string    `json:"avatar"`
	Banner          string    `json:"banner"`
	BackgroundImage string    `json:"background_image"`
	Pinned          string    `json:"pinned"`
	Sections        []Section `json:"sections"`
	Blocks          []string  `json:"blocks"`
	HiddenBlocks    []string  `json:"hidden_blocks"`
	Links           []Link    `json:"links"`
	Theme           Theme     `json:"theme"`
}

func defaults() Settings {
	p := Settings{
		Tags: []string{}, Sections: []Section{}, Blocks: []string{"bio", "pinned", "categories", "gallery", "links"},
		Theme: Theme{Background: "#f6f3ed", Text: "#292822", Accent: "#2481cc", Font: "sans", Layout: "grid", Radius: 16},
	}
	completeAppearance(&p)
	return p
}

// Settings saved before these controls existed may omit them on both reads and writes.
func completeAppearance(p *Settings) {
	t := &p.Theme
	if t.Header == "" {
		t.Header = "classic"
	}
	if t.AvatarShape == "" {
		t.AvatarShape = "circle"
	}
	if t.BannerFit == "" {
		t.BannerFit = "cover"
	}
	if t.Pattern == "" {
		t.Pattern = "none"
	}
	if t.BackgroundStyle == "" {
		t.BackgroundStyle = "solid"
	}
	if t.PanelStyle == "" {
		t.PanelStyle = "classic"
	}
	if t.BannerHeight == "" {
		t.BannerHeight = "classic"
	}
	if t.BannerX == nil {
		t.BannerX = new(50)
	}
	if t.BannerY == nil {
		t.BannerY = new(50)
	}
	if t.BackgroundOpacity == nil {
		t.BackgroundOpacity = new(22)
	}
	if t.Gap == nil {
		t.Gap = new(14)
	}
	if p.HiddenBlocks == nil {
		p.HiddenBlocks = []string{}
	}
	if p.Links == nil {
		p.Links = []Link{}
	}
	if p.Sections == nil {
		p.Sections = []Section{}
	}
	if p.Tags == nil {
		p.Tags = []string{}
	}
}

var hexColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
var sectionID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,48}$`)

func validateSettings(p *Settings) error {
	completeAppearance(p)
	p.Name = strings.TrimSpace(p.Name)
	p.Tagline = strings.TrimSpace(p.Tagline)
	p.Bio = strings.TrimSpace(p.Bio)
	if !textOK(p.Name, 80) || !textOK(p.Bio, 1000) {
		return httpapi.BadRequest("invalid_profile", "Имя до 80, описание до 1000 символов")
	}
	if !textOK(p.Tagline, 100) {
		return httpapi.BadRequest("invalid_tagline", "Подпись до 100 символов")
	}
	var err error
	p.Tags, err = tags(p.Tags)
	if err != nil {
		return err
	}
	if p.Status != "" && p.Status != "commissions" && p.Status != "personal" && p.Status != "collab" {
		return httpapi.BadRequest("invalid_status", "Выберите статус")
	}
	t := p.Theme
	if !hexColor.MatchString(t.Background) || !hexColor.MatchString(t.Text) || !hexColor.MatchString(t.Accent) ||
		(t.Font != "sans" && t.Font != "serif" && t.Font != "mono") ||
		(t.Layout != "grid" && t.Layout != "large" && t.Layout != "masonry" && t.Layout != "uniform") || t.Radius < 0 || t.Radius > 32 ||
		(t.Header != "classic" && t.Header != "centered" && t.Header != "minimal") ||
		(t.AvatarShape != "circle" && t.AvatarShape != "rounded" && t.AvatarShape != "square") ||
		(t.BannerFit != "cover" && t.BannerFit != "contain") ||
		(t.Pattern != "none" && t.Pattern != "dots" && t.Pattern != "grid" && t.Pattern != "paper") ||
		(t.BackgroundStyle != "solid" && t.BackgroundStyle != "gradient" && t.BackgroundStyle != "glow") ||
		(t.PanelStyle != "classic" && t.PanelStyle != "framed" && t.PanelStyle != "open") ||
		(t.BannerHeight != "classic" && t.BannerHeight != "compact" && t.BannerHeight != "tall" && t.BannerHeight != "hidden") ||
		*t.BannerX < 0 || *t.BannerX > 100 || *t.BannerY < 0 || *t.BannerY > 100 ||
		*t.BackgroundOpacity < 0 || *t.BackgroundOpacity > 70 || *t.Gap < 8 || *t.Gap > 32 {
		return httpapi.BadRequest("invalid_theme", "Проверьте оформление")
	}
	if len(p.Sections) > 12 {
		return httpapi.BadRequest("invalid_sections", "До 12 разделов")
	}
	seen := map[string]bool{}
	for i, c := range p.Sections {
		c.Name = strings.TrimSpace(c.Name)
		c.Description = strings.TrimSpace(c.Description)
		if !sectionID.MatchString(c.ID) || c.Name == "" || !textOK(c.Name, 40) || seen[c.ID] {
			return httpapi.BadRequest("invalid_sections", "Проверьте названия разделов")
		}
		if !textOK(c.Description, 120) {
			return httpapi.BadRequest("invalid_sections", "Описание раздела до 120 символов")
		}
		seen[c.ID] = true
		p.Sections[i] = c
	}
	if err := completeBlockOrder(p); err != nil {
		return err
	}
	seen = map[string]bool{}
	for _, b := range p.HiddenBlocks {
		if (b != "bio" && b != "pinned" && b != "categories" && b != "links") || seen[b] {
			return httpapi.BadRequest("invalid_hidden_blocks", "Проверьте скрытые блоки")
		}
		seen[b] = true
	}
	if err := validateLinks(p.Links); err != nil {
		return err
	}
	for _, v := range []string{p.Avatar, p.Banner, p.BackgroundImage, p.Pinned} {
		if v != "" {
			if _, err = id(v); err != nil {
				return err
			}
		}
	}
	return nil
}

func completeBlockOrder(p *Settings) error {
	invalid := httpapi.BadRequest("invalid_blocks", "Проверьте порядок блоков")
	if len(p.Blocks) != 4 && len(p.Blocks) != 5 {
		return invalid
	}
	seen := map[string]bool{}
	for _, b := range p.Blocks {
		if (b != "bio" && b != "pinned" && b != "categories" && b != "gallery" && b != "links") || seen[b] {
			return invalid
		}
		seen[b] = true
	}
	if len(p.Blocks) == 4 {
		if seen["links"] {
			return invalid
		}
		p.Blocks = append(p.Blocks, "links")
	}
	return nil
}

func validateLinks(links []Link) error {
	if len(links) > 4 {
		return httpapi.BadRequest("invalid_links", "До 4 ссылок в профиле")
	}
	for i, link := range links {
		link.Label = strings.TrimSpace(link.Label)
		link.URL = strings.TrimSpace(link.URL)
		if link.Label == "" || !textOK(link.Label, 60) || !textOK(link.URL, 500) || strings.ContainsRune(link.URL, '\\') || strings.IndexFunc(link.URL, func(r rune) bool { return unicode.IsControl(r) || unicode.IsSpace(r) }) >= 0 {
			return httpapi.BadRequest("invalid_links", "Укажите подпись до 60 символов и действительную ссылку HTTPS")
		}
		parsed, err := url.Parse(link.URL)
		if err != nil || parsed.Scheme != "https" || parsed.Hostname() == "" || parsed.User != nil {
			return httpapi.BadRequest("invalid_links", "Укажите действительную ссылку HTTPS без логина и пароля")
		}
		link.URL = parsed.String()
		links[i] = link
	}
	return nil
}

type Person struct {
	ID        int64  `json:"id,string"`
	Name      string `json:"name"`
	Avatar    string `json:"avatar"`
	Following bool   `json:"following"`
}
type Profile struct {
	ID        int64    `json:"id,string"`
	Username  string   `json:"username"`
	Settings  Settings `json:"settings"`
	Followers int      `json:"followers"`
	Following int      `json:"following"`
	Posts     int      `json:"posts"`
	Followed  bool     `json:"followed"`
}

func (s *Service) Profile(ctx context.Context, viewer, owner int64) (Profile, error) {
	var p Profile
	p.ID = owner
	p.Settings = defaults()
	var raw []byte
	var fallback string
	err := s.pool.QueryRow(ctx, `SELECT u.public_name,coalesce(u.username,''),a.settings,
 (SELECT count(*) FROM art_follows WHERE author_id=u.id),
 (SELECT count(*) FROM art_follows WHERE follower_id=u.id),
 (SELECT count(*) FROM art_posts WHERE author_id=u.id AND hidden_at IS NULL),
 EXISTS(SELECT 1 FROM art_follows WHERE author_id=u.id AND follower_id=$1)
 FROM users u LEFT JOIN art_profiles a ON a.user_id=u.id WHERE u.id=$2 AND `+visibleUser, viewer, owner).
		Scan(&fallback, &p.Username, &raw, &p.Followers, &p.Following, &p.Posts, &p.Followed)
	if errors.Is(err, pgx.ErrNoRows) {
		return p, httpapi.NotFound("Галерея не найдена")
	}
	if err != nil {
		return p, err
	}
	if len(raw) > 0 {
		if err = json.Unmarshal(raw, &p.Settings); err != nil {
			return p, err
		}
		completeAppearance(&p.Settings)
		if err = completeBlockOrder(&p.Settings); err != nil {
			return p, fmt.Errorf("invalid saved SruArt block order for user %d", owner)
		}
	}
	if p.Settings.Name == "" {
		p.Settings.Name = fallback
	}
	return p, nil
}
func (s *Service) SaveProfile(ctx context.Context, owner int64, p Settings) error {
	if err := validateSettings(&p); err != nil {
		return err
	}
	return s.pool.InTx(ctx, func(tx pgx.Tx) error {
		if err := writable(ctx, tx, owner); err != nil {
			return err
		}
		for _, v := range []string{p.Avatar, p.Banner, p.BackgroundImage} {
			if v == "" {
				continue
			}
			n, _ := id(v)
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_media WHERE id=$1 AND owner_id=$2 AND post_id IS NULL)`, n, owner).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return httpapi.BadRequest("invalid_media", "Изображение недоступно")
			}
		}
		for _, v := range append([]string{p.Pinned}, sectionCovers(p.Sections)...) {
			if v == "" {
				continue
			}
			n, err := id(v)
			if err != nil {
				return err
			}
			var ok bool
			if err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_posts WHERE id=$1 AND author_id=$2)`, n, owner).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return httpapi.BadRequest("invalid_post", "Выберите свою опубликованную работу")
			}
		}
		raw, err := json.Marshal(p)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `INSERT INTO art_profiles(user_id,settings)VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings,updated_at=now()`, owner, raw)
		if err != nil {
			return err
		}
		sections := []string{}
		for _, c := range p.Sections {
			sections = append(sections, c.ID)
		}
		_, err = tx.Exec(ctx, `UPDATE art_posts SET section='' WHERE author_id=$1 AND section<>'' AND NOT(section=ANY($2::text[]))`, owner, sections)
		return err
	})
}
func sectionCovers(sections []Section) []string {
	result := []string{}
	for _, c := range sections {
		result = append(result, c.Cover)
	}
	return result
}
func (s *Service) Follow(ctx context.Context, viewer, owner int64, enabled bool) error {
	if viewer == owner {
		return httpapi.BadRequest("self_follow", "Нельзя подписаться на себя")
	}
	if err := s.personVisible(ctx, viewer, owner); err != nil {
		return err
	}
	if enabled {
		_, err := s.pool.Exec(ctx, `INSERT INTO art_follows VALUES($1,$2) ON CONFLICT DO NOTHING`, viewer, owner)
		return err
	}
	_, err := s.pool.Exec(ctx, `DELETE FROM art_follows WHERE follower_id=$1 AND author_id=$2`, viewer, owner)
	return err
}
func (s *Service) People(ctx context.Context, viewer, owner int64, kind, q string, before int64) ([]Person, error) {
	if kind != "search" && kind != "followers" && kind != "following" {
		return nil, httpapi.BadRequest("invalid_kind", "Выберите список")
	}
	if !textOK(q, 80) {
		return nil, httpapi.BadRequest("invalid_query", "Слишком длинный запрос")
	}
	if owner != 0 {
		if err := s.personVisible(ctx, viewer, owner); err != nil {
			return nil, err
		}
	}
	rows, err := s.pool.Query(ctx, `SELECT u.id,coalesce(nullif(a.settings->>'name',''),u.public_name),coalesce(a.settings->>'avatar',''),
 EXISTS(SELECT 1 FROM art_follows f WHERE f.author_id=u.id AND f.follower_id=$1)
 FROM users u LEFT JOIN art_profiles a ON a.user_id=u.id
 WHERE `+visibleUser+` AND ($5::bigint=0 OR u.id<$5)
 AND (($3='search' AND a.user_id IS NOT NULL) OR EXISTS(SELECT 1 FROM art_follows f WHERE
 ($3='followers' AND f.author_id=$2 AND f.follower_id=u.id) OR ($3='following' AND f.follower_id=$2 AND f.author_id=u.id)))
 AND ($4='' OR position(lower($4) in lower(coalesce(nullif(a.settings->>'name',''),u.public_name)))>0)
 ORDER BY u.id DESC LIMIT 21`, viewer, owner, kind, q, before)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []Person{}
	for rows.Next() {
		var p Person
		if err = rows.Scan(&p.ID, &p.Name, &p.Avatar, &p.Following); err != nil {
			return nil, err
		}
		result = append(result, p)
	}
	return result, rows.Err()
}
