# Bot check on public writes

Make every call to one write carry a solved puzzle, so a script pays real work for each row, email or post it makes. The owner's agent puts a `simple_limiter` **challenge policy** on the route; root then refuses every matching call that does not carry a fresh, solved ALTCHA proof of work in the `X-Pilely-Challenge` header with `403 challenge_required` (or `403 challenge_failed`), before the call reaches `simple_db`, `simple_email` or the app's server. The page gets a challenge with `getChallenge()` and solves it with `solveChallenge()` from `@pilely/simple-limiter`, which shows the visitor a small corner badge, and passes the answer as `{ challenge }` to the `@pilely/*` hook that makes the call. Challenge policies are free, and a refused call is not billed. No server is needed.

## What it fits

Any write that signed-out visitors, or any signed-in person, can make and that a script would fill: a public signup or waitlist, a contact or quote form, a guestbook, a vote or like, a report button, a comment box, a template send to the owner, a backend route open to visitors. The bot check is one layer: pair it with rate limits (`https://pam.pilely.app/recipes/abuse_protection/rate_limits`), because a solved puzzle costs a script a moment of work per call, it does not stop it.

Not here: who may write at all, which is the table's policies or the template's groups (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`, `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`); reads, which are better capped by limits than challenged, since every page view would solve a puzzle.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` | The form, `@pilely/simple-limiter`, and the hooks that send each answer | Anyone | The owner's agent |
| `simple_limiter` | The owner's challenge policies: `name`, `host`, `app_id`, `method`, `path` (no key, no strategy); and `POST /challenge`, which hands out signed challenges and stores nothing | The owner (`challenge_policies/list`); root, which enforces them | The owner's agent: `create` and `disable`, never update |
| Root | Each accepted answer, marked used until it expires | | Every challenged call |
| The challenged targets | A `simple_db` or `simple_db_v3` table's `records/create` and `files/<column>/upload/start`, a `simple_email` template send, a backend app's route | | Callers who solved a puzzle |

**The hosts and paths** are the ones rate limits take (`https://simple-limiter.pilely.app/README.md` → `## Auth`): `simple-db.pilely.app` or `simple-db-v3.pilely.app` with a path under `/apps/<pile_id>/` (its `app_id` optional), `simple-email.pilely.app` with `app_id` required, and the app's own `<label>.pilely.app` with no `app_id`, a custom domain bound to it included. `simple_group` is not one: its hooks take `{ challenge }` like the others, but no policy can name its host, so nothing there is ever challenged.

**How one call is checked** (`### When a challenge policy refuses a request`):

1. When the visitor submits, the page calls `getChallenge()`: `POST https://simple-limiter.pilely.app/challenge` with the page's token, the signed-in user's or the anonymous one `client.js` minted. It answers a challenge bound to that app, valid 5 minutes (`### POST /challenge`).
2. `solveChallenge(challenge)` finds the secret number in the page, at worst about 25 ms on a desktop and under 150 ms on a slow phone (`.pilely/reference-code/npm/simple-limiter/README.md` → `## How the puzzle works`), and answers the header value. Meanwhile a badge in the bottom-right corner says "Verifying you're human…", then "Verified ✓", then fades (`.pilely/reference-code/npm/simple-limiter/README.md` → `## The corner badge`).
3. The hook sends the call with the answer in `X-Pilely-Challenge`. Root, after the app's own access gate and before any rate limit, finds the matching challenge policy and checks the answer: its hash, the platform's signature, its expiry, that it was started through the same app as this call, and that no earlier call used it. It marks it used and strips the header, so neither the service nor the app's server ever sees it.

| Root answers | When |
| --- | --- |
| the call goes on | no policy matches; a header sent anyway is ignored and not used up |
| `403 challenge_required` | a policy matches and the call has no answer |
| `403 challenge_failed` | the answer is malformed or wrong, expired, started through another app, or already used |

A call refused here is never counted by a rate limit, so unsolved spam uses up none of the `ip` or `all` room real visitors need. Several matching policies need one answer.

**Who is challenged:** everyone whose call matches, with no exemption: signed-out visitors, signed-in users, the owner through the app, and the app's own server. That is the difference from a rate limit, which never counts the owner. An agent's token gets no challenge at all (`### Who may get a challenge`: the uniform `404`), so an agent can never pass a challenged route. The app's server can (it gets a challenge bound to its app and can compute the proof), but it would have to fetch and solve one for every call, and a solved puzzle proves nothing about a caller the owner already trusts. So put challenge policies only on the writes a person makes from a page, never on a route an agent or the app's server calls.

**One answer, one call.** A hook that sends several requests (a create with a file sends the file's `upload/start`, then the create) asks a function `challenge` option once per request, so give it a function, never a fixed string. On a refusal, a `@pilely/*` hook never retries (it is a 4xx): the next attempt starts over with a new puzzle.

## Access setup

**The app:** `public` for signed-out writes: only a `public` app gives a visitor the anonymous token that `getChallenge()` needs (`https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`). A `protected` or `private` app works the same for its signed-in people.

**Groups and tables:** what the write already needs. The example is a launch waitlist: a `signups` table that signed-out visitors create rows in and only the owner reads (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`):

```json
{ "policies": {
    "records/create": [ {"group": "<anonymous group id>", "rows": {"email": {"$exists": true}}} ] },
  "deny_group": null }
```

**Challenge policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`): one per write a bot would fill. Here `POST` on `/apps/<pile_id>/tables/signups/records/create`. Add `/apps/<pile_id>/tables/signups/files/<column>/upload/start` when the form takes a file, and the template send path when the page emails the owner (`## Other targets`, below).

**Limiter policies** with it (`### POST /policies/create`): an `ip` and an `all` policy on the same path. A `user` key never counts a signed-out visitor.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group` and `simple_limiter` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers.

1. **Register the app** as `public` (`https://pilely.app/README.md` → `### POST /~/apps/register`), with its README (see Agent surface):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Ada Launch"},
     "description_i18n": {"en": "Join the waitlist"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the anonymous group's id** (`group_nanoid`; `https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   ```

3. **Create the database and the table** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`, `### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "signups",
     "columns": [{"name": "email", "type": "text"}, {"name": "note", "type": "text"}],
     "policies": {
       "records/create": [{"group": "<anonymous group id>", "rows": {"email": {"$exists": true}}}]
     },
     "deny_group": null
   }' --as <label>.pilely.app
   ```

4. **Create the challenge policy** (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`). It is live before the call answers:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "waitlist bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/signups/records/create"
   }'
   ```

5. **Create the limits on the same path** (`### POST /policies/create`); the numbers are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "signups per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/signups/records/create", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 5, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "signups per day, all", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/signups/records/create", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 1000, "window_secs": 86400}
   }'
   ```

6. **Build the pages** and install the packages at ranges the registry resolves; then upload the bundle (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
   npm --prefix app run build
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

7. **Try it:** list the challenge policies and check this one answers `disabled_at: null` (`### POST /challenge_policies/list`). Signed out, send the form once, watch the badge, and find the row with the owner's agent. Then check that a create with no answer is refused before `simple_db`:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/list '{"limit": 50}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/signups/records/list '{"limit": 10}' --as <label>.pilely.app --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/signups/records/create '{"fields": {"email": "test@example.com"}}' --as <label>.pilely.app --json
   ```

   The last call answers `403 challenge_required`: the owner is challenged too. The list is not challenged, so the owner's agent reads the rows as usual.

**Later changes:** a challenge policy cannot be changed. To lift the check, disable it with its `id` from `list` (`### POST /challenge_policies/{policy_id}/disable`); to move it to another path, create the new one first, then disable the old:

```bash
pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/<policy id>/disable '{}'
```

Ship a bundle that sends answers before turning a policy on: a shipped page that sends none fails every write with `403 challenge_required` from that moment.

## Other targets

**A template send to the owner** (`https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`): on `simple-email.pilely.app`, with `app_id` required:

```json
{ "name": "owner email bot check", "host": "simple-email.pilely.app", "app_id": "<pile_id>",
  "method": "POST", "path": "/accounts/<pile_id>/templates/*/send" }
```

The page passes `{ challenge }` to `useSendTemplate` or `sendTemplate` as well as to the create: each call needs its own answer. Never put one on the freestyle send `/accounts/<pile_id>/send`: only the app's server makes it, so the server would have to fetch and solve a puzzle for every send, and that proves nothing about a caller the owner already trusts.

**A file upload:** on `/apps/<pile_id>/tables/<table>/files/<column>/upload/start`. With a function `challenge` option, the create that carries the file sends one fresh answer with the `upload/start` and another with the create.

**A backend route open to visitors** (`https://pam.pilely.app/recipes/server/signed_out_counters`, `https://pam.pilely.app/recipes/server/secret_key_proxy`): on `<api label>.pilely.app`, with no `app_id`:

```json
{ "name": "subscribe bot check", "host": "<api label>.pilely.app", "method": "POST", "path": "/subscribe" }
```

A challenge works only on a call made through the app it was started through, so get it with the same token that makes the call. A page calling the backend with `window.pilely.fetch` and the page's token uses `getChallenge()` as usual and sends the answer as the `X-Pilely-Challenge` header (`CHALLENGE_HEADER` from `@pilely/core`). A page that posts with a plain `fetch` and no token first mints an anonymous token for the backend's host (`POST https://pilely.app/~/mint/anon` with `{"target": "<api host>"}`, `https://pam.pilely.app/specs/accounts_and_tokens` → `### /~/mint/exchange and /~/mint/anon`), gets the challenge from `POST https://simple-limiter.pilely.app/challenge` with that token, solves it with `solveChallenge()`, and posts with that token as `Authorization` and the answer as the header; the Signed-out counters recipe has the code. A plain HTML form posting from another site carries no answer: keep such forms on unchallenged routes.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). The waitlist form passes a function as `challenge`, so every request gets, solves and sends a fresh answer, and handles both refusals (`.pilely/reference-code/npm/simple-limiter/README.md` → `## Getting, solving and sending an answer`, `## When root refuses a call`; `.pilely/reference-code/npm/simple-db/README.md` → `### Bot checks: { challenge }`):

```tsx
import { PilelyError, call } from "@pilely/core";
import { useCreateRecord, type DbRecord } from "@pilely/simple-db";
import { getChallenge, solveChallenge } from "@pilely/simple-limiter";

interface Signup extends DbRecord {
  email: string;
  note: string | null;
}

// Asked once per request, when the visitor submits: one answer per call, within 5 minutes.
const challenge = async () => solveChallenge(await getChallenge());

export function Waitlist() {
  // Not optimistic: a signed-out visitor never reads the row back.
  const join = useCreateRecord<Signup>("signups", { optimistic: false, challenge });

  if (join.isSuccess) return <p>You're on the list.</p>;

  const code = join.error instanceof PilelyError ? join.error.code : null;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        // A new submit starts over with a new puzzle.
        join.mutate({ email: String(form.get("email")).slice(0, 254), note: String(form.get("note") ?? "").slice(0, 500) });
      }}
    >
      <input name="email" type="email" required maxLength={254} />
      <input name="note" maxLength={500} />
      <button disabled={join.isPending}>{join.isPending ? "Checking…" : "Join"}</button>
      {(code === "challenge_required" || code === "challenge_failed") && <p role="alert">The check did not pass. Try again.</p>}
      {code === "challenge_unsolvable" && <p role="alert">The check could not run. Reload and try again.</p>}
      {code === "rate_limited" && <p role="alert">Too many sign-ups from here. Try again later.</p>}
      {join.error && !code && <p role="alert">Could not join. Try again later.</p>}
    </form>
  );
}

// The same answer works on any route through core's call(), here one template send.
export async function emailOwner(appId: string, templateId: string, ref: string) {
  const answer = await solveChallenge(await getChallenge());
  return call({ service: "simple-email", path: `/accounts/${appId}/templates/${templateId}/send`, body: { ref }, challenge: answer });
}
```

Get the challenge on submit, never at page load: it expires in 5 minutes and works once. `getChallenge()` waits for `client.js`'s `ready` like every call, and throws `PilelyError` `login_required` when the page has no token (a `protected` or `private` app before sign-in). `solveChallenge()` throws `challenge_unsolvable` when a challenge cannot be solved: get a new one. The badge is plain DOM, follows `prefers-color-scheme` and ignores pointer events; a `role="status"` live region announces it, so no extra text is needed.

**Mock mode** (`https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`): built with `VITE_PILELY_MOCK=1`, `getChallenge()` answers a fake challenge at the real difficulty and `solveChallenge()` solves it, badge included, but every fake ignores `{ challenge }`: a call with no answer works in mock mode. Check the policy on the published app.

## Security pitfalls

- **A bot check is a cost, not a wall.** A script solves each puzzle in milliseconds. It turns a flood into work; keep the `ip` and `all` rate limits on the same path, which bound what that work can cost the owner.
- **It challenges everyone, the owner and the app's server included.** The owner's agent cannot get a challenge with an agent token, so it can never pass one. The server can get and solve one, but that costs it a puzzle per call and proves nothing about a caller the owner already trusts. Challenge only the writes a person makes from a page: never a list or get the owner reads with, never the freestyle send, never a route the server or a webhook calls.
- **Ship the answer before the policy.** Turning on a policy over a page that sends no answer breaks that write for every visitor at once.
- **Give hooks a function, not a string.** One answer works for one call: a fixed string fails the second request of a create with a file, every refetch of a read, and every retry.
- **Get the challenge through the app that makes the call.** An answer started through the frontend app fails as `challenge_failed` on a call made with an anonymous token for the backend's host.
- **Treat every field as untrusted** whatever the check says: a solved puzzle says nothing about the content. Render rows as text, never HTML.
- **Policies are immutable** and count toward 50 active challenge policies per owner, apart from the 50 rate-limit policies (`## Limits`). Disable the ones of apps that are gone.

## What it costs the owner

Nothing for the check. `@simple_limiter` is free (`https://pam.pilely.app/pricing/service_cost`, Per service): `POST /challenge`, the challenge policies, and root's check of each answer. A call root refuses for a missing or failed check is not billed and never reaches the service: no per-call fee, no bytes, no traffic (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). Each call that passes is billed as usual: here one `@simple_db` create and its write units per signup, its storage while it is kept, and a template send per recipient when the page emails the owner (`https://pam.pilely.app/pricing/service_cost`, Per service and Storage). The page's own load, the bundle and `@pilely/simple-limiter` in it, is the app's public CDN traffic (`https://pam.pilely.app/pricing/traffic`, Prices). Quote the numbers from the pricing pages, never from memory; to estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts`.

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`. It covers:

- Which routes are challenged: method and path, and that each call needs its own solved answer in `X-Pilely-Challenge`.
- How a caller gets one: `POST https://simple-limiter.pilely.app/challenge` with the same token that will make the call (a person's, or the app's anonymous token from `POST https://pilely.app/~/mint/anon`), solved as `### POST /challenge` describes, within 5 minutes; an agent token gets the `404`.
- What a refusal looks like: `403 challenge_required` or `403 challenge_failed`, then start over with a new challenge; and the rate limits on the same routes (`429 rate_limited` with `Retry-After`).

Update `README.md` whenever a challenge policy is added or removed.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.