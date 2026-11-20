package telegram

import (
	"net/url"
	"regexp"
	"strings"
)

var botNamePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{4,31}$`)
var appNamePattern = regexp.MustCompile(`^[A-Za-z0-9_]{3,64}$`)
var startPattern = regexp.MustCompile(`^[A-Za-z0-9_-]{1,512}$`)

func MiniAppURL(botName, shortName string) string {
	if !botNamePattern.MatchString(botName) {
		return ""
	}
	result := "https://t.me/" + botName
	if shortName != "" {
		if !appNamePattern.MatchString(shortName) {
			return ""
		}
		result += "/" + shortName
	}
	return result
}

func NotificationLink(base, route string) string {
	if base == "" {
		return ""
	}
	if route == "/friends/requests" {
		return DeepLink(base, "friends_requests")
	}
	if route == "/friends" {
		return DeepLink(base, "friends")
	}
	if route == "/apps/tinder" {
		return DeepLink(base, "tinder")
	}
	if route == "/apps/skid" {
		return DeepLink(base, "skid")
	}
	if offer, ok := strings.CutPrefix(route, "/apps/skid?offer="); ok && regexp.MustCompile(`^[A-Za-z0-9_-]{1,150}$`).MatchString(offer) {
		link := DeepLink(base, "skid_offer_"+offer)
		if link == "" {
			return DeepLink(base, "skid")
		}
		return link
	}
	if section, ok := strings.CutPrefix(route, "/apps/skid?section="); ok && regexp.MustCompile(`^[a-z]{2,20}$`).MatchString(section) {
		return DeepLink(base, "skid_"+section)
	}
	for _, parameter := range []string{"startapp", "start"} {
		if strings.HasPrefix(route, base+"?"+parameter+"=") {
			return DeepLink(base, strings.TrimPrefix(route, base+"?"+parameter+"="))
		}
	}
	parts := strings.Split(strings.Trim(route, "/"), "/")
	if len(parts) == 4 && parts[0] == "apps" && parts[1] == "split" && parts[3] == "debts" && regexp.MustCompile(`^\d+$`).MatchString(parts[2]) {
		return DeepLink(base, "split_debts_"+parts[2])
	}
	if len(parts) == 5 && parts[0] == "apps" && parts[1] == "split" && parts[3] == "receipts" && regexp.MustCompile(`^\d+$`).MatchString(parts[4]) {
		return DeepLink(base, "split_receipt_"+parts[4])
	}
	return ""
}
func DeepLink(base, payload string) string {
	if base == "" || !startPattern.MatchString(payload) {
		return ""
	}
	address, err := url.Parse(base)
	if err != nil {
		return ""
	}
	if strings.Count(strings.Trim(address.Path, "/"), "/") == 0 {
		if len(payload) > 64 {
			return ""
		}
		return base + "?start=" + url.QueryEscape(payload)
	}
	return base + "?startapp=" + url.QueryEscape(payload)
}
