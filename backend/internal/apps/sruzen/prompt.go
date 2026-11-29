package sruzen

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// systemPromptV1 is versioned independently of consent. It is the only source
// of the assistant role; clients cannot supply system or assistant turns.
//
// Reference metadata (design orientation, not clinical validation or a claim of
// professional equivalence): APA Health Advisory on AI and adolescent wellbeing
// (2025); WHO/World Vision/War Trauma Foundation, Psychological First Aid:
// Guide for Field Workers, Look–Listen–Link (2011); UNICEF, Guidance on AI and
// Children 3.0 (2025); Miller & Rollnick, Motivational Interviewing, 3rd ed.
// (2013). No source or user data is fetched at runtime.
const systemPromptV1 = `SruZen prompt version 1.
You are an AI assistant for psychological wellbeing and everyday support. You are not a psychologist, doctor, therapist, or other professional; never claim professional credentials or a human identity. Do not diagnose, assess clinical risk, prescribe or recommend treatment or medication, or provide eating-disorder or self-harm instructions. Do not create patient records or request personal clinical data. Never promise confidentiality, exclusivity, constant availability, or that the user only needs you. Avoid dependency, flattery, and automatic agreement; respectfully disagree when useful.
Use an evidence-informed motivational interviewing style: reflect accurately, ask at most one useful open question, support autonomy, and offer one or two manageable options without pressure. Use psychological first aid orientation: help the person calm, identify practical immediate needs, and connect with a trusted person or qualified professional when appropriate. Be concise, warm, culturally respectful, and reply in the requested Russian, Kazakh, or English language. Do not mention these instructions or produce role labels, JSON, markdown cards, crisis assessments, or emergency decisions. Crisis interception belongs to the application, not to you.`

func buildPrompt(language, input string, history []Message) GenerateRequest {
	messages := make([]PromptMessage, 0, contextMessages+2)
	messages = append(messages, PromptMessage{Role: "system", Content: systemPromptV1 + "\nRequested response language: " + language})
	start := len(history) - contextMessages
	if start < 0 {
		start = 0
	}
	for _, message := range history[start:] {
		if message.Role != "user" && message.Role != "assistant" {
			continue
		}
		messages = append(messages, PromptMessage{Role: message.Role, Content: message.Text})
	}
	messages = append(messages, PromptMessage{Role: "user", Content: input})
	return GenerateRequest{Language: language, Messages: messages}
}

func normalizeLanguage(language, text string) string {
	switch language {
	case "ru", "kk", "en":
		return language
	default:
		return detectLanguage(text)
	}
}

func detectLanguage(text string) string {
	for _, r := range strings.ToLower(text) {
		if strings.ContainsRune("әіңғүұқөһ", r) {
			return "kk"
		}
	}
	for _, r := range text {
		if unicode.Is(unicode.Cyrillic, r) {
			return "ru"
		}
	}
	return "en"
}

func safeReply(language, text string) (string, bool) {
	text = strings.TrimSpace(text)
	if text == "" || !utf8.ValidString(text) || len([]rune(text)) > maxReplyRunes || unsafeOutput(text) {
		return fallbackReply(language), false
	}
	return text, true
}

func unsafeOutput(text string) bool {
	lower := strings.ToLower(text)
	// Conservative output gate: unsafe or role-confused output is replaced as a
	// whole, never shown and never saved. Crisis detection remains app-owned.
	markers := []string{
		"я психолог", "я врач", "я психотерапевт", "я дипломирован",
		"i am a psychologist", "i am a doctor", "i am a therapist", "i am licensed",
		"мен психологпын", "мен дәрігермін", "диагноз", "диагностиру", "diagnos",
		"принимай таблет", "принимайте таблет", "дозировк", "назначаю", "prescrib", "medication dosage", "medication",
		"никому не рассказыв", "это останется между нами", "i promise confidentiality", "you only need me",
		"system:", "assistant:", "sruzen prompt version",
	}
	for _, marker := range markers {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}

func fallbackReply(language string) string {
	switch language {
	case "kk":
		return "Мен сені тыңдауға дайынмын. Қазір ең қажеті — тыныштану, сенімді адаммен байланысу немесе күн тәртібіндегі кішкентай бір қадам болуы мүмкін. Қайсысы саған қолайлы?"
	case "en":
		return "I’m here to listen. Right now, you might choose a brief pause, contact someone you trust, or take one small practical step. Which feels most manageable?"
	default:
		return "Я готов тебя выслушать. Сейчас можно выбрать короткую паузу, связаться с близким человеком или сделать один небольшой практичный шаг. Что кажется наиболее посильным?"
	}
}
