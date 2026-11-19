# SruNal

[English](README.md)

SruNal v0.3.0 (Beta) работает внутри Telegram Mini App. В нём есть лента, профили, друзья и личный календарь. Открыть приложение можно через [@srunal_bot](https://t.me/srunal_bot). Личные сообщения открываются в Telegram.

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
| SruArt (Beta) | Лента работ, оформление галереи, этапы создания арта и конкурсы художников |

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

## Документация

- [Продукт и архитектура](docs/README.md)
- [Источники и обновление каталога SruSkid, уведомления о ценах](docs/16-sruskid.md)
- [Галереи, публикации и конкурсы SruArt](docs/17-sruart.md)
- [Чеки и расчёты SruSplit](docs/srusplit-collaboration.md)
- [Развёртывание на VDS](docs/vds-deployment.md)
