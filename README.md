# @srunal_bot

[Русская версия](readme-ru.md)

Source code is available under the [MIT License](LICENSE). Third-party materials keep their own terms, including [bundled fonts](shared/fonts/README.md) and the [Docgen presentation skill](services/docgen/backend/skills/pptx/LICENSE.txt).

A super app made for friends: a Telegram Mini App with a social feed, profiles, friends, a personal calendar, shared expenses, games, art and more. Open it from [@srunal_bot](https://t.me/srunal_bot). Direct messages open in Telegram.

**New in v0.5.4** 🎄 From December 15 through January 10, **Today** shows a winter postcard. The countdown changes to a greeting at local midnight on January 1. Turn off the New Year theme under **Settings → Appearance** to keep the regular look. The greeting in the feed opens the release notes and can be dismissed.

**FORUMST** sends confirmation requests to [@srunal_bot](https://t.me/srunal_bot) when you open the Telegram link from its website. Check the request and profile in the private chat before approving. Decline any request you didn't start. The bot sends your decision, Telegram ID and username to FORUMST.

**Today** shows upcoming calendar events, SruWork deadlines and unread activity in one private screen. Its quick actions open event creation, receipt upload and SruWork forms. Imported SruDay timetables can repeat weekly until a chosen semester end, with individual class exceptions. SruPulse supports voting for two or three meeting times, SruArt compares the final image with a process stage, and SruSplit reuses per-account expense templates stored on the device. The feed is the starting tab. Settings let you choose the light theme, the dark theme or follow Telegram.

Open **My restrictions** in Settings to see your hidden posts, comments and penalties or submit an appeal. In the feed and SruArt, one button opens the whole reply branch.

Share posts, comments and profiles from the feed and SruArt. Comment links open the exact reply. **Activity** in Settings shows replies, friend requests and appeal decisions.

| App | What it does |
| --- | --- |
| SruDay | Personal calendar, weather and timetable import |
| SruDoc (Docgen), v1.0.1 | Document orders, payment and delivery |
| SruWork | Requests for help and offers from service providers |
| SruSplit | Shared receipts, expenses, debts and settlements |
| SruPulse | Availability updates for making plans with friends |
| SruTinder | Profiles, likes and matches |
| SruGame | SruFarm and SruAura |
| SruSkid | Almaty grocery offers, price comparison and history, shopping lists and price alerts |
| SruArt | Responsive artwork feed, customizable galleries, process images and artist contests |
| SruZen, ALPHA | Everyday support, guided practices, private chats and optional memory |

SruZen is available to administrators and invited accounts. It keeps new chats encrypted for 90 days after the last activity. Open the left panel for chat history, guided practices and memory settings. Crisis resources appear in the conversation when needed. Administrators manage access. Administrators and moderators can check the provider configuration. [SruZen setup and data handling](docs/sruzen-alpha.md)

Switch the feed between all posts, friends and private bookmarks. Find public posts by text or author name, and edit the text of your own posts. Post text drafts resume on the same device. Add a SruWork deadline to your personal SruDay calendar and choose an optional Telegram reminder.

Loaded feed photos are kept in memory while the app is open. When you return, available photos reuse the downloaded bytes. Access to restricted photos is checked before display.

Main tabs remember where you left off while the app is open. The feed keeps your filter and search, and the calendar keeps your selected day and month.

On phones, swipe sideways across the content or bottom bar to switch between the five main tabs. Swiping the calendar grid changes the month. When your device uses reduced motion, tabs switch instantly.

In **All** and **Friends**, **Show new posts** lets you open fresh posts when you are ready. Follow a discussion and open its first unread reply from **Activity**. Publish public polls with one or more answers, an optional closing date and a choice of who can see voters' names.

In the calendar, **Share week** previews the selected classes and events before sending them to a Telegram chat or copying the text. Include personal events and locations when you choose to share them.

**When shall we meet?** finds free time on the selected day. Choose two or three slots and invite people to vote in SruPulse. The calendar passes only the selected time slots to the vote.

Organizers can reschedule a meeting before it starts. Invitees receive the new invitation from [@srunal_bot](https://t.me/srunal_bot) and can confirm again from **Today → Needs my response**. That section also shows SruPulse votes that need a response.

Feed polls refresh their results at closing time. Voters with bot notifications enabled receive a link to the results. Open the news section in Settings to read official announcements, or turn on the separate Telegram subscription. [Notification settings and delivery](docs/08-bot-notifications.md)

Post authors can pin one top-level comment. A post draft keeps its poll and photo when you switch tabs while the app is open. SruArt restores the feed position, filter and search when you return to the feed.

## Stack and layout

The client uses React, Vite, TypeScript, Tailwind CSS and TanStack Query. The Go API uses PostgreSQL 18. A separate worker delivers Telegram bot notifications. Docker Compose runs the services behind Caddy.

| Directory | Contents |
| --- | --- |
| `web/src` | Mini App shell, feed, app screens and shared UI |
| `backend` | API, notification worker and migration commands |
| `db/migrations` | PostgreSQL migrations |
| `services/docgen` | Docgen frontend and backend |
| `deploy` | Compose, Dockerfiles and Caddy configuration |

## Local development

Run these commands from the repository root. The Vite dev server runs on port 5173 and proxies API requests to port 8080.

```sh
npm ci --prefix web
npm run dev --prefix web
```

In another terminal, configure a disposable PostgreSQL database and the API environment, then run the migrations and start the API.

```sh
cd backend
go run ./cmd/migrate -dir ../db/migrations
go run ./cmd/api
```

Set `SRUNAL_DATABASE_URL` for the local database. Follow the deployment guide for the remaining environment settings. Keep database credentials, bot tokens and encryption keys in environment variables or local environment files.

On a Compose deployment, run `sh ./prepare-zen-env.sh` from `deploy/` before `docker compose run --rm migrate`. Restart the API after the migration completes. [VDS deployment](docs/vds-deployment.md)

From the repository root, run `npm run build --prefix web` and `go -C backend test ./...`. For PostgreSQL integration tests, point `SRUNAL_TEST_DATABASE_URL` at a disposable database.

## Documentation

In 50 cold starts per version and scenario, v0.5.2 reached a p95 of 1,252 ms for the feed and 1,652 ms for a direct post link. The v0.5.0 baseline was 1,231 ms and 1,649 ms. The new release transferred 1.3% fewer bytes before showing the feed and 2.7% fewer before showing the post. Returning to the feed reused downloaded photos in the browser test.

- [Product and architecture](docs/README.md)
- [Startup benchmark for v0.5.0](docs/performance-v0.5.0.json)
- [Startup benchmark for v0.5.2](docs/performance-v0.5.2.json)
- [Startup benchmark for v0.4.10](docs/performance-v0.4.10.json)
- [SruSkid sources, catalogue refresh and price alerts](docs/16-sruskid.md)
- [SruArt galleries, publishing and contests](docs/17-sruart.md)
- [SruSplit receipts and settlements](docs/srusplit-collaboration.md)
- [VDS deployment](docs/vds-deployment.md)
