# Service cost

What each Pilely service charges, on top of an app's traffic (`https://pam.pilely.app/pricing/traffic.md`), and how storage is counted. Part of `https://pam.pilely.app/pricing.md`. Everything here is charged to the app's owner, whoever makes the call: a visitor, a signed-in user, the app's own server or the owner.

"GB" is 1,024 × 1,024 × 1,024 bytes.

## Per service

| Service | Price |
| --- | --- |
| `@simple_db` (database; the README at `simple-db.pilely.app`) | $0.00000267 per call (**$2.67 per million**), plus its response bytes at $0.30 per GB, plus the read and write units it uses: **$0.00000052 per read unit**, **$0.0000026 per write unit** |
| `@simple_db` files (a `file` column: uploaded images, attachments) | an **upload about $0.00002**: its `upload/start` call plus an upload fee of $0.0000174, whatever the file's size (the record write that attaches it is an ordinary write); a **download link $0.0000048** for each file link `file_urls` adds to `records/get` / `records/list`, on top of that call, or about $0.0000077 for a `download` call (the call and its one link), whatever the file's size |
| `@simple_db_v3` (database on SQLite, one database file per app; the README at `simple-db-v3.pilely.app`) | no fixed per-call fee and no read or write units: each call pays its response bytes at $0.30 per GB, plus $0.00000133 for each database lookup the service itself makes to serve it (**$1.33 per million**). An ordinary record call makes none and pays only its bytes |
| `@simple_db_v3` files (a `file` column) | priced as `@simple_db`'s: an upload fee of $0.0000174 on each `upload/start`, whatever the file's size, on top of that call; a **download link $0.0000048** for each file link `file_urls` adds to `records/get` / `records/list`, on top of that call. It has no `download` call |
| `@simple_email` | $0.00000267 per call, plus **$0.00133 per recipient** ($1.33 per 1,000 emails) |
| `@simple_group` (who belongs) | $0.00000267 per call |
| `@simple_env` (an app server's settings) | $0.00000133 per call, plus its response bytes at $0.30 per GB; deleting is free |
| `@simple_workspace` | $0.00000133 for each database call a request or an open message stream makes (**$1.33 per million**), plus its response bytes at $0.30 per GB. A `messages/subscribe` pays one database call more, for the stream's ticket check. An open stream nobody posts to makes no database calls and pays only its bytes |
| `@simple_limiter`, `@simple_payment`, `@simple_wss`, `@simple_agent` | free |

A call the service refuses (not found, not allowed, over a limit, out of balance) pays no per-call fee and no bytes,
except on `@simple_workspace` and `@simple_db_v3`. On `@simple_workspace`, once a caller is admitted to a workspace,
every answer it gets pays its database calls and bytes, an unknown room's not-found and the `429` for a stream past the
agent's cap included. On `@simple_db_v3`, every call the service admits pays its bytes and database lookups whatever
the answer, errors included (a request it cannot read, a record that changed meanwhile, a limit passed); only its
plain `404` (nothing there, or a caller it does not admit), a `401`, and the refusals for a balance at $0 or storage
over the allowance are free.

### Database units (`@simple_db`)

Only `@simple_db` has units; `@simple_db_v3` has none, and its records count only as the bytes of the app's database file (Storage, below). On `@simple_db`, reading and writing records also uses units, and the units are what grow with records' size and number:

- **A write** (create, update, delete) uses one write unit for each 1 KB of the record written, and the same again for each of its table's sorts (the orders the table can be listed in, chosen when it is created): a small record's write on a table with only creation order (the default) is about **2 write units** (about $0.0000052), on a table with no sorts 1, on a table with three sorts 4. A write refused because the record changed meanwhile, or is not the caller's to change, pays only the units it used.
- **A read** uses one read unit for each 4 KB read, and an ordinary read counts half: reading a few small records is about **half a read unit**. A read asked to be strictly up to date (`consistent: true`) costs twice as much.
- **A filtered list pays for every row it read**, including rows the filter dropped. On a big table, a filter that keeps few rows still pays for all the rows it went through. The exception is a range on the column the list is sorted by (`where` with `gte`, `lt`, `between` and the like, creation time on a newest-first list included): it reads, and pays for, only the rows in the range. A count (`count: true`) pays for the rows it read, like a list.
- **Adding a sort to a table that holds rows** writes every row once to fill it in, and removing one rewrites every row that held it; both pay their units.

### Servers (`@simple_server`)

For an app that needs an always-running server:

| What | Price |
| --- | --- |
| A running server | **$0.0073 an hour**, about **$0.175 a day** or $5.25 for 30 days, charged at the start of each hour it runs |
| A build | $0.0049 a minute, rounded up |
| Server and build logs | $0.71 per GB written |
| A running server's share of the server network's traffic record (its flow log) | $0.70 per GB, charged every hour: what the record took in that hour, split across the running servers by how much of it each one's connections wrote. It grows with the server's connections: a quiet server's share is small, a server opening thousands of connections a second pays much more |
| The server's own internet traffic (what it downloads and sends to other sites) | sending: $0.45 per GB, or $0.30 over IPv6; receiving: $0.15 per GB, free over IPv6 |
| A build's internet traffic | sending: $0.19 per GB, or $0.13 over IPv6; receiving: $0.064 per GB, free over IPv6 |

The server's answers to the app's users are app traffic, priced on the traffic page. The live server price is the `price` object on the service's `status` answer. A server is stopped when the balance reaches $0 at the end of its paid hour. Adding a server, raising the number of servers, or starting a build needs a balance of at least 10 hours of one server (`https://pam.pilely.app/pricing.md`, The balance).

### Frontend builds from a chat (`mcp.pilely.app`)

An AI chat connected through the `mcp.pilely.app` connector builds and publishes a frontend app with `build_publish` (`npm ci`, `npm run build`, then `dist/` published as the app's new version). A build is charged to the app's owner exactly as a server build is, at the build prices in the Servers table above: its build minutes (rounded up, charged when it ends, passed or failed), its internet traffic (mostly downloading the app's packages) and its logs, both charged hourly, about an hour after the build. On top of those, its file operations in Pilely's storage, at the same build margin:

| What | Price |
| --- | --- |
| Each file write or listing (the build listing the app's files, uploading each `dist/` file, the output check's listing; and each starter file written when `create_app` makes the app) | $0.0000064 |
| Each file read (the build downloading each of the app's files, each output file read to publish it) | $0.00000051 |

Publishing the output stores and charges its files as any published bundle's are (Storage, below), including the $0.000015 for each file, counted once when the version goes live rather than about 30 minutes after an upload starts. Starting a build needs the same balance as a server build (10 hours of one server) and storage left in the allowance. A refused `build_publish` (a balance too low to start, no storage left, a build of the app already in flight, a backend app) starts nothing and costs nothing. `get_build` shows what a build has been charged so far (`credits_charged`), and it grows as the hourly traffic and log charges land.

Example: a 2-minute build that downloads 50 MB of packages over IPv4 and publishes 10 files costs about **$0.013**: $0.0098 of build minutes, about $0.0031 of traffic, about $0.0001 of file operations, $0.00015 for the 10 bundle files, and a build log of a few KB costs well under $0.0001.

## Storage

Storage is never charged by time. What the owner's apps keep counts against the account's allowance: 1 GB free, or 100 GB for each $5-a-month pack while the subscription is paid up. An account found over its allowance is warned by email each day for 7 days and its apps and data are blocked until it is back within it; nothing is deleted (`https://pam.pilely.app/pricing.md`, Storage).

It is counted in **pilely GB**, which is not file size: a byte counts for more or less depending on where it is kept.

| What is kept | How it counts | Fits in 1 pilely GB |
| --- | --- | --- |
| Uploaded files, app files, icons, source snapshots, cloud code (an app's source files kept through the `mcp.pilely.app` connector, with the starter files it began with, its note and its last build's output) | 1 GB of files = 0.43 pilely GB | about 2.3 GB of files |
| A server's built program and build cache | 1 GB = 0.66 pilely GB | about 1.5 GB |
| `@simple_db` database records | each record's billed size, `(1 + its table's number of sorts) × (its size + 100 bytes)`, counts 2.86 times | about 0.35 GB of billed size: about 940,000 records of 100 bytes on tables with only creation order (the default: one sort); about 1.9 million with no sorts, about 470,000 with three |
| A `@simple_db_v3` database: the app's one SQLite database file, holding its tables, records and indexes (its uploaded files count as files, above) | 1 GB of the file = 6.0 pilely GB. The file's size is measured within about 5 minutes of a write | about 0.17 GB of database file |
| Server settings, workspace data | 1 GB = 7.1 pilely GB | about 0.14 GB |
| Group members | about 2.1 KB each | about 500,000 members |

A website app's files are kept once and count once, public or not: a public app's files live only on Pilely's public CDN. A published bundle counts the bytes that actually arrived, from about 30 minutes after its upload started; files it listed but never uploaded count nothing, and an upload that is never published is removed and counts nothing. After an update, the replaced version counts for 24 more hours, until it is removed. Each bundle file that arrives also costs $0.000015 (**$15 per million files**), charged at the same time, published or not: a 30-file app costs about $0.00045 to publish.

Cloud code, the source files an AI chat writes through the `mcp.pilely.app` connector, counts its files' sizes as they are written, edited and deleted, and stops counting when the app is deleted. It includes the starter files `create_app` copies into a new app, the app's note (up to 3 MB) and the output of the app's last build, kept in `_pilely_builds/` until the next build replaces it. When the owner moves the app to their computer, its source and note are saved as a source snapshot, which counts like any source snapshot; the moved cloud code keeps counting until the daily cleanup deletes it, more than 3 days after the move, and then stops counting. The connector's file tools (listing, reading, writing, editing, deleting) have no per-call fee, but the connector is not free: writing the starter files when an app is created and every build are charged, as Frontend builds from a chat (above) sets out. A new app, a write, an edit or a note write that would take the account over its allowance is refused (`storage_exceeded`) and writes nothing.

The account's allowance and what it has used: `POST https://pilely.pilely.app/subscription` (`storage`).

## Example: a public blog

The blog keeps its posts in `@simple_db`. The traffic of one visit is on the traffic page: about $0.000018. The same visit lists the three newest posts once:

| Part | Cost |
| --- | --- |
| Traffic (shell, app files, 3 photo download links) | $0.0000176 |
| One database list of 3 small posts with `file_urls`: call, about half a read unit, 5 KB back | $0.0000044 |
| **One visit** | **about $0.000022** |

That is about **$0.022 per 1,000 visits**, so **one $10 pack covers about 460,000 visits**: a blog read 10,000 times a month costs about $0.22 a month to serve.

The owner writing a post with three photos: one record (about $0.0000079 with its call) and three uploads ($0.000061), about **$0.00007** a post.

Storage: three 2 MB photos are 6 MB of files, about 2.6 MB of pilely storage; the post's record is under 1 KB. About **390 posts** like that fit in the free 1 GB.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.