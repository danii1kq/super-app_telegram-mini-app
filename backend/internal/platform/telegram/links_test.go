package telegram

import (
	"strings"
	"testing"
)

func TestNotificationLinksAreTelegramMiniAppLinks(t *testing.T) {
	base := MiniAppURL("srunal_test_bot", "app")
	if NotificationLink(base, "/apps/split/42/debts") != "https://t.me/srunal_test_bot/app?startapp=split_debts_42" {
		t.Fatal("invalid debt link")
	}
	if NotificationLink(base, "/apps/split/42/receipts/17") != "https://t.me/srunal_test_bot/app?startapp=split_receipt_17" {
		t.Fatal("invalid receipt link")
	}
	if NotificationLink(base, "/apps/skid?section=sweets") != "https://t.me/srunal_test_bot/app?startapp=skid_sweets" || NotificationLink(base, "/apps/skid") != "https://t.me/srunal_test_bot/app?startapp=skid" {
		t.Fatal("invalid skid link")
	}
	for _, value := range []string{"https://evil.test", "javascript:alert(1)", "/apps/split/../debts", "/apps/skid?section=sweets&redirect=evil", "/apps/skid?section=../"} {
		if NotificationLink(base, value) != "" {
			t.Fatal("unsafe link", value)
		}
	}
	if MiniAppURL("https://evil.test", "") != "" || DeepLink("", "payload") != "" {
		t.Fatal("invalid base accepted")
	}
}

func TestBotStartLinksWorkWithoutRegisteredMiniApp(t *testing.T) {
	base := MiniAppURL("srunal_test_bot", "")
	if got := NotificationLink(base, "/apps/skid?offer=arzan-product-42"); got != "https://t.me/srunal_test_bot?start=skid_offer_arzan-product-42" {
		t.Fatal(got)
	}
	if NotificationLink(base, "/apps/skid?offer=../../evil") != "" {
		t.Fatal("unsafe product link accepted")
	}
	if got := NotificationLink(base, "/apps/tinder"); got != "https://t.me/srunal_test_bot?start=tinder" {
		t.Fatal(got)
	}
	if got := NotificationLink(base, "/apps/split/42/debts"); got != "https://t.me/srunal_test_bot?start=split_debts_42" {
		t.Fatal(got)
	}
	if DeepLink(base, strings.Repeat("a", 65)) != "" {
		t.Fatal("bot start payload exceeds Telegram limit")
	}
}
