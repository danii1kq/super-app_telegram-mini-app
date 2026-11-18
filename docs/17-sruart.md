# SruArt

SruArt is a separate artist space at `/apps/art`, available from the app catalogue. It shares the SruNal session and image-processing infrastructure, but never imports private social posts, attachments, reactions or follows.

## First release

- Explore and Following use a vertical, one-artwork-per-screen feed. Explore shows newest publications first, not a personalized recommendation score.
- A post starts with the finished artwork. A small pencil badge appears only when there are additional images. Horizontal scrolling opens sketches/process stages; vertical scrolling opens the next publication. Images use `contain` in the feed, with an enlarged viewer on tap.
- Authors choose the first image and arrange the remaining process images before publishing. Up to six images, title, optional caption, tags and one custom gallery section.
- Tags support Cyrillic and other Unicode letters, numbers and underscores, are lowercase and deduplicated. Clicking a tag filters Explore; searching `#tag` uses an exact tag filter. Text search covers titles, captions and tags, with artist-name results alongside.
- Likes, comments, author follows and private saves persist on the server. Following is independent of the main SruNal social network. Follower/following lists open from the gallery counters. Only the current viewer's saves can be queried.
- The bottom navigation is Feed, Add, My gallery. Contests open from the star in the header; saves from the feed bookmark or the own gallery.

## Gallery appearance

An artist can set their display name, bio, style tags, commission/personal/collaboration status, avatar, banner and background image. Artists with an existing Telegram username and commission status can show a Telegram contact button. SruArt does not process commission payments.

Banner format is 1500 × 500 px, displayed at 3:1. The editor downloads a PNG guide at those dimensions. Uploaded art belongs to the artist; no stock works or invented artists are inserted into the production feed.

Profiles support three header arrangements, three avatar shapes, banner positioning and fit, background textures and photo opacity, custom colors and fonts. Choose from four artwork layouts and adjust spacing, corners, borders, and title visibility. Five presets are available as starting points. Authors can add a tagline and up to four labeled HTTPS links. Sections can have descriptions and covers from the author's published work. Profile blocks can be reordered, and optional blocks can be hidden without deleting their content.

Desktop editing has a side preview; mobile editing has a preview button. Appearance stays inside the artist gallery. The feed and app navigation retain SruNal tokens and controls.

Design read: Extension mode, artist portfolio inside the existing SruNal shell. Brand fidelity 10/10 (shared Inter, tokens, Material Symbols), variance 3/10 (customization confined to profiles), motion 2/10 (native scroll snapping and short press feedback), density 4/10 (one primary work), asset dependence 9/10 (real uploaded work, honest empty states). Shared 44 px controls, 8 px spacing rhythm and reduced-motion handling apply. Existing routes and app order remain intact.

## Contests

Organizers can attach task references before publishing a contest or add them from its page while it remains open. Up to five files are allowed, at most 10 MiB each and 25 MiB combined. Supported formats are JPEG, PNG, WebP, PDF, DOCX, UTF-8 TXT, PSD and ZIP. Participants can download the original files using authenticated requests. Unpublished files remain visible to their uploader. Creating the contest and attaching staged files is atomic. Migration `000048_art_contest_files` adds storage for these attachments, sharing the 200 MiB account quota with artwork images.

An authenticated user can create a title, drawing task and deadline from one minute to ninety days ahead. Each account can enter one of its own published works and cast one vote for another author. Repeating the same entry is idempotent; entering a second work is rejected. Voting again changes the vote, without adding a second vote. The server locks the contest and checks the database clock after acquiring the lock; entries and votes close together at the deadline.

The highest vote total wins. Ties use original artwork publication time, then ID. Banned/inactive artists do not receive the winning spot; blocking an artist does not choose a different winner for each viewer. An unavailable winning artwork is not opened. Removing a work removes its entry and votes. There are no automated prizes or bot notifications.

## Storage and access

Migrations `000046_art` and `000047_art_indexes` create separate `art_*` tables and indexes. The standard migration command applies both before the new API is started.

- Every API and media route requires a SruNal bearer session.
- Published works/profile images are visible to signed-in users, respecting account state, bans and both directions of existing social blocks. Unpublished images are visible only to their uploader.
- Uploads use the shared bounded image-processing slots and inspect decoded bytes. Only JPEG, PNG and WebP are accepted, up to 10 MiB, 16 megapixels and 8192 px per side. Images are re-encoded with metadata removed and a maximum 2560 px edge. PNG/WebP art is stored as PNG to preserve transparency and linework; JPEG uses the existing feed normalization.
- Image bytes are encrypted using the existing content cipher and per-image/owner associated data. JSON carries metadata, never base64 images or bearer tokens. Browser object URLs are released when images leave the nearby viewport or unmount.
- Upload, publish and profile updates serialize on the owner row. An image can be attached only by its owner, once, and cannot simultaneously be a profile image and a post image. Publishing all frames is one transaction.
- Per-account SruArt image quota is 200 MiB. Abandoned, unreferenced uploads older than one day are removed on that account's next upload. Referenced profile images and published work do not expire.
- Deleting a work is owner-only, cascades through its media/reactions/comments/entries, and clears its pin/section-cover references. Removing a section leaves its works in the gallery without a section.
- Profile settings are structured and validated. No uploaded HTML, script, remote image URL or custom CSS is executed.

Current storage uses Postgres, consistent with existing app media. Move gallery bytes to object storage when the gallery's size warrants it. General SruNal bans/mutes/blocks are honored; SruArt-specific moderation queue integration is not part of this first local release. Contest voting is account-based, not a claim of protection against multiple Telegram accounts.

## Local check

```powershell
# From web
npm run build
node --experimental-strip-types --test src/apps/art/model.test.ts

# From backend, with an isolated PostgreSQL database
$env:SRUNAL_TEST_DATABASE_URL = '<local disposable PostgreSQL DSN>'
go test ./internal/apps/art ./internal/app
```

Integration tests create a separate schema and exercise real SQL migrations, unpublished-media privacy, cross-account ownership, private saves, follower lists, blocking, profile appearance references, concurrent publication, deletion cleanup, contest voting and deadlines. No Telegram messages are sent.

Local preview: `http://127.0.0.1:5184/apps/art`, with the API at `127.0.0.1:8080`. Live HTTP checks cover the Vite proxy, development session, default gallery and feed. Browser/real-device visual and gesture acceptance remains to be done. No production migrations, deployment, push or merge are performed by starting the local preview.
