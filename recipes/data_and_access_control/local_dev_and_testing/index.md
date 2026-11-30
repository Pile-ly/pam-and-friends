# Local dev and testing

Run an app's pages on your own computer with no account, no registered app and no network: `@pilely/core`'s mock mode swaps the transport under every `@pilely/*` hook for in-browser fakes of `simple_db`, `simple_group`, `simple_email` and `simple_limiter`. The same page code then runs unchanged against the real services once the bundle is published. This page covers turning it on, seeding sample content, trying signed-out and signed-in flows, and what each fake does and does not do, so you know what still has to be tried on the real app.

## What it fits

Every frontend app built with the `@pilely/*` packages: building and reviewing pages before the app is registered, showing the owner a working demo, trying a change to a table's policies before sending it with `access/set`, and checking signed-out flows (a public form, a public gallery) without a second browser.

Not here: a backend app's server code, which runs on `simple_server` (`https://pam.pilely.app/recipes/server`); and anything the fakes do not model (below), which is tried on the published app.

## Architecture

| Piece | What it is | Where it lives |
| --- | --- | --- |
| The switch | `VITE_PILELY_MOCK=1` at build time, read by Vite as `import.meta.env.VITE_PILELY_MOCK`. Exactly `"1"`: unset, empty, `"true"` or `"0"` is off. `isMockMode()` answers it | `.env.mock`, loaded only by `vite --mode mock` (`npm run dev:mock`) |
| The mock runtime | Assigned to `window.pilely` in place of `client.js`, so `<PilelyProvider>` reads it exactly as it reads the real one. Starts signed out; `signIn()` and `signOut()` flip one fixed mock user (id `mock-user`, handle `mock_user`) in place, with no sign-in page; `ready` resolves at once | `@pilely/core` |
| One fake per service | Registered by each `@pilely/simple-*` package when it is imported in a mock build: the hooks, `call()`, envelope parsing, `PilelyError` and error codes run unchanged, only the transport underneath is swapped | `@pilely/simple-db`, `@pilely/simple-group`, `@pilely/simple-email`, `@pilely/simple-limiter` |
| Mock state | Every fake's data and the signed-in flag, in `localStorage` under one key, so it survives a reload. `simple_db` file bytes are memory-only | The browser, per origin |
| `seedMock(seed)` | Optional sample content, `{ signedIn, tables, groups }`, applied once per origin | `@pilely/core` |
| `resetMock()` | Clears every fake and the identity, back to signed out | `@pilely/core` |

A request no fake covers throws `no mock for <service> <path>`: nothing leaves the page. `client.js` is ignored even when loaded, and the scaffolder's Vite config drops it and the `<meta name="pilely-app">` tag from the page in mock mode, so the page asks pilely.app for nothing (`.pilely/reference-code/npm/core/README.md` → `## Mock mode`; `.pilely/reference-code/npm/create-pilely-app/README.md` → `## What it generates`). A production build contains no mock code at all.

**Vite only.** Under any other bundler, or wherever `import.meta.env` is absent, mock mode reads as off.

### What each fake does and does not do

The authority is each package's `## Mock mode` section (`.pilely/reference-code/npm/<package>/README.md`).

| Fake | Does | Does not |
| --- | --- | --- |
| `simple_db` | Creates the app's database and each table on first use, so no setup call is needed. Records with the real `_submitter_*`, timestamp, `_version` and `_key` fields; keyed creates (`409 key_exists`), `ifVersion`, `if` and `inc` with the real `400`s and `409`s; sorts, `where`, `eq`, `count` and cursors as the service answers them. Takes `policies` and `deny_group` with the service's `400`s and admits callers by them: the mock user owns the app and bypasses every policy, every signed-out visitor is in the anonymous group and every signed-in person in the authenticated group; signed-out visitors list, get, download, create and upload only where policies name the anonymous group, never update or delete. File columns end to end: `upload/start`, the upload and the attach by the service's ticket rules, `fileUrls` and `useFileUrl` as `blob:` links. `notify/set` stores and echoes its value. A refused write is the bare `404`, and an optimistic write rolls back | Read any group membership: **any group but the two platform-wide ones holds nobody**, so a policy naming your own group admits no one and a `deny_group` denies no one. Keep file bytes across a reload (the field keeps its `DbFile` and `useFileUrl` answers `404`). Send any email or answer `email_not_ready`. Model quotas, `storage_exceeded`, rate limits or challenges. Show a pending state: every answer is immediate |
| A table the page never created | Is open: the authenticated group with `{}` on every API and the anonymous group on the three read APIs | Carry the policies the real table will have: apply them in mock mode (Frontend code) to try them |
| `simple_group` | Keeps groups, members and permission grants. The creator owns a group, only the owner sets `members_can_list`, `members/list` answers the owner, a `list` grant holder and a member while `members_can_list` is on; `permission/add` refuses an `app` subject; `users/lookup` finds only `mock_user`; `anonymousGroupId()` and `authenticatedGroupId()` answer fixed test ids that the `simple_db` and `simple_email` fakes recognise | Model most permission rules: the write hooks succeed in mock mode even though the real service refuses group changes from an app page. Share membership with the other fakes. A signed-out write is the bare `404` |
| `simple_email` | Keeps accounts and templates. A template send is appended to an in-memory outbox addressed to the template's stored recipient, logged to the console, and answered `{ send_id }`; `useEmailAccount()`'s `sent_today` counts it. `send_group` and `deny_group` admit by the platform-wide groups; a missing placeholder variable is `bad_request` | Send anything. Admit by any other group (it holds nobody). Answer the freestyle send (always the bare `404`); a server's `send()` never reaches the fake. Model daily caps, rate limits, credit checks or address rules |
| `simple_limiter` | `getChallenge()` answers a fresh challenge and `solveChallenge()` solves it, the corner badge included | Check the answer: every fake ignores `{ challenge }`, so a challenged call works with or without one. Model rate-limit policies |
| The mock runtime | One mock user, who owns the app | A second signed-in person: a signed-in non-owner cannot be tried, and the signed-in mock user passes every policy as the owner |

## Setup calls

Mock mode makes no call to pilely.app: no register, no database, no token. The setup is local commands. Run them from the folder the app's code lives in; `app` is the project folder.

1. **Make the project** with the scaffolder from `.pilely/reference-code` (`.pilely/reference-code/npm/create-pilely-app/README.md`). Every project it makes has mock mode: `.env.mock` with `VITE_PILELY_MOCK=1`, the `dev:mock` script and a Vite config that drops `client.js` in mock mode. `--services` takes `simple-db`, `simple-group`, `simple-email` and `simple-limiter`; `--no-install` makes no network call. Give `--app-id` once the app is registered; mock mode never reads it.

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db,simple-group,simple-email,simple-limiter --sign-in --no-install --json
   ```

2. **Install the packages** at the ranges the registry resolves. The same line upgrades an existing project:

   ```bash
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-group@^0.7.1 @pilely/simple-email@^0.5.0 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
   ```

   Install only the packages the app uses; `@pilely/core` and `@tanstack/react-query` always. A `0.x` caret range stays within its minor version (`^0.8.1` takes `0.8.x`, never `0.9`), so moving to a new minor is a new install line. Check what a range resolves to with `npm view @pilely/simple-db@'^0.8.1' version`.

3. **Check the switch** in the project, or add it to a project the scaffolder did not make: the file `app/.env.mock` holds exactly

   ```bash
   VITE_PILELY_MOCK=1
   ```

   and `app/package.json`'s `scripts` holds `"dev:mock": "vite --mode mock"`. Never put the variable in `.env`, `.env.production` or the shell that builds the bundle.

   If the pages show owner-only screens with the house owner check (`user?.id === import.meta.env.VITE_OWNER_ID`, as in `https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`), add the mock user's id to the same file, so that check matches the signed-in mock user:

   ```bash
   VITE_OWNER_ID=mock-user
   ```

   Only in `.env.mock`, which only `vite --mode mock` loads: the real build gets the owner's real `user_id` (from `POST /~/me`) on its command line, and `mock-user` never goes into `.env`, `.env.production` or a published bundle.

4. **Run the pages in mock mode** and open the address Vite prints (`http://localhost:5173`):

   ```bash
   npm --prefix app run dev:mock
   ```

5. **Try every flow** with the mock tools below: signed out, signed in (as the owner, whose owner-only screens show once `VITE_OWNER_ID=mock-user` is in `.env.mock`), with sample content, with the real policies applied, and after `resetMock()`. Then go through the list of what the fakes do not model and note what is left for the real app.

6. **Build the real bundle** without mock mode, then follow the setup calls of the app's own recipe (register, database, tables, policies, bundle upload) and its "Try it" step on the published app:

   ```bash
   npm --prefix app run build
   ```

   The scaffolder's `npm --prefix app test` runs the generated `index.html` conformance test (the `client.js` and `pilely-app` tags) and never needs mock mode.

## Frontend code

Seed sample content once, after the imports, only in mock mode (`.pilely/reference-code/npm/core/README.md` → `## Mock mode`). Every `@pilely/simple-*` package registers its fake when it is imported, and `App` imports the ones the app uses, so the seed reaches them:

```tsx
// main.tsx
import { createRoot } from "react-dom/client";
import { PilelyProvider, isMockMode, seedMock } from "@pilely/core";
import { App } from "./App";

if (isMockMode()) {
  // Applies once per origin: later loads keep what you changed since.
  seedMock({
    signedIn: true, // start signed in as the mock user, who owns the app
    tables: {
      posts: [
        { title: "Hello", body: "The first post", status: "published" },
        { title: "Draft", body: "Not yet", status: "draft" },
      ],
    },
  });
}

createRoot(document.getElementById("root")!).render(
  <PilelyProvider>
    <App />
  </PilelyProvider>,
);
```

Seeded rows are created as the mock user's, in tables created on first use, which are open. A page that worked against an open table can still be refused by the real one, so apply the real policies in mock mode too: the same set the setup calls send, with the platform-wide ids from `@pilely/simple-group` (the fakes answer fixed test ids and recognise them). A bar shown only in mock mode holds the tools (`.pilely/reference-code/npm/simple-db/README.md` → `## Mock mode`, `### Who can read and change rows`):

```tsx
// MockBar.tsx: render <MockBar /> in App only when isMockMode()
import { isMockMode, resetMock, usePilelyAuth } from "@pilely/core";
import { useSetTableAccess } from "@pilely/simple-db";
import { anonymousGroupId, authenticatedGroupId } from "@pilely/simple-group";

export function MockBar() {
  const { user, signIn, signOut } = usePilelyAuth();
  const setAccess = useSetTableAccess();
  if (!isMockMode()) return null;

  async function applyRealPolicies() {
    const anon = await anonymousGroupId();
    const auth = await authenticatedGroupId();
    const published = [
      { group: anon, rows: { status: "published" } },
      { group: auth, rows: { status: "published" } },
    ];
    // The same body as the real access/set: replaces the policies and deny_group whole.
    setAccess.mutate({
      table: "posts",
      access: {
        policies: { "records/list": published, "records/get": published, "files/download": published },
        deny_group: null,
      },
    });
  }

  return (
    <aside role="note">
      Mock data: nothing here reaches Pilely. Signed in as {user ? `@${user.handle}` : "nobody"}.
      {user ? <button onClick={signOut}>Sign out</button> : <button onClick={() => void signIn()}>Sign in</button>}
      <button onClick={() => void applyRealPolicies()} disabled={!user}>Apply the real policies</button>
      {setAccess.error && <span role="alert">{setAccess.error.message}</span>}
      <button
        onClick={() => {
          resetMock(); // every fake and the identity, back to signed out
          location.reload(); // the seed applies again on this load
        }}
      >
        Reset
      </button>
    </aside>
  );
}
```

- **Signed-out flows:** apply the real policies signed in (only the owner may), then sign out: a list now shows only `published` rows, and a signed-out create on a table whose `records/create` policies do not name the anonymous group appears, rolls back and leaves `PilelyError(404)` in the hook's `error`.
- **Bad policies show up here:** `useSetTableAccess` answers the service's `400 bad_request` with its reason for a policy key that is not one of the seven, a filter on a column the table does not have yet, an operator its type does not take, or a removed setting such as `read_group`.
- **Files:** pick a file and see it through its `blob:` link; reload and the field keeps its `DbFile` but has no link.
- **Email:** a template send logs to the console and returns `{ send_id }`; nothing is mailed.
- **Bot checks:** `solveChallenge()` shows its badge, but the answer is never checked.

`isMockMode()` is `false` in the production build, so `MockBar` renders nothing there, and the build holds none of the fakes.

## Security pitfalls

- **Passing in mock mode is not passing on the platform.** Before telling the owner it works, try on the published app everything the fakes do not model: your own groups (members, staff, editors, `deny_group` bans), a signed-in person who is not the owner (sign in with a second account), group changes from a page (refused there), emails actually arriving, daily caps, rate limits (`429`), bot checks (`403 challenge_required`), `email_not_ready`, `storage_exceeded` and pending states.
- **The signed-in mock user is the owner and bypasses every policy.** A signed-in flow that works in mock mode says nothing about what a signed-in visitor may do; only the signed-out flows test the policies.
- **A table the page never created is open in mock mode.** Apply the real policies before trying a flow, or a page that reads a private table will work in mock mode and answer `404` for real.
- **Never build the production bundle in mock mode.** Keep `VITE_PILELY_MOCK=1` only in `.env.mock`; a bundle built with it talks to fakes in the visitor's browser and saves nothing.
- **Mock ids are not real ids.** `mock-app`, the mock user (`mock-user`, kept as `VITE_OWNER_ID` only in `.env.mock`) and the fixed test group ids never go into a bundle, a policy or the app's `README.md`; the real ones come from register and `simple_group`.
- **Seed and mock state stick per origin.** `seedMock` applies once; after changing the seed, reset and reload. Mock data lives only in that browser's `localStorage`.
- **The fake answers at once.** Loading and pending states, and an optimistic row's rollback delay, are only visible on the real app.

## What it costs the owner

Nothing. Mock mode calls no pilely.app service, needs no account and no registered app, and installing the packages from the npm registry is free. Costs start with the app's real setup calls and its visitors: see the "What it costs the owner" section of the app's own recipe, and `https://pam.pilely.app/pricing`.

## Agent surface

The project's own `README.md` (the one the scaffolder writes, kept with the code) states how to run the pages in mock mode (`npm run dev:mock`), what the seed holds, what the mock tools do, and which flows were tried only in mock mode and still need the published app.

The app's manual for agents, the `README.md` sent as `readme_md` at registration, says nothing about mock mode: it describes the real app, and never carries a mock id.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.