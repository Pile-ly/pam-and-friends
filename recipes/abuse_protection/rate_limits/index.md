# Rate limits

Cap how often people call what an app exposes, so one user, one script or one busy day cannot run up the owner's bill. A rate limit is a `simple_limiter` **policy**: a host, a method, a path pattern, a counter key (`user`, `ip` or `all`) and a strategy. Root counts every matching call before it reaches the service or the app's server, and refuses one over the limit with `429 rate_limited` and a `Retry-After` header. Policies are free, a refused call is not billed, and the owner is never counted. No server is needed: a frontend-only app limits its `simple_db` tables and its `simple_email` template sends, and an app with a backend limits its own routes the same way.

## What it fits

Every app where someone other than the owner writes, reads or sends something the owner pays for:

- A table signed-in users or signed-out visitors create rows in: posts, comments, votes, sign-ups, submissions.
- File uploads and image downloads: every upload and every file link is billed to the owner.
- Public reads of a busy table, which a script could page through over and over.
- A page's template send to the owner, which `simple_email` caps only per app per day, not per caller.
- A backend's routes, above all one that spends money for each call: a model API, an SMS, a paid lookup (`https://pam.pilely.app/recipes/server/secret_key_proxy`).

Not here: making a script solve a puzzle for each call, which a limit does not do (`https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`); who may call at all, which is the table's policies, the template's groups or the app's access mode (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`). A limit only says how often an allowed caller may call.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| `simple_limiter` | The owner's policies: `name`, `host`, `app_id`, `method`, `path`, `key`, `strategy` | The owner (`policies/list`); root, which enforces them | The owner's agent: `create` and `disable`, never update |
| Root | One counter per policy and subject (a user, an IP, or the whole route) | | Every counted call |
| The limited targets | A `simple_db` or `simple_db_v3` table's record and file routes, a `simple_email` template send, a backend app's own routes | | |

**The four hosts a policy can name** (`https://simple-limiter.pilely.app/README.md` → `## Auth`):

| `host` | `app_id` | `path` | Typical target |
| --- | --- | --- | --- |
| `simple-db.pilely.app` | optional; if sent, the path's app id | `/apps/<pile_id>/...`, with the app's literal id | `records/create`, `records/list`, `records/*/get`, `records/*/update`, `files/<column>/upload/start`, `records/*/files/<column>/download` of one table, or `tables/*/...` for all of them |
| `simple-db-v3.pilely.app` | optional; if sent, the path's app id | `/apps/<pile_id>/...`, with the app's literal id | `records/create`, `records/list`, `records/*/get`, `records/*/update`, `records/*/delete`, `files/<column>/upload/start` of one table, or `tables/*/...` for all of them. There is no file download route: a file is read through the link `records/list` and `records/get` answer (`https://simple-db-v3.pilely.app/README.md`) |
| `simple-email.pilely.app` | required, the app's id | `/accounts/<pile_id>/templates/*/send`, or one template's id in place of `*` | the template send a page makes |
| `<label>.pilely.app`, the app's own host | absent or `null` | any pattern, such as `/api/**` | a backend app's routes; a custom domain bound to the app is covered too |

`*` matches one path segment and `**` the rest (last segment only). A policy matches a call's method exactly; `simple_db`, `simple_db_v3` and `simple_email` answer only `POST`. Any other host, other `simple-*` hosts included, is `400 unsupported_host`: there is no policy on `simple_group` or `simple_env`.

**Who is counted** (`### Who is counted`). The owner is never counted, on any host and with any credential, and the owner's calls use up none of an `all` counter the visitors share; the app's own backend server is never counted either. Everyone else who reaches the target through the policy's app is: a signed-in user by `user`, `ip` or `all`, a signed-out visitor (the anonymous token) by `ip` or `all` only. A `user` key never counts a signed-out visitor, so a table or a send open to them needs an `ip` and an `all` policy. On the shared hosts a call through another app, or through no app, is not counted, and `simple_db`, `simple_db_v3` and `simple_email` refuse such a non-owner anyway. On the app's own host every non-owner is counted, through any app or none.

**The key:**

- `user`: one counter per signed-in user. The fair limit for a signed-in feature.
- `ip`: one counter per client IP, signed in or not. The only per-person limit for signed-out visitors; people behind one office or school network share it, so set it above one person's honest use.
- `all`: one counter for the whole route. The ceiling: what the owner is willing to pay for that route per hour, day or month, whoever calls.

**The strategy** (`### POST /policies/create`):

- `fixed_window`: at most `limit` calls per `window_secs`, one of `1`, `10`, `60`, `3600`, `86400`, `604800` (7 days) or `2592000` (30 days). The window opens at the subject's first counted call and resets when it ends, so a 30-day window is never a calendar month (`### How a window counts`). Refused calls count too.
- `token_bucket`: `burst` calls at once, refilled at `rate_per_sec`. Suits a route a person may call a few times in a row, then slowly.

**When several policies match**, every one that counts the caller counts the call, and the call is refused when any one is over (`### When a policy refuses a request`). So stack them: a short `user` window against bursts, a daily `user` window against a slow drip, an `ip` window for signed-out visitors, and an `all` ceiling.

**Policies are immutable.** There is no update, reset or re-enable: to change a limit, disable the policy (`### POST /policies/{policy_id}/disable`) and create its replacement, which starts every count from zero. Both take effect before the call answers.

**What a refused caller gets.** `429` with `{"ok": false, "code": "rate_limited", "reason": "too many requests — retry later"}` and `Retry-After` in seconds, from root, before the service or the server sees the call. A gated app still answers its `404` first. In a page, a `@pilely/*` hook's error is a `PilelyError` with `code` `"rate_limited"`; its hooks never retry a 4xx. `PilelyError` does not carry `Retry-After`, and a browser does not show a page that header on a response from another host, so a page waits a fixed while and says "try again later"; an agent or a server reads the header.

## Access setup

**The app:** any `access_mode`. A limit adds nothing to who may call; it only counts those the app already admits.

**Limiter policies,** one call each to `https://simple-limiter.pilely.app/policies/create`, with a token for `simple_limiter` itself (`### POST /policies/create`). The example is a public photo board: signed-in users post with an image, everyone reads, a signed-in user can report a post with a template send to the owner, and an optional backend answers `POST /api/caption` with a model API.

- `posts` `records/create`: `user`, 5 per minute and 50 per day; `all`, 2,000 per day.
- `posts` `records/*/update` and `records/*/delete`: `user`, 30 per hour.
- `posts` `files/image/upload/start`: `user`, 20 per day; `all`, 1,000 per day. Each upload is billed whatever its size.
- `posts` `records/list` and `records/*/get`: `ip`, 600 per hour, well above one person browsing; each page with `file_urls` also pays one link per image.
- `posts` `records/*/files/image/download`: `ip`, 300 per minute.
- The report template send: `user`, 3 per hour; `all`, 150 per day, below the app's daily send cap so the owner's new-row emails still get through (`https://simple-email.pilely.app/README.md` → `## Limits`).
- On the backend's host, `POST /api/caption`: `user`, a `token_bucket` of burst 3 at one call per minute; `user`, 200 per 30 days, as each user's spending cap; `all`, 2,000 per day.

The numbers are examples: size each policy to what one honest person does, and each `all` to what the owner will pay (`## What it costs the owner`).

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes with no `--as` (the login token), `simple_limiter` with a token for that service itself (no `--as`). The app's tables, template and routes exist already, from the recipe that built them.

1. **Find the app's id and host** (`https://pilely.app/README.md` → `### POST /~/apps/list`); `pile_id` is `<pile_id>` below and `host` is `<label>.pilely.app`, and the backend's are `<api label>.pilely.app`:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/list '{"limit": 50}' --json
   ```

2. **List the policies already there** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/list`), so nothing is created twice; an owner has room for 50 active policies across all their apps:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/list '{"limit": 200}' --json
   ```

3. **Limit the table** (`### Limiting a simple_db table`):

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "posts per user per minute", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "posts per user per day", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 50, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "posts per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 2000, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "post edits per user", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/*/update", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "post deletes per user", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/*/delete", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 3600}
   }'
   ```

4. **Limit the uploads and the reads:**

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "image uploads per user", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/files/image/upload/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 20, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "image uploads per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/files/image/upload/start", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 1000, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "post lists per ip", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/list", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 600, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "post gets per ip", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/*/get", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 600, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "image downloads per ip", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/*/files/image/download", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 60}
   }'
   ```

5. **Limit the template send** (`### Limiting simple_email sends`); `app_id` is required on this host:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "reports per user", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 3, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "reports per day, all", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/accounts/<pile_id>/templates/*/send", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 150, "window_secs": 86400}
   }'
   ```

   Never limit the freestyle send `/accounts/<pile_id>/send`: only the app's server makes it and the server is never counted, so such a policy counts nothing. Its frequency is the server's own code, under the freestyle cap of 500 recipients per app per UTC day.

6. **Limit the backend's route**, on its own host, with no `app_id`:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "captions burst per user", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/caption", "key": "user",
     "strategy": {"type": "token_bucket", "rate_per_sec": 0.0167, "burst": 3}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "captions per user per 30 days", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/caption", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 200, "window_secs": 2592000}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "captions per day, all", "host": "<api label>.pilely.app",
     "method": "POST", "path": "/api/caption", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 2000, "window_secs": 86400}
   }'
   ```

   A route open to signed-out visitors adds one keyed `ip`: `user` never counts them.

7. **Check them:** list again and confirm every policy answers `disabled_at: null` with the host, path and key intended. Then, signed in as a second account (the owner is never counted), post past the per-minute limit and check the sixth create answers `429 rate_limited`; wait for the window and check it works again.

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/list '{"limit": 200}' --json
   ```

**Later changes:** a limit cannot be edited. Create the replacement first, then disable the old one with its `id` from `list`, so the route is never unlimited:

```bash
pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
  "name": "posts per user per day v2", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
  "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create", "key": "user",
  "strategy": {"type": "fixed_window", "limit": 100, "window_secs": 86400}
}'
pilely_fetch POST https://simple-limiter.pilely.app/policies/<old policy id>/disable '{}'
```

A disabled policy no longer uses up the owner's 50. A renamed table or a new file column needs new policies: the path names it literally. Before deleting a table or an app, disable its policies so they do not keep using room.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). Install the packages at ranges the registry resolves:

```bash
npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-email@^0.5.0 @tanstack/react-query@^5
```

The pages need no code for the limits themselves; they only handle the refusal. A `rate_limited` error is a `PilelyError` (`.pilely/reference-code/npm/simple-db/README.md` → `## Error codes`, `.pilely/reference-code/npm/simple-email/README.md` → `## Error codes`). Match on `code`, never status: a template send's `daily_cap_exceeded` is a `429` too. The backend's route is called with `window.pilely.fetch` (`@pilely/core` README, `## A route no hook covers`):

```tsx
import { useEffect, useState } from "react";
import { PilelyError } from "@pilely/core";
import { useCreateRecord, useRecords, type DbRecord } from "@pilely/simple-db";
import { useSendTemplate } from "@pilely/simple-email";
import { useMutation } from "@tanstack/react-query";

interface Post extends DbRecord {
  title: string;
}

const REPORT_TEMPLATE = import.meta.env.VITE_REPORT_TEMPLATE as string;
const API = `https://${import.meta.env.VITE_API_HOST as string}`;
// A page cannot read Retry-After, so it waits a fixed while before offering the action again.
const COOL_DOWN_MS = 60_000;

function codeOf(error: unknown): string | null {
  return error instanceof PilelyError ? error.code : null;
}

function useCoolDown(error: unknown): boolean {
  const [until, setUntil] = useState(0);
  useEffect(() => {
    if (codeOf(error) === "rate_limited") setUntil(Date.now() + COOL_DOWN_MS);
  }, [error]);
  useEffect(() => {
    if (until === 0) return;
    const timer = setTimeout(() => setUntil(0), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [until]);
  return until > Date.now();
}

export function Board() {
  const posts = useRecords<Post>("posts", { limit: 20 });
  const create = useCreateRecord<Post>("posts");
  const report = useSendTemplate();
  const coolingDown = useCoolDown(create.error);
  const [title, setTitle] = useState("");

  return (
    <main>
      <form onSubmit={(e) => { e.preventDefault(); create.mutate({ title: title.slice(0, 200) }, { onSuccess: () => setTitle("") }); }}>
        <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
        <button disabled={create.isPending || coolingDown || !title.trim()}>Post</button>
        {codeOf(create.error) === "rate_limited" && <p role="alert">You are posting fast. Try again in a minute.</p>}
      </form>
      {codeOf(posts.error) === "rate_limited" && <p role="alert">Busy right now. Reload in a minute.</p>}
      {posts.data?.map((post) => (
        <article key={post.id}>
          <h2>{post.title}</h2>
          <button
            disabled={report.isPending}
            onClick={() => report.mutate({ templateId: REPORT_TEMPLATE, variables: { ref: post.id } })}
          >
            Report
          </button>
        </article>
      ))}
      {codeOf(report.error) === "rate_limited" && <p role="alert">You have sent several reports. Try again later.</p>}
      {codeOf(report.error) === "daily_cap_exceeded" && <p role="alert">Reports are paused until tomorrow.</p>}
      {posts.hasNextPage && <button onClick={() => void posts.fetchNextPage()}>More</button>}
    </main>
  );
}

// The backend's own route: root answers 429 with the same JSON envelope.
export function Caption({ imageId }: { imageId: string }) {
  const caption = useMutation({
    mutationFn: async () => {
      const res = await window.pilely!.fetch(`${API}/api/caption`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ image_id: imageId }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.code ?? `HTTP ${res.status}`);
      return body as { caption: string };
    },
    retry: false, // never retry a 429: the retry is counted too
  });
  return (
    <div>
      <button disabled={caption.isPending} onClick={() => caption.mutate()}>Suggest a caption</button>
      {caption.data && <p>{caption.data.caption}</p>}
      {caption.error?.message === "rate_limited" && <p role="alert">You have used your captions for now. Try again later.</p>}
    </div>
  );
}
```

In mock mode no fake models a limit: every call goes through however often it is made, so try the limits on the published app with a second account (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`).

## Server code

None: root enforces the limits before the server sees a call, and a refused call never reaches it. The app's own server is never counted, by its own host's policies or by the shared hosts', so its calls to `simple_db` and its freestyle sends are bounded only by its own code: put the limit on the route the page calls, not on what the server does for it.

## Security pitfalls

- **A limit is not access control.** It counts callers the table's policies, the template's groups and the app's access mode already admit. A table that hands every visitor every row still does, only more slowly.
- **`user` never counts a signed-out visitor.** A table, an upload or a send the anonymous group may reach needs `ip` and `all` policies; a `user` policy alone leaves signed-out callers unlimited.
- **Always add an `all` ceiling.** Per-person limits do not stop many people, or many IPs: the `all` counter is what bounds the bill.
- **`ip` is shared** by everyone behind one network, and a script with many addresses gets many counters. Set it above honest use, and never rely on it alone.
- **The owner is never counted.** The owner's own tries pass every limit; test with a second account, or signed out.
- **The path must be exact.** A typo, a renamed table or a new file column means a policy that matches nothing, silently. List the policies after every change, and trigger one on purpose.
- **Policies are immutable, and changes start from zero.** Disabling and recreating a policy resets every count, so a user mid-window gets a fresh allowance.
- **50 active policies per owner,** across every app (`## Limits`). An owner with many apps spends them fast: limit per table with `tables/*/` patterns where one rule fits all tables, and disable the policies of apps that are gone.
- **A policy on the freestyle send counts nothing,** nor one on any owner-only route: the server's sends are bounded by its own code, its `idempotency_key`s and the freestyle cap.
- **Never retry a `429` in a loop.** A refused call counts toward a fixed window too, so a retry loop keeps the caller blocked.
- **If the owner's balance runs out,** calls answer `503` or the uniform `404` whatever the limits say. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Nothing for the limits themselves. `@simple_limiter` is free (`https://pam.pilely.app/pricing/service_cost`, Per service), creating, listing and disabling policies included, and a call a policy refuses is not billed: it pays no per-call fee, no bytes and no traffic (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). What the limits bound is everything else: each allowed call is billed at its service's row (`@simple_db` calls, units, file uploads and download links; `@simple_email` per recipient; the server's hours and the API the server calls), so an `all` ceiling times its price is the most a route can cost per window. Work those numbers from `https://pam.pilely.app/pricing`, `https://pam.pilely.app/pricing/service_cost` and `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost), never from memory.

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`. It covers:

- Each limit a caller can meet: the route, whom it counts (per user, per IP, for everyone) and roughly how many calls per window, so an agent using the app paces itself.
- What a refusal looks like: `429 rate_limited` with `Retry-After` in seconds, and that the caller should wait that long and not retry before.
- For the owner's agent: that the limits are `simple_limiter` policies, how to list them, and that changing one means creating its replacement and disabling the old one.

Update `README.md` whenever a limit changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.