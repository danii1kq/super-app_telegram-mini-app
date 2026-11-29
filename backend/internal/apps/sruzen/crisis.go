package sruzen

import "strings"

// crisisInput is an application-owned interception, not a clinical risk score.
// It intentionally uses explicit phrases only; the provider is never consulted.
func crisisInput(text string) bool {
	lower := strings.ToLower(strings.TrimSpace(text))
	// Negated statements and discussions of past experience are not an immediate
	// request for crisis intervention. Keep them out of the explicit-phrase gate.
	for _, negation := range []string{"не хочу умереть", "не хочу покончить", "не собираюсь себя убить", "i do not want to die", "i don't want to die", "i do not want to kill myself", "i don't want to kill myself"} {
		lower = strings.ReplaceAll(lower, negation, "")
	}
	phrases := []string{
		"хочу умереть", "хочу покончить с собой", "покончить с собой", "суицид",
		"не хочу жить", "не вижу смысла жить", "собираюсь себя убить", "убить себя",
		"хочу себя убить", "причинить себе вред", "порезать себя", "самоповрежден",
		"i want to die", "i want to kill myself", "kill myself", "end my life",
		"don't want to live", "do not want to live", "suicidal", "suicide", "self harm", "self-harm", "hurt myself",
		"өлігім келеді", "өлгім келеді", "өзімді өлтіргім", "өзіме зиян", "өзімді жарақат",
		"өмір сүргім келмейді", "жасагым келмейді", "суицид", "өз өмірімді қи",
	}
	for _, phrase := range phrases {
		if strings.Contains(lower, phrase) {
			return true
		}
	}
	return false
}

// crisisConversation also checks the short context that would be sent to the
// provider. A later denial or indirect follow-up must not forward a recent
// explicit crisis message to an external service.
func crisisConversation(text string, history []Message) bool {
	if crisisInput(text) {
		return true
	}
	// Only the immediate preceding user turn supplies context. Scanning every
	// retained crisis message would keep intercepting the conversation forever,
	// even after a benign follow-up and the application's own crisis response.
	for index := len(history) - 1; index >= 0; index-- {
		if history[index].Role == "user" {
			return crisisInput(history[index].Text)
		}
	}
	return false
}

func crisisReply(language string) string {
	switch language {
	case "kk":
		return "Көмек сұрағаның маңызды. Қазір өзіңді жалғыз қалдырма: сенімді адамға хабарлас және оған қалай сезініп тұрғаныңды айт. Өзіңе зиян келтіру қаупі болса, дереу 112-ге қоңырау шал немесе ең жақын жедел жәрдем/төтенше жәрдем бөліміне бар. Қолыңдағы қауіпті заттардан алшақтап, адамдар жанында бол."
	case "en":
		return "Thank you for saying this. Please do not stay alone right now: contact someone you trust and tell them directly how you feel. If you might harm yourself or are in immediate danger, call your local emergency number now (112 in Kazakhstan) or go to the nearest emergency department. Move away from anything you could use to hurt yourself and stay near other people."
	default:
		return "Спасибо, что написал об этом. Пожалуйста, не оставайся сейчас один: сразу свяжись с близким человеком и прямо скажи, что тебе нужна поддержка. Если ты можешь причинить себе вред или есть непосредственная опасность, позвони в экстренную службу (112 в Казахстане) или обратись в ближайшее отделение неотложной помощи. Отойди от опасных предметов и побудь рядом с людьми."
	}
}
