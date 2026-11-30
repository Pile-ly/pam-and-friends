# Sign-in and access modes

Who can open an app, how a person signs in, and which credential reaches which service. Every app picks one access mode at registration, `public`, `protected` or `private`, and keeps it for life; a `protected` app adds an allow list of emails. People sign in with their one Pilely account through `client.js`, never through anything the app builds, and the page reads who they are from `@pilely/core`. The access mode decides who loads the pages; the `simple_db` policies decide what each person may read and write. This page covers both, and the tokens behind them.

## What it fits

Every app: choosing the mode before registering, a members-only or client-only app with an allow list, a public site with an optional "Login with Pilely" for those who post, an owner-only tool, adding and removing people, showing who is signed in, and telling an agent which token to use where.

## Architecture

| Mode | Who loads the pages | Everyone else gets | Signed-out visitors' credential | Where the bundle lives |
| --- | --- | --- | --- | --- |
| `public` | Anyone, signed out included | | The anonymous credential, minted at boot, so tables whose policies name the anonymous group work | Pilely's public CDN |
| `protected` | The owner and the people whose account email is on the allow list, once signed in | The same answer an unknown app gives | None | The private bucket, each file through a signed link |
| `private` | The owner only, once signed in | The same answer an unknown app gives | None | The private bucket, each file through a signed link |

(`https://pilely.app/README.md` → `### POST /~/apps/register`; `https://pam.pilely.app/specs/frontend_apps` → `### Publishing frontend apps`, item 1, and `### The browser runtime`, item 5.)

- **The mode is final.** No route changes it: `update_config` refuses any body carrying `access_mode` (`400 access_mode_immutable`). To use another mode, register a new app and upload the bundle there. Choose for what the app will grow into.
- **The app's `README.md`** at `https://<label>.pilely.app/README.md` passes the same access gate as the pages: anyone on a `public` app, the owner and the allow list on a `protected` one, the owner on a `private` one.
- **A custom domain** can be bound only to a `public` app (`https://simple-db.pilely.app/README.md` → `### Signed-out visitors on the app's pilely host and on a bound custom domain`).
- **The mode is not the data boundary.** Pages are only the way in; every `simple_db` table carries its own policies, and a policy naming the anonymous group is inert on a `protected` or `private` app because no visitor there holds the anonymous credential.

**The allow list** (`protected` only) names people by the email they sign in with: up to 256 emails, trimmed, lowercased and compared case-insensitively. An email with no account yet is accepted and admits that person as soon as they sign up with it. Handles are not accepted; ask the person for their email. Only the owner ever sees the list. It is sent with `register` and replaced whole with `### POST /~/apps/{pile_id}/update_config`, which only the owner's login token may call: no app page can change who opens the app. For a group bigger than 256, register `public` and let a `simple_group` group in the table policies decide (`https://pam.pilely.app/recipes/data_and_access_control/members_only_shared_space`).

**Removing someone takes two steps.** Dropping an email from the allow list refuses that person's next page load, but an app token their open page already holds keeps working at the `simple-*` hosts until it expires (24 hours) or their Pilely session logs out, because no `simple-*` service reads the allow list. When the app's data is shared through a group, also remove them from that group, which cuts their data within 5 seconds (`https://pilely.app/README.md` → `### POST /~/apps/{pile_id}/update_config`).

**Signing in** (`https://pam.pilely.app/specs/frontend_apps` → `### The browser runtime`):

- Every page loads `<script src="https://pilely.app/~/client.js"></script>` before its bundle. It runs the whole sign-in: the trip to Pilely's sign-in page and back, the exchange for an app token, its storage and its refresh. The app builds no accounts, no registration screen, no password form and no user table; the same sign-in signs up someone with no account.
- **On a `public` app** the page loads signed out. The sign-in button is always labelled "Login with Pilely" (translated, with the Pilely name kept) and calls `signIn()`.
- **On a `protected` or `private` app** a visitor who is not signed in gets Pilely's bootstrap page, which signs them in and then loads the app if the mode admits them. The page itself never sees a signed-out visitor, though it can still show "Login with Pilely" after an in-app sign-out.
- **Who is signed in** comes from the token: `usePilelyAuth().user` is `{ id, handle, app }` or `null`. An app page cannot call `/~/me`: on an app host `/~` is the app's own path.
- **Signing out** with `signOut()` ends the person's Pilely session, so every app token minted under it stops working.
- **Signed in means `user !== null`.** A denied call is the uniform `404`, never a `401`: never decide "signed out" from a status code (`.pilely/reference-code/npm/core/README.md` → `## What the provider does`).

**Which token reaches which service** (`https://pam.pilely.app/specs/accounts_and_tokens` → `### /~/mint/exchange and /~/mint/anon`, `### App tokens`; `https://pilely.app/README.md` → `## Auth`, `## Limits`):

| Who | Credential | How it is got | Lives | Reaches |
| --- | --- | --- | --- | --- |
| A person on an app page | An app token for this app ("this person, through this app") | `client.js`: `/~/mint/authorize`, then `/~/mint/exchange` | 24 hours, refreshed by `client.js`; ended at once by the session's logout | The app's own data at `simple-db`, `simple-email` (template sends), `simple-limiter` (challenges) and `simple-group` reads, each as its policies allow. Never a group change, never a `/~` route |
| A signed-out visitor of a `public` app | The anonymous credential, a token with no person in it | `client.js`, at boot: `POST https://pilely.app/~/mint/anon` with `{"target": "<host>"}` | 15 minutes, replaced before it is used once expired | Only the `simple-db` record and file APIs whose policies name the anonymous group (list, get, download, create, upload; never update or delete), template sends whose `send_group` is the anonymous group, and a bot-check challenge |
| The owner's agent, for the account | The login token, the whole account | `POST /~/login`, then `/~/login/verify_auth_code`; kept only in a real secret store | The session | Root's `/~` routes (register, `update_config`, bundles, `/~/me`) and no other host |
| The owner's agent, for the app's data | An app token for this app | `POST /~/mint/app_id_token` with `{"target": "<label>.pilely.app"}`; `pilely_fetch ... --as <label>.pilely.app` mints and caches it | 24 hours | The app's tables and files at `simple-db` as the owner, who bypasses every policy |
| The owner's agent, for what belongs to no app | A token minted for the service itself | `pilely_fetch` with no `--as` on that service's host | 24 hours | Group changes at `simple-group`, limiter and challenge policies at `simple-limiter`, email accounts and templates at `simple-email` |
| The app's backend server | `PILELY_BACKEND_TOKEN` | Given to the server by `simple_server` | | The app acting as itself, through groups it is an `app` member of: `https://pam.pilely.app/recipes/server` |

A token minted for a `simple-*` service itself instead of the app works for the owner and answers everyone else `404` at that service, so testing as the owner alone does not reveal it: whenever a data call behaves as owner-only, mint again for the app. A login token is never sent to an app host, and an app token is refused on every `/~` route.

## Access setup

**The app:** `app_type: frontend` and the access mode chosen from the table above (`https://pilely.app/README.md` → `### POST /~/apps/register`):

| The app | Mode |
| --- | --- |
| Only the owner uses it | `private` (`https://pam.pilely.app/recipes/data_and_access_control/only_me`) |
| A known group of up to 256 people, who may not even see that it exists | `protected`, with their emails on the allow list |
| Anyone may look, signed out included; people sign in to post or to see their own rows | `public`, with table policies deciding the rest |
| A known group bigger than 256, or one that grows by itself | `public`, with a `simple_group` group in every table's policies |
| Signed-out visitors send something in | `public` (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`) |

**Groups:** the access mode needs none, but a `protected` app's tables do: the owner's agent creates one members group and keeps it in step with the allow list (step 3 below; the full membership design, with join requests and editors, is `https://pam.pilely.app/recipes/data_and_access_control/members_only_shared_space`). A table policy names the platform-wide anonymous group (every signed-out visitor of the app) or authenticated group (every person signed in to pilely.app), or a group the owner makes (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`).

**Tables:** whatever the app's recipe sets. Pair the mode with policies that say the same thing: on a `protected` app, name the members group, not the authenticated group, on every table, so a removed person's still-valid token reads nothing (`https://simple-db.pilely.app/README.md` → `### Access recipes`).

**Limiter policies:** none for signing in; the mint routes have their own per-IP limits. Limits on what a `public` app's visitors call: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~` routes with no `--as` (the login token), `simple_group` with a token for that service itself (no `--as`). The example is a `protected` club app.

1. **Register the app** with its mode, its allow list and its README (see Agent surface). Keep `pile_id` and `host`. For `public` or `private`, send that mode and leave `allow_list` out: a non-empty list with another mode is `400 allow_list_not_allowed`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "protected",
     "app_type": "frontend",
     "title_i18n": {"en": "Book club"},
     "description_i18n": {"en": "Our reading list and meeting notes"},
     "allow_list": ["ann@example.com", "ben@example.com"],
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

   `allow_list_required` means a `protected` register without a list; `allow_list_invalid` names an entry that is not an email, or more than 256.

2. **Check the mode and the list** (`### POST /~/apps/list`): the app's `access_mode` and `allow_list` are as sent. Read the owner's user id too (`### POST /~/me`, `user_id`), for the bundle.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/list '{"limit": 50}' --json
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Create the members group** the club's tables name (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`; keep `group.group_nanoid`), and put that id in every table's policies, as `https://pam.pilely.app/recipes/data_and_access_control/members_only_shared_space` → Setup calls does. Then add each person already on the allow list, as in step 7. A `public` app that decides access with a group does the same; a `private` app needs none.

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Book club members", "members_can_list": false}' --json
   ```

4. **Check the anonymous credential** (no credential needed): it answers a token only for a `public` app, and one identical `404 unknown target` for a `protected` or `private` one.

   ```bash
   curl -X POST https://pilely.app/~/mint/anon -H "Content-Type: application/json" -d '{"target": "<label>.pilely.app"}'
   ```

5. **Build the pages** with the "Login with Pilely" button, and install the packages at ranges the registry resolves:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
   VITE_OWNER_ID=<user_id> npm --prefix app run build
   ```

6. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

7. **Add someone**, in both places: the allow list, so they can open the app (`### POST /~/apps/{pile_id}/update_config`, sending the whole list every time; an empty list leaves only the owner), and the members group, so the tables answer them (`https://simple-group.pilely.app/README.md` → `### POST /users/lookup`, then `### POST /groups/{group_nanoid}/members/add`). The group takes a user id, never a handle or an email: ask the person for their handle as well, and turn it into their id. An email with no account yet gets on the list at once, but `users/lookup` answers `404` until they sign up; add them to the group then, or they open the app and read nothing.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/update_config '{"allow_list": ["ann@example.com", "ben@example.com", "cat@example.com"]}' --json
   pilely_fetch POST https://simple-group.pilely.app/users/lookup '{"handle": "cat"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<members group id>/members/add '{"subject_type": "user", "subject_id": "<cat user id>"}' --json
   ```

8. **Remove someone**, in both places: the list without them, then the group the tables name (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/remove`), with their user id (from a row's `_submitter_user_id`, or `### POST /users/lookup` by handle):

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/update_config '{"allow_list": ["ann@example.com", "cat@example.com"]}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/<members group id>/members/remove '{"subject_type": "user", "subject_id": "<user id>"}' --json
   ```

9. **Try it:** in a private window, open `https://<label>.pilely.app/` and sign in with an email on the list whose account is in the members group: the app loads and its tables answer. Sign in with one that is not: the answer is the same as for an app that does not exist. On a `public` app, open it signed out and check that the pages load and "Login with Pilely" signs you in and back.

**Later changes:** only the allow list (and a backend app's `request_timeout_secs`) changes after register. `access_mode` and `app_type` never do (`400 access_mode_immutable`, `400 app_type_immutable`, nothing in the body applied).

## Frontend code

Render `<PilelyProvider>` once at the root; the scaffolder's `index.html` already loads `client.js` before the bundle (`.pilely/reference-code/npm/core/README.md`):

```tsx
// main.tsx
import { createRoot } from "react-dom/client";
import { PilelyProvider } from "@pilely/core";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <PilelyProvider>
    <App />
  </PilelyProvider>,
);
```

The header, a section for signed-in people only, and an owner-only screen (`.pilely/reference-code/npm/core/README.md` → `## Hooks and components`):

```tsx
// App.tsx
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import { useRecords, type DbRecord } from "@pilely/simple-db";

interface Book extends DbRecord {
  title: string;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

export function App() {
  const { ready, user, signIn, signOut } = usePilelyAuth();
  if (!ready) return <p>Loading…</p>;

  return (
    <>
      <header>
        <SignedIn>
          <span>@{user?.handle}</span>
          <button onClick={signOut}>Sign out</button>
        </SignedIn>
        <SignedOut>
          <button onClick={() => void signIn()}>Login with Pilely</button>
        </SignedOut>
      </header>
      <Books />
      {/* Hides a screen only: the tables' policies decide who may change what. */}
      {user?.id === OWNER_ID && <OwnerTools />}
    </>
  );
}

function Books() {
  // Signed out on a public app, this goes out with the anonymous credential;
  // signed in, with the person's app token. The table's policies decide what comes back.
  const books = useRecords<Book>("books");
  if (books.error) return <p>Nothing here for you yet.</p>;
  return (
    <ul>
      {books.data?.map((b) => <li key={b.id}>{b.title}</li>)}
      {books.hasNextPage && <button onClick={() => void books.fetchNextPage()}>More</button>}
    </ul>
  );
}

function OwnerTools() {
  return <section>Owner tools</section>;
}
```

- **`ready` first.** `<SignedIn>` and `<SignedOut>` render nothing before `ready`, and every query hook waits for it, so no call races the boot-time anonymous mint.
- **An identity change clears the cache.** After `signOut()`, or a sign-in that changes the user, every query under `["pilely"]` refetches under the new identity.
- **`signIn()` navigates away** to Pilely's sign-in and returns to the same page; nothing after it in the handler runs on this load.
- **A `404` is not "signed out".** Show one neutral message ("nothing here for you yet") for every denial, and offer sign-in only when `user` is `null`.
- **No `client.js`** (a blocked script, or local dev outside mock mode): `ready` becomes `true`, `user` stays `null`, and data hooks report `pilely client not loaded …`. Run the pages without an account in mock mode, where `signIn()` signs a fixed mock user in place: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.
- **A bare `fetch` goes out anonymous.** Only `window.pilely.fetch`, and the `@pilely/*` hooks and `call()` built on it, attach the token; never hand-roll a `fetch` to a `simple-*` host.

## Security pitfalls

- **The mode cannot be changed.** A `public` app stays readable by anyone signed out; picking `public` "for now" means registering a new app later.
- **The allow list is not the data boundary.** It decides who loads the pages; the table policies decide the data. Put a members group on every table of a `protected` app, and remove a person from both.
- **Never name the authenticated group on a `protected` app's tables.** It holds every person signed in to pilely.app, so a removed member's still-valid token, or any person's token for the app, reads them.
- **A policy naming the anonymous group is inert on a `protected` or `private` app,** and live on every `public` one: on a `public` app it hands every visitor what it names.
- **Hiding a screen protects nothing.** The owner check in the page (`user.id === OWNER_ID`) only hides UI; the owner bypasses policies on the service, and everyone else is held by them.
- **Never build sign-in, accounts or passwords.** No registration form, no user table, no session code: `client.js` and "Login with Pilely" are the only way in.
- **Never ask for or store the login token** in the app, the bundle, a table or `README.md`; it is the whole account and goes to `pilely.app` only. An app page never needs it, and an app token never works on `/~`.
- **Allow-list edits need the login token.** No page and no app token can change who opens the app; only the owner's agent can.
- **Treat `handle` as a display name**, not a secret or a proof: decide access with policies on user ids (`$$CALLER_ID`), never by comparing handles in the page.

## What it costs the owner

Signing in, the mints and the allow list are free. Everything the app serves and stores is charged to the owner, whoever signed in or did not (`https://pam.pilely.app/pricing`, The model and The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit, by mode:** every page shell, plus each bundle file: from the public CDN on a `public` app, through a signed link on a `protected` or `private` one, at a higher price per file (`https://pam.pilely.app/pricing/traffic`, Prices: "Each file of a public website app" and "Each file of a protected or private website app"). The bootstrap page a refused or signed-out visitor of a `protected` or `private` app gets is unmetered.
- **A `public` app pays for its signed-out visitors** like any others: every page, every table call and every file link they cause (`https://pam.pilely.app/pricing/traffic`; `https://pam.pilely.app/pricing/service_cost`, Per service). Cap them with limiter policies; calls a limit refuses are not counted (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).
- **Storage:** the bundle and the app's `README.md` count toward the owner's allowance (`https://pam.pilely.app/pricing/service_cost`, Storage).

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md` to whoever the access mode admits. It covers:

- The app's access mode and what it means for a caller: anyone, the allow list, or the owner only. Never the allow list's emails.
- How a person's agent calls the app's data: with an app token for this app (`POST https://pilely.app/~/mint/app_id_token` with `{"target": "<label>.pilely.app"}`), and on a `public` app what a signed-out caller may do with the anonymous credential (`POST https://pilely.app/~/mint/anon`, 15 minutes).
- Which tables each kind of caller reaches: signed out, signed in, members, the owner.
- That a refusal is the uniform `404`, never a reason to retry or a sign of what exists.

Update `README.md` whenever the allow-list rules, the groups or the tables change.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.