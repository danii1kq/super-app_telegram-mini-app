# Запуск SruNal на VDS

Весь продукт запускается одним `deploy/docker-compose.yml`. Публичный вход один: HTTPS-домен из `SRUNAL_DOMAIN`. API и статические файлы доступны через Caddy.

## Авторизация

Mini App следует открывать кнопкой `web_app` в боте. Обычная вкладка браузера не получает Telegram initData и показывает переход к боту. Публичный `GET /api/v1/config` возвращает только ссылку на бота. Секретов в ответе нет.

Сервер проверяет HMAC всех полей initData, кроме `hash`, включая современное поле `signature`, и срок действия данных. Неверная подпись не создаёт пользователя. Клиент показывает ошибку и повтор входа. Dev-авторизация на production выключена.

Приветственная кнопка бота открывает HTTPS-домен как `web_app` и не требует зарегистрированного short name. Для пересылаемых `startapp`-ссылок чеков и уведомлений необходимо дополнительно настроить Main Mini App или именованное Mini App в BotFather. URL в BotFather должен совпадать с публичным доменом.

## Встроенный календарь

Без `SRUNAL_DAY_API_URL` SruDay работает непосредственно в API SruNal. Миграция `000033` добавляет личные события с проверкой владельца, длительности и версии. Название, место и прочие детали шифруются ключом контента с привязкой к пользователю и событию. Внешнее подключение не требуется. Старый адаптер остаётся доступен для существующих внешних календарей.

Город погоды выбирается в профиле. Импорт расписания использует отдельный `SRUNAL_DAY_DEEPSEEK_API_KEY`, модель `deepseek-flash`, без размышлений. Ключ чеков SruSplit остаётся отдельным: `SRUNAL_DEEPSEEK_API_KEY`.

## Docgen

Исходный Docgen версии `23a2f7a` включён в `services/docgen/`. Его API, UI, очередь генерации, Cline и навыки входят в образ `deploy/Dockerfile.docgen`. Интерфейс работает на `/docgen/`, включая собственные маршруты, заказы и операторскую панель. Переход из каталога сохраняет подписанные Telegram launch-параметры в URL fragment, они не передаются в HTTP-пути и access log.

Docgen использует отдельную БД `docgen`, роль с собственным паролем и постоянный том файлов `docgen_data`. Его генератор не получает переменные доступа к БД или токен бота: агенту передаётся только разрешённое окружение и ключ модели. Bot polling выключен; разрешена только доставка из очереди, webhook остаётся у SruNal.

Переменные в закрытом `deploy/.env`:

- `SRUNAL_DOCGEN_API_KEY`: отдельный ключ DeepSeek для Cline.
- `SRUNAL_DOCGEN_DATABASE_PASSWORD`: случайный пароль роли `docgen`.
- `SRUNAL_DOCGEN_TOKEN_PEPPER`: случайный секрет токенов заказов.
- `SRUNAL_DOCGEN_ADMIN_CHAT_IDS`: числовые Telegram ID операторов через запятую. Права не выдаются по username.

Модель генерации фиксирована в Compose: `deepseek-flash`, `GENERATOR_THINKING=none`, один агент одновременно. Платёжный сценарий и подтверждение оператором сохранены. Демо-заказы и демо-операторы в production не создаются; примерные номер карты и IBAN удалены. Сохранена платёжная ссылка исходного Docgen, её получателя нужно проверить в панели перед приёмом реальных оплат.

## Обновление

Перед изменением схемы сохранить `pg_dump` основных баз и закрытую резервную копию `.env`. Не удалять тома Docker при обновлении.

```sh
cd /opt/srunal-superapp
git pull --ff-only
docker compose -f deploy/docker-compose.yml build api worker migrate docgen
docker compose -f deploy/docker-compose.yml up -d db
docker compose -f deploy/docker-compose.yml run --rm migrate
docker compose -f deploy/docker-compose.yml up -d docgen-db-init docgen
docker compose -f deploy/docker-compose.yml --profile notifications up -d --no-deps api worker caddy
```

Первый запуск новой установки: `sh deploy/make-env.sh`, заполнение пустых ключей и токена в `.env`, затем команды выше. Существующий `.env` этот скрипт не перезаписывает. Все секреты хранятся только на сервере; `.env`, локальные сборки и зависимости исключены из Git и Docker build context.
