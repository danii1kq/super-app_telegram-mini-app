# SruNal

[English](README.md)

SruNal v0.3.9 работает внутри Telegram Mini App. В нём есть лента, профили, друзья и личный календарь. Открыть приложение можно через [@srunal_bot](https://t.me/srunal_bot). Личные сообщения открываются в Telegram.

В настройках раздел **«Мои ограничения»** показывает ваши скрытые публикации, комментарии и наказания. Там же можно подать апелляцию. В Ленте и SruArt одна кнопка открывает всю ветку ответов.

В Ленте и SruArt можно поделиться постом, комментарием и профилем. Ссылка на комментарий открывает нужный ответ. Раздел **«Активность»** в настройках показывает ответы, заявки в друзья и решения по апелляциям.

| Приложение | Что умеет |
| --- | --- |
| SruDay | Личный календарь, погода и импорт расписания |
| SruDoc (Docgen), v1.0.1 | Заказ, оплата и получение документов |
| SruWork | Заявки на помощь и предложения услуг |
| SruSplit | Совместные чеки, расходы, долги и расчёты |
| SruPulse | Статусы доступности для встреч с друзьями |
| SruTinder | Анкеты, лайки и совпадения |
| SruGame | SruFarm и SruAura |
| SruSkid | Акции магазинов Алматы, сравнение и история цен, списки покупок и уведомления |
| SruArt | Адаптивная лента работ, оформление галереи, этапы создания арта и конкурсы художников |

## Стек и структура

Клиент использует React, Vite, TypeScript, Tailwind CSS и TanStack Query. API написан на Go и работает с PostgreSQL 18. Уведомления доставляет отдельный worker Telegram-бота. Сервисы запускаются через Docker Compose и доступны через Caddy.

| Каталог | Содержимое |
| --- | --- |
| `web/src` | Оболочка Mini App, лента, экраны и общие компоненты |
| `backend` | API, worker уведомлений и команды миграции |
| `db/migrations` | Миграции PostgreSQL |
| `services/docgen` | Клиент и сервер Docgen |
| `deploy` | Compose, Dockerfile и конфигурация Caddy |

## Локальная разработка

Запустите команды из корня репозитория. Vite открывает порт 5173 и проксирует запросы API на порт 8080.

```sh
npm ci --prefix web
npm run dev --prefix web
```

В другом терминале настройте отдельную локальную БД PostgreSQL и окружение API, затем примените миграции и запустите API.

```sh
cd backend
go run ./cmd/migrate -dir ../db/migrations
go run ./cmd/api
```

Укажите адрес локальной БД в `SRUNAL_DATABASE_URL`. Остальные переменные описаны в руководстве по развёртыванию. Пароли БД, токены бота и ключи шифрования храните в окружении или локальных файлах настроек.

Из корня репозитория выполните `npm run build --prefix web` и `go -C backend test ./...`. Для интеграционных тестов укажите отдельную тестовую БД в `SRUNAL_TEST_DATABASE_URL`.

### Локальная нейросеть SruStory

Запустите OpenAI-совместимый сервер модели на loopback. Например, `llama-server --model model.gguf --alias srunal-qwen --host 127.0.0.1 --port 8088 --reasoning off`.

В окружении API задайте `SRUNAL_STORY_LOCAL_URL=http://127.0.0.1:8088/v1` и `SRUNAL_STORY_LOCAL_MODEL=srunal-qwen`. Если сервер требует токен, укажите его в `SRUNAL_STORY_LOCAL_KEY`. Откройте SruStory через обычный `npm run dev --prefix web`. Ходы в этом режиме обрабатывает локальная модель.

### Локальная симуляция SruStory

1. Из корня проекта запустите `python scripts/srustory-simulation.py`. Сценарный ведущий отвечает по-русски через `127.0.0.1:8098`.
2. Укажите отдельную локальную базу в `SRUNAL_DATABASE_URL` и примените миграции. Запустите API с `SRUNAL_ADDR=127.0.0.1:8099`, `SRUNAL_DEV_INSECURE_KEYS=1`, `SRUNAL_DEEPSEEK_BASE_URL=http://127.0.0.1:8098` и тестовым значением `SRUNAL_STORY_DEEPSEEK_API_KEY=story-local-fixture`.
3. Запустите `npm run dev:story --prefix web` и откройте [выбор историй](http://127.0.0.1:5185/apps/game/story).

## Документация

- [Продукт и архитектура](docs/README.md)
- [Источники и обновление каталога SruSkid, уведомления о ценах](docs/16-sruskid.md)
- [Галереи, публикации и конкурсы SruArt](docs/17-sruart.md)
- [Чеки и расчёты SruSplit](docs/srusplit-collaboration.md)
- [Развёртывание на VDS](docs/vds-deployment.md)
