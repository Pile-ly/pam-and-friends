# Only me

The owner is the only person who ever reads or writes the app. A frontend-only app: a private bundle, plus `simple_db` tables, photos and files included in their rows' `file` columns, that carry no policies, so they are the owner's alone.

## What it fits

Habit tracker, journal or diary, mood, sleep or medication log, budget and expense tracker, cash book, reading list, workout log, meal log, personal CRM or birthday list, job-application tracker, subscription tracker, collection or home inventory, to-do list and notes, bookmarks and read-later, personal recipe box, trip itinerary, plant, pet or baby care log, solo-seller inventory, freelance invoice register, and moodboard.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` | The pages | The owner | The owner's agent, by uploading a new bundle |
| Owner-only `simple_db` tables | Every entry: habits and check-ins, transactions, books, plants and waterings, and a one-row `settings` table | The owner | The owner |
| `file` columns in those tables (`photo`, `receipt`, ...) | Photos and files, each held by the row it belongs to | The owner | The owner |

**Reading and writing.** The pages call every table, files included, through the `@pilely/simple-db` hooks inside `@pilely/core`'s `<PilelyProvider>`; the hooks send each call with `window.pilely.fetch`. Only the owner can open the app, so the pages need no owner check. When the owner is signed out (after an in-app sign-out), show a "Login with Pilely" button wired to `signIn()` from `usePilelyAuth()`.

**The owner's agent.** It reads and writes the same tables, always with an app token for this app: `pilely_fetch POST <url> --as <label>.pilely.app` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`). Use it for bulk imports (a bank export, a book list), summaries and corrections.

**Operations:**

- **Log an entry:** create a row. Use `_created_at_ms` as the time it was logged (`https://simple-db.pilely.app/README.md` → `### Submitter fields on every record`). Add a `date` column when the owner can log for another day, such as yesterday's habit check-in.
- **Edit or remove:** update or delete the row in place.
- **Views and totals:** give rows the column a view groups by (`habit_id`, `plant_id`, `month`) and read with an `eq` filter. A view in another order than newest first lists in a sort declared for it (a `date` column, ascending), and a date range is a `where` range on that sort, which reads only the rows in the range. A number of entries is `useRecordCount` (`count: true`). Follow the cursor to the end (`fetchNextPage` until `hasNextPage` is `false`) before showing a total, a streak or a search result (`simple_db` → `### Filter`).
- **Settings:** keep preferences (currency, categories, units) as one row in a `settings` table, updated in place.
- **Photos:** a photo is a value in its row: give the table a `file` column (`photo`) and attach the photo when the row is created or updated (`https://simple-db.pilely.app/README.md` → `### File columns`). Downscale first. With `@pilely/simple-db`, pass the `File` as the field's value and the hook uploads it in the same call; without it, call `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`, PUT the bytes to its `upload_url`, then write `{"upload": "<upload_id>"}` as the field. To show photos, read the rows with `fileUrls: true` (`file_urls: true` on the wire) and use each field's `url` at once; one photo's link comes from `useFileUrl` (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download`). Never store a link: ask again. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.
- **Replace or remove a photo:** attach a new upload to the field, or set it to `null`; the old file is deleted once the update commits.
- **Delete with photos:** deleting a row deletes every file it holds. `simple_db` never deletes one row because another went: to delete a parent (a plant), the page deletes its child rows (its waterings) first, listed with `eq` on `plant_id` to the end of the cursor, and their photos go with them.
- **Export:** the owner's agent lists every table to the end of its cursor.
- **Use the data in another of the owner's apps:** another app cannot read this app's tables, even with the owner's consent. A delegation grants only routes an app declared as delegable, and today only the operator can declare them, by SQL; no app can (`https://pilely.app/README.md` → `### POST /~/delegations/grant`). The owner's agent copies what the other app needs: it reads the rows with an app token for this app and writes them with an app token for the other app.

## Access setup

**The app:** `app_type: frontend`, `access_mode: private` (`https://pilely.app/README.md` → `### POST /~/apps/register`). How the access modes and sign-in work: `https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`.

**Groups:** none. An API with no policy is the owner's alone, so this app needs no `simple_group` group (`https://simple-db.pilely.app/README.md` → `### Table access: policies`).

**Tables** (`simple_db` → `### Table access: policies`): every table, `settings` included, carries no policies and no `deny_group`. The ready-made policy set, the same for every table, is the body of `access/set` and the access part of `tables/create`:

```json
{ "policies": {}, "deny_group": null }
```

Every one of the seven record and file APIs is then owner-only: nobody but the owner lists, reads, creates, updates, deletes, uploads or downloads.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. The default, creation order, lists entries newest first; add a `date` sort when the owner logs for other days, and give `settings` none (`"sorts": []`): it holds one row, and a table with no sorts still lists.

**Files** (`simple_db` → `### File columns`): a file has no setting of its own. It lives in a `file` column of a table above, and that table's policies decide who uploads, reads, replaces and deletes it: here the owner alone. Upload through the app's pages, or from the owner's agent with an app token for this app.

**Limiter policies:** none. Only the owner calls the app, and the owner is never counted by a limiter policy.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes with no `--as` (the login token), and every `simple_db` call with an app token for this app (`--as <label>.pilely.app`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers; `<pile_id>` is the `{app_id}` of every `simple_db` path. The example tables are a habit tracker's: `habits`, `checkins` with a photo, and `settings`.

1. **Register the app** as `private`, with its README (see Agent surface) (`https://pilely.app/README.md` → `### POST /~/apps/register`). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "private",
     "app_type": "frontend",
     "title_i18n": {"en": "Habits"},
     "description_i18n": {"en": "My daily habits and check-ins"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`). No body.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

3. **Create each table** with no policies and its sorts in the same call (`simple_db` → `### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "habits",
     "columns": [{"name": "name", "type": "text"}, {"name": "position", "type": "integer"}],
     "policies": {}, "deny_group": null,
     "sorts": ["position"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "checkins",
     "columns": [{"name": "habit_id", "type": "text"}, {"name": "date", "type": "text"},
                 {"name": "note", "type": "text"}, {"name": "photo", "type": "file"}],
     "policies": {}, "deny_group": null,
     "sorts": ["date"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "settings",
     "columns": [{"name": "currency", "type": "text"}, {"name": "week_starts", "type": "text"}],
     "policies": {}, "deny_group": null,
     "sorts": []
   }' --as <label>.pilely.app
   ```

4. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every table's `policies` is `{}`, its `deny_group` `null`, and its `sorts` the ones above.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

5. **Write the one `settings` row** (`### POST /apps/{app_id}/tables/{table}/records/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/settings/records/create '{"fields": {"currency": "EUR", "week_starts": "monday"}}' --as <label>.pilely.app
   ```

6. **Build the pages** with the scaffolder from `.pilely/reference-code`, then install the packages at ranges the registry resolves. The bundle needs no group id: the tables carry the access, files included.

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
   npm --prefix app run build
   ```

7. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`). List every file of `app/dist` with its exact size:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

8. **Try it:** open the app as the owner, add a check-in with a photo, reload, and check that the photo still shows.

**Later changes:** add a column, a `file` column included, with `### POST /apps/{app_id}/tables/{table}/columns/add` (`{"name": "receipt", "type": "file"}`); columns cannot be dropped, renamed or retyped. Create a new table with no policies as in step 3, and run the check in step 4 again. `### POST /apps/{app_id}/tables/{table}/access/set` replaces the policies and the `deny_group` whole: send `{"policies": {}, "deny_group": null}` every time. Tables cannot be renamed or dropped, so choose names with care. The access mode stays `private`: it is chosen at register and never changes. Replace the README with `### POST /~/apps/{pile_id}/update_readme` (`{"readme_md": "..."}`).

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle, which every app page must. Render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`):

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

One habit's check-ins, newest date first, with photos (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Files`):

```tsx
// App.tsx
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecords,
  useUpdateRecord,
  type DbFile,
  type DbRecord,
} from "@pilely/simple-db";

interface Checkin extends DbRecord {
  habit_id: string;
  date: string; // "2026-11-02"
  note: string | null;
  photo: DbFile | null;
}

export function App() {
  const { signIn } = usePilelyAuth();
  return (
    <>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      <SignedIn>
        <Checkins habitId="<a habit id>" />
      </SignedIn>
    </>
  );
}

function Checkins({ habitId }: { habitId: string }) {
  const list = useRecords<Checkin>("checkins", {
    eq: { habit_id: habitId },
    sort: { by: "date", dir: "desc" },
    fileUrls: true, // each photo's link, valid 5 to 10 minutes: never store it
  });
  const add = useCreateRecord<Checkin>("checkins");
  const update = useUpdateRecord<Checkin>("checkins");
  const remove = useDeleteRecord("checkins");

  function onAdd(date: string, note: string, photo: File | null) {
    // A File is uploaded (upload/start, PUT) and attached in this one call.
    add.mutate({ habit_id: habitId, date, note, photo });
  }

  return (
    <ul>
      {list.data?.map((c) => (
        <li key={c.id}>
          {c.date}: {c.note}
          {c.photo?.url && <img src={c.photo.url} alt="" />}
          <button onClick={() => update.mutate({ id: c.id, patch: { photo: null }, ifVersion: c._version })}>
            Remove photo
          </button>
          <button onClick={() => remove.mutate({ id: c.id, ifVersion: c._version })}>Delete</button>
        </li>
      ))}
      {list.hasNextPage && <button onClick={() => void list.fetchNextPage()}>More</button>}
    </ul>
  );
}
```

`add.error`, `update.error` and `remove.error` hold a `PilelyError` (`status`, `code`, `reason`); a `404` is the uniform denial, never a reason to retry (`.pilely/reference-code/npm/core/README.md` → `## Errors`). Run these pages with no account at all in mock mode: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Never give a table a policy**, least of all one naming the authenticated group (every signed-in person) or the anonymous group (every signed-out visitor), even though the app is private: a table's files are exactly as private as its rows.
- **Hiding a screen protects nothing.** The table policies are the protection, for rows and their files alike: run the check in setup step 4 after every access change.
- **Never store third-party API keys or passwords** in a table, the bundle or `README.md`. A key the app must use needs a server: `https://pam.pilely.app/recipes/server/secret_key_proxy`.
- **Render row content as text or sanitized markdown, never as raw HTML.** Load no third-party scripts you do not trust: any script on the page can read and rewrite every table.
- **On a `404`, show "not available"** and do not retry in a loop. When `usePilelyAuth().user` is `null`, offer sign-in; never decide that from a status code.
- **Lists longer than 100 rows:** list in a declared sort, narrow with `where` or `eq`, and follow the cursor; never sort or filter one page in the browser.
- **Deleting a row deletes its photos for good**, and so does clearing or replacing a `file` field. Export what the owner wants to keep first.
- **Never store a download link** in a row, the bundle or `README.md`: it stops working within 10 minutes.
- **If the owner's balance or storage runs out, the app stops loading or saving entries.** Photos count toward storage by their size. Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota`, `### POST /subscription/buy_traffic` and `### POST /subscription/buy_storage`.

## What it costs the owner

Everything is charged to the owner, who is also the only user (`https://pam.pilely.app/pricing`, The model and The balance). Quote the numbers from the pricing pages, never from memory:

- **Opening the app:** each page shell and each bundle file of a private app, served through a signed link (`https://pam.pilely.app/pricing/traffic`, Prices: "Each response our servers send" and "Each file of a protected or private website app").
- **Every table call:** the `@simple_db` row, plus the read and write units it uses; each sort adds write units to every write (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Photos:** each upload, and each link `fileUrls` or `useFileUrl` hands out, at the `@simple_db` files row (`https://pam.pilely.app/pricing/service_cost`, Per service), whatever the file's size.
- **Storage:** every row by its billed size and every photo by its size, against the free allowance (`https://pam.pilely.app/pricing/service_cost`, Storage; `https://pam.pilely.app/pricing`, Storage). One person's log rarely leaves the free allowance; photos are what fill it.
- **Nothing else:** no group, no limiter, no email, no server.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and only the owner can read it, with an app token for this app. It covers:

- What the app is: only the owner reads and writes.
- The app's id and address, and that every table carries no policies (owner only).
- Every table: name, purpose, columns with types and meaning, its sorts, and the `where` and `eq` filters the pages use (for example by `month`).
- How to read and write: the `records/list`, `records/create`, `records/<id>/update` and `records/<id>/delete` calls, always with an app token for this app, and how a `file` field becomes a link (`file_urls: true`, or the `download` route).
- How to add a photo (`upload/start` for the column, the PUT, then `{"upload": "<upload_id>"}` in the row write), and that deleting a row, or clearing or replacing its `file` field, deletes the photo.

Update `README.md` whenever a table or column changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.