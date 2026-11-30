# Open board

Any signed-in user posts, everyone reads, authors edit and delete their own posts, and the owner moderates. A frontend-only app: a public bundle, `simple_db` tables every signed-in user can add rows to and change their own rows in, owner-only tables for settings, a `banned` `simple_group` group, images people post kept in their posts' `file` columns, and `simple_limiter` limits on posting. `simple_db` enforces who may change a row and keeps banned users from writing; the pages apply the few remaining rules when they read.

## What it fits

Forum or community board, comments and likes under posts, guestbook, reviews wall, Q&A board, link-sharing hub, user photo wall, recipe-sharing community, public poll with visible votes, "when can you meet" poll, potluck, volunteer or office-hours sign-up sheet, feature-request voting board, classifieds where people contact each other off-platform, and a member directory where members keep their own profile.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The pages, the rules code, the owner's user id and handle | Anyone | The owner's agent, by uploading a new bundle |
| Board tables in `simple_db` (`posts`, `comments`, `votes`, `claims`, ...) | One row per post, comment, vote or claim, edited in place by its author | Anyone | Any signed-in user who is not banned (create, and update and delete their own rows); the owner (any row) |
| Owner tables in `simple_db` (`board`, `pinned`) | Board settings (title, rules text, poll options, slots, closing time) and pinned posts | Anyone | The owner |
| `file` columns on the board tables (`image`) | Images people post, each held by its post, billed to the owner | Whoever reads the post: signed-in users, and signed-out readers on a table whose `files/download` policies name the anonymous group | The poster, on their own posts (attach, replace, remove); the owner, on any post |
| `simple_group` | A `banned` group; the tables also name the two platform-wide groups (anonymous, authenticated) | | The owner's agent, on `simple_group` directly (the `banned` group) |
| `simple_limiter` | Limits on creating, changing and reading board rows, and optionally a bot check on posting | | |
| `simple_email` (optional) | The app's email account, used for the owner's new-row email from `<label>@pilely-app-email.com` | | `simple_db` (the owner's new-row email) |

`simple_db` enforces the write rules: a board table's `records/update` and `records/delete` policies hold only on the rows the caller submitted (`{"_submitter_user_id": "$$CALLER_ID"}`), so an author may update and delete only their own rows, anyone else's row answers the uniform `404` and stays unchanged, and members of the table's `deny_group` cannot create, update, delete or upload at all (`https://simple-db.pilely.app/README.md` → `### Table access: policies`).

**Reading.** The pages read with the `@pilely/simple-db` hooks, signed in or signed out. List the rows a view needs with an `eq` filter on the thing they belong to (`post_id`, `poll_id`, `slot_id`) and follow the cursor until it ends (`hasNextPage` is `false`) (`https://simple-db.pilely.app/README.md` → `### Filter`). A page can hold fewer rows than `limit`, or none, while the cursor continues, so only its end ends the read. Then apply the rules below to the full set.

**Posting.** When `usePilelyAuth().user` is `null`, show "Login with Pilely" wired to `signIn()`. Signed-in users create rows with `useCreateRecord`. Never declare author or time columns: every row carries the server-stamped `_submitter_user_id`, `_submitter_handle` and `_created_at_ms` (`### Submitter fields on every record`). Signed-out readers get rows without `_submitter_user_id`, so their pages key the rules on `_submitter_handle` instead. A handle is never renamed, so it names the same author for as long as the author's account exists. Deleting an account releases its handle, and a later signup may be given the same handle (`https://simple-db.pilely.app/README.md` → `### Submitter fields on every record`).

**Editing and deleting.** The author updates their own row in place (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`) or deletes it (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/delete`). Show "edit" and "delete" only on rows whose `_submitter_user_id` is the signed-in user; `simple_db` answers anyone else `404`. To keep two tabs from overwriting each other, send `ifVersion` with the `_version` the page showed (`### Compare-and-set loop`).

**The rules, applied on every read:**

- **One vote per author:** each voter creates their vote with `key` set to the target's id (`### Create once per external event`). Keys are unique per author and table, so a second create answers `409 key_exists` with the existing vote's `id`; change the vote by updating that row, and unvote by deleting it. Count a vote only when its `_key` equals its `post_id`: `key` is any string the voter picks and an author may update their own row's columns, so a vote created under another key, or moved to another target, does not count. That leaves at most one counted vote per author per target.
- **First claim wins:** a slot belongs to the claim with the earliest `_created_at_ms` (ties broken by `id`). Read a slot's claims with `order: "oldest"` (`### POST /apps/{app_id}/tables/{table}/records/list`), so the earliest claim comes first. Later claims show as the waitlist. Create each claim with `key` set to the slot's id, so an author holds at most one claim per slot, and count a claim only when its `_key` equals its `slot_id`: a claim moved to another slot keeps its early `_created_at_ms`, so it must not count there. A release is the author deleting their claim; the next claim moves up.
- **Closing time:** ignore rows created after the `closes_at_ms` in the `board` row. To stop edits too, close the board with `access/set`, leaving out the board tables' `records/create`, `records/update`, `records/delete` and `files/upload/start` keys (owner only).
- **Owner posts:** mark rows whose author is the owner's id (or handle, signed out) as official.

Bans need no rule in the page: `simple_db` refuses a banned user's writes.

**Hearing about new posts.** Turn on the new-row email of the board tables the owner wants to watch (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/tables/{table}/notify/set`). With `each`, `simple_db` emails the owner soon after people other than the owner add rows, at most one email per table every 10 minutes; with `daily`, one digest per UTC day with that day's count. The email goes to the owner's own account email and holds only how many rows arrived, the table's name, the period and a link to the app: never a post's text or its author. It is a send from the app's `simple_email` account, billed to the owner and counted against the app's daily cap like any send, so it needs that account; a refused or failed send is dropped, never retried. The owner's own posts never count, and neither do edits or deletes. On a busy board pick `daily`, or watch only `posts`. The whole pattern: `https://pam.pilely.app/recipes/email/notify_owner_on_new_row`.

**Moderation.** The owner moderates in one or both of these ways:

- **An owner-only panel inside the app.** Show it when `usePilelyAuth().user?.id` equals the owner's user id. Get the id and handle from `https://pilely.app/README.md` → `### POST /~/me` and put them in the bundle at build time.
- **The owner's agent,** with an app token for this app for rows and images: `pilely_fetch POST <url> --as <label>.pilely.app` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`).

Ban and unban change a group, and a group changes only through `simple_group` directly: the owner's agent, with a token minted for `simple-group.pilely.app` itself (`pilely_fetch POST <url>` with no `--as`). The panel inside the app cannot ban: `simple_group` answers every group change made through an app's token with the uniform `404` (`https://simple-group.pilely.app/README.md` → `## Auth`). Every other operation works from either.

Moderation operations: **remove** a post by deleting its row, which deletes its images (`https://simple-db.pilely.app/README.md` → `### File columns`), or remove only an image by setting the post's `image` to `null`; **ban**, from the owner's agent, by adding the author's `_submitter_user_id` to the `banned` group (`https://simple-group.pilely.app/README.md` → `### POST /groups/{group_nanoid}/members/add`): within 5 seconds their creates, updates and deletes answer `404`, while they can still read; **unban** by removing them from it; **one author's posts**: list a table with `eq` on `_submitter_user_id` (`simple_db` → `### Filter`), following the cursor through short and empty pages, to review or delete what a banned user already posted, their images going with the rows; **pin** by writing to `pinned`; **close** by setting `closes_at_ms` in `board`, or by leaving every board table's write keys out of its policies with `access/set`.

**Images.** A board table that takes images has a `file` column (`image`), and the poster attaches the image when creating or updating their own post (`https://simple-db.pilely.app/README.md` → `### File columns`): with `@pilely/simple-db` the `File` is the field's value; without it, `### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`, the PUT to its `upload_url`, then `{"upload": "<upload_id>"}` in the row write. A file belongs to its post: whoever reads the post reads the image, so on a board table whose read policies name the anonymous group signed-out readers see it at once, like the text. To keep images for signed-in readers only, put them in their own table whose `records/list`, `records/get` and `files/download` name only the authenticated group (`post_images`, one row per image with `post_id`, the board tables' write policies and `deny_group`). The pages read rows with `fileUrls: true` and use each field's `url` at once, and show a placeholder for a field that is `null`. Every image is billed to the owner and counts toward the owner's storage. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`).

**Groups** (`https://simple-group.pilely.app/README.md` → `### POST /groups/create`), created and changed only by the owner's agent on `simple_group` directly: the `banned` group, holding the banned users. As a `deny_group`, `null` means nobody is banned. The tables also name the two platform-wide groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person). Get each id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`### The anonymous and authenticated groups`); a page gets them from `anonymousGroupId()` and `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write them `<anonymous group id>` and `<authenticated group id>`. An API with no policy is the owner's alone.

**Tables** (`simple_db` → `### Table access: policies`):

| Table | Who lists, reads and downloads | Who creates and uploads | Who updates and deletes | `deny_group` |
| --- | --- | --- | --- | --- |
| Each board table | Everyone (signed-in readers only, if readers must sign in) | Every signed-in user | Each author, on their own rows | the `banned` group |
| Each owner table (`board`, `pinned`) | The same as the board tables | The owner | The owner | `null` |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create` (`<banned group id>` is the `banned` group's id). Each board table:

```json
{ "policies": {
    "records/list":       [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":        [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download":     [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/create":     [ {"group": "<authenticated group id>", "rows": {}} ],
    "files/upload/start": [ {"group": "<authenticated group id>", "rows": {}} ],
    "records/update":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ],
    "records/delete":     [ {"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}} ] },
  "deny_group": "<banned group id>" }
```

Each owner table: the board tables' three read keys (`records/list`, `records/get`, `files/download`) and nothing else, with `"deny_group": null`. If readers must sign in, drop the anonymous group's policy from the three read keys of every table.

**Sorts**, chosen in the same `tables/create` call and with the same care as the policies (`https://simple-db.pilely.app/README.md` → `### Sorts`): one per order the pages list a table in, and no more, since each sort adds write units to every write and a copy of every row to storage. Board tables keep the default, creation order: posts newest first, claims oldest first. Declare another only for an order a page really shows, such as `starts_at` on a board of dated slots.

**Images** (`simple_db` → `### File columns`): no setting of their own; the table's policies decide. A poster attaches, replaces and clears images only on their own posts (the own-rows `records/update` policy), a banned user cannot upload or attach one (`deny_group`), and the owner can clear any image or delete any post with its images.

**Email (optional)** (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`): one account for the app, with just its `app_id`, only for the owner's new-row email; it needs no template and no `reply_to` (the new-row email never carries a `Reply-To`). The owner sends no mail from the panel or the agent: the owner is refused on the freestyle send from every surface (`### Who can send from an account`). The one other mail a page can send is a template send, which goes only to the address the owner stored on the template, for example an email to the owner per report of a post (`### POST /accounts/{app_id}/templates/{template_nanoid}/send`, set up as in `https://pam.pilely.app/recipes/email/email_owner_from_signed_out_form`, with the authenticated group as `send_group`); every send is billed to the owner. Mail to the people who post needs a backend's freestyle send (`https://pam.pilely.app/recipes/email/confirmation_email_to_visitor`).

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): on `simple-db.pilely.app`, per board table, one policy on `records/create` keyed `user` per minute and one per day, sized for an active poster, and one each on `records/*/update` and `records/*/delete` keyed `user`. One policy on `records/list` and one on `records/*/get` for all the app's tables, keyed `ip`: they also cap the image links `fileUrls` adds. One on `/apps/<pile_id>/tables/*/files/*/upload/start` keyed `user` per day, because the owner pays for every posted image. The owner is never counted, so the owner's moderation runs use up none of them. How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

**Bot check (optional):** a challenge policy on each board table's `records/create` (`https://simple-limiter.pilely.app/README.md` → `### POST /challenge_policies/create`) makes every post solve a proof-of-work puzzle first, which slows a script posting for a signed-in account; a create without an answer is `403 challenge_required`, the owner's own included. The page sends each create with `@pilely/simple-db`'s `challenge` option. The whole pattern: `https://pam.pilely.app/recipes/abuse_protection/bot_check_on_public_writes`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group`, `simple_limiter` and `simple_email` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a feature-request board: `posts` with an image, `votes`, and the owner's `board`.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Feature requests"},
     "description_i18n": {"en": "Ask for a feature, vote for the ones you want"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id and handle** (`### POST /~/me`: `user_id`, `user_handle`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Create the `banned` group** on `simple_group` directly, and read the two platform-wide ids (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/create '{"display_name": "Feature board banned"}' --json
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

4. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

5. **Create each table** with its policy set and sorts (`### POST /apps/{app_id}/tables/create`). `votes` takes the same body as `posts` with its own columns (`post_id` text, `value` integer) and no `image`:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "posts",
     "columns": [{"name": "title", "type": "text"}, {"name": "body", "type": "text"}, {"name": "image", "type": "file"}],
     "policies": {
       "records/list":       [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":        [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download":     [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/create":     [{"group": "<authenticated group id>", "rows": {}}],
       "files/upload/start": [{"group": "<authenticated group id>", "rows": {}}],
       "records/update":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}],
       "records/delete":     [{"group": "<authenticated group id>", "rows": {"_submitter_user_id": "$$CALLER_ID"}}]
     },
     "deny_group": "<banned group id>"
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "board",
     "columns": [{"name": "title", "type": "text"}, {"name": "rules_md", "type": "text"}, {"name": "closes_at_ms", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": []
   }' --as <label>.pilely.app
   ```

6. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every owner table's `policies` hold only the three read keys, and every board table answers the own-rows filter on `records/update` and `records/delete` and the `banned` group as `deny_group`.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

7. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "posts per minute", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 3, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "posts per day", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 30, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "image uploads per day", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/files/*/upload/start", "key": "user",
     "strategy": {"type": "fixed_window", "limit": 10, "window_secs": 86400}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "board lists per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/list", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 60}
   }'
   ```

   The same shape makes the rest: `votes` create per minute and per day, `records/*/update` and `records/*/delete` keyed `user`, and `records/*/get` keyed `ip`.

8. **Optionally, the bot check** on posting (`### POST /challenge_policies/create`):

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/challenge_policies/create '{
     "name": "posts bot check", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/posts/records/create"
   }'
   ```

9. **Optionally, the new-row email:** create the email account (`https://simple-email.pilely.app/README.md` → `### POST /accounts/create`), then turn on the new-row email of the watched board tables, `each` or `daily` (`simple_db` → `### POST /apps/{app_id}/tables/{table}/notify/set`); the call answers `400 email_not_ready` until the account exists.

   ```bash
   pilely_fetch POST https://simple-email.pilely.app/accounts/create '{"app_id": "<pile_id>"}' --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/posts/notify/set '{"new_row_email": "daily"}' --as <label>.pilely.app
   ```

   List the tables again to check that each watched table answers that `new_row_email`.

10. **Write the `board` row** with an app token for this app:

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/board/records/create '{"fields": {"title": "Feature requests", "rules_md": "Be kind. One vote per request.", "closes_at_ms": null}}' --as <label>.pilely.app
    ```

11. **Build the pages**, with the owner's id and handle in the bundle, and install the packages at ranges the registry resolves (`@pilely/simple-limiter` only with the bot check):

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @pilely/simple-limiter@^0.5.0 @tanstack/react-query@^5
    VITE_OWNER_ID=<user_id> VITE_OWNER_HANDLE=<user_handle> npm --prefix app run build
    ```

12. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

13. **Try it:** sign in as two accounts and post from each. Check that each can edit its own post and gets `404` editing or deleting the other's, and that an account added to `banned` gets `404` on its next post within 5 seconds and can post again after removal:

    ```bash
    pilely_fetch POST https://simple-group.pilely.app/groups/<banned group id>/members/add '{"subject_type": "user", "subject_id": "<user id>"}'
    pilely_fetch POST https://simple-group.pilely.app/groups/<banned group id>/members/remove '{"subject_type": "user", "subject_id": "<user id>"}'
    ```

    With the new-row email on, check that the owner's account email received the notification, or that the account's `sent_today` counts it (`simple_email` → `### POST /accounts/{app_id}/info`).

**Later changes:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the `policies` and the `deny_group` whole on every call, so send the table's whole policy set, `deny_group` included, every time; `new_row_email` changes only with `notify/set`. Add columns with `### POST /apps/{app_id}/tables/{table}/columns/add`. A limiter or challenge policy cannot be changed: disable it and create a new one. Tables cannot be renamed or dropped.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`). Posts with their counted votes, posting with an optional bot check, and an author's own edits (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Conditional writes, keys and counters`, `### Bot checks`; `.pilely/reference-code/npm/simple-limiter/README.md`):

```tsx
import { useEffect } from "react";
import { SignedIn, SignedOut, usePilelyAuth } from "@pilely/core";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecords,
  useUpdateRecord,
  type DbFile,
  type DbRecord,
} from "@pilely/simple-db";
import { getChallenge, solveChallenge } from "@pilely/simple-limiter";

interface Post extends DbRecord {
  title: string;
  body: string;
  image: DbFile | null;
}
interface Vote extends DbRecord {
  post_id: string;
  value: number;
}

const OWNER_HANDLE = import.meta.env.VITE_OWNER_HANDLE as string;

export function Board() {
  const { user, signIn } = usePilelyAuth();
  const posts = useRecords<Post>("posts", { fileUrls: true });
  // Only with the challenge policy of setup step 8: each create gets, solves and sends a fresh answer.
  const createPost = useCreateRecord<Post>("posts", {
    challenge: async () => solveChallenge(await getChallenge()),
  });
  const updatePost = useUpdateRecord<Post>("posts");
  const deletePost = useDeleteRecord("posts");

  return (
    <main>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely to post</button>
      </SignedOut>
      <SignedIn>
        <PostForm onPost={(title, body, image) => createPost.mutate({ title, body, image })} />
      </SignedIn>
      {posts.data?.map((p) => (
        <article key={p.id}>
          <h3>
            {p.title} <small>@{p._submitter_handle}{p._submitter_handle === OWNER_HANDLE && " (official)"}</small>
          </h3>
          {p.image?.url && <img src={p.image.url} alt="" />}
          <p>{p.body}</p>
          <Votes postId={p.id} />
          {user?.id && p._submitter_user_id === user.id && (
            <>
              <button onClick={() => updatePost.mutate({ id: p.id, patch: { image: null }, ifVersion: p._version })}>Remove image</button>
              <button onClick={() => deletePost.mutate({ id: p.id, ifVersion: p._version })}>Delete</button>
            </>
          )}
        </article>
      ))}
      {posts.hasNextPage && <button onClick={() => void posts.fetchNextPage()}>Older</button>}
    </main>
  );
}

function Votes({ postId }: { postId: string }) {
  const { user } = usePilelyAuth();
  const votes = useRecords<Vote>("votes", { eq: { post_id: postId }, limit: 100 });
  // One row per author and post: the key is the post's id, so a second vote is 409 key_exists.
  const vote = useCreateRecord<Vote>("votes", { key: (f) => f.post_id });

  // Read every page before counting; count a vote only when its _key is its post_id.
  useEffect(() => {
    if (votes.hasNextPage && !votes.isFetchingNextPage) void votes.fetchNextPage();
  }, [votes.hasNextPage, votes.isFetchingNextPage]);
  const counted = (votes.data ?? []).filter((v) => v._key === v.post_id);
  const total = counted.reduce((sum, v) => sum + v.value, 0);

  return (
    <span>
      {votes.hasNextPage ? "…" : total}
      {user && <button onClick={() => vote.mutate({ post_id: postId, value: 1 })}>+1</button>}
    </span>
  );
}
```

`PostForm` stands for the page's own form, handing over a `File` from an `<input type="file">` (or `null`). Render post text as text, as here, or sanitized markdown. A banned author's create is the uniform `404` in `createPost.error`; a refused bot check is `403 challenge_required` or `challenge_failed`, and the next attempt solves a new puzzle by itself. Run these pages in mock mode while building (the fakes ignore `challenge`): `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Only votes and claims are capped**, by their keys: the pages count a vote or claim only when its `_key` equals its target column, which leaves one per author per target. Extra votes and claims under other keys, and extra posts and comments, are still stored, billed to the owner and returned by a raw `records/list`. The limiter keeps the volume down, a bot check slows scripts, and the owner deletes.
- **Key every rule on the server-stamped fields** (`_submitter_user_id`, `_submitter_handle`, `_created_at_ms`, `id`), never on a column the poster sends.
- **A ban stops new writes, not old rows.** Rows a user posted before the ban stay readable until the owner deletes them. A ban names a user id, so a later account given the same handle is not banned.
- **Read every page before counting.** A count over the first page only is wrong.
- **An edit replaces the row.** No old version is kept, so the owner sees only the current text, and a deleted row is gone.
- **Every row shows its author's handle.** Tell posters before they post.
- **Posted values are what the poster typed.** Show scores, prices and counts as claims.
- **Render posts as text or sanitized markdown, never as raw HTML,** and load no third-party scripts you do not trust: while the owner has the app open, any script on the page can delete every row.
- **Deleting a post deletes its images for good**, whoever deletes it, its author or the owner; clearing or replacing the `image` field deletes the old image too.
- **An image is exactly as public as its post.** On a board whose read policies name the anonymous group every posted image reaches signed-out readers at once; there is no per-image review. A poster can replace or clear their own image at any time.
- **Everything in the tables, the bundle and `README.md` is public,** vote keys included.
- **A bot check challenges the owner too.** With a challenge policy on `posts` create, the owner's own posts, from the panel or the agent, must carry an answer.
- **Signing in takes only an email.** People sign in with "Login with Pilely" and a one-time code sent to their email, with no password. Reading the board needs no sign-in at all. Keep posting signed in: a `records/create` policy naming the anonymous group would take posts from people who will not sign in, but such a post has no author to ban (`deny_group` names user ids) and cannot be edited or deleted by its poster, and a `user`-keyed limit never counts a signed-out visitor, so only `ip` and `all` policies cap them. To take messages from people who will not sign in, use a signed-out form (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`).
- **If the owner's balance runs out, the board stops serving data and taking images.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every post, vote, read and image is charged to the owner, whoever makes it (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read and write:** the `@simple_db` row plus its read and write units; a list with an `eq` filter pays for every row it read (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Images:** each upload and each download link, at the `@simple_db` files row, whatever the size.
- **New-row email (optional):** each notification is one email at the `@simple_email` row, counted against the app's daily cap (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **Storage:** posts and votes by their billed size, images by their size, and each banned user as a group member (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter and challenge policies, and the calls they refuse (`https://pam.pilely.app/pricing/traffic`, What counts and what does not). Limits are what keep a busy or abused board's cost bounded.

To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: any signed-in user posts, anyone reads, the owner moderates.
- The app's id and address, and the owner's handle.
- Every table: name, purpose, columns with types and meaning, who writes it, its sorts, and the `eq` filters the pages use.
- The rules above, stated exactly, so an agent computes the same counts and winners as the pages.
- How a signed-in user's agent posts, votes, claims, and edits and deletes its own rows, always with an app token for this app, how it attaches an image (`upload/start`, the PUT, then `{"upload": "<upload_id>"}` in the row write), how an image field becomes a link (`file_urls: true`), and, with a bot check, that each post needs a solved challenge in `X-Pilely-Challenge`.
- How the owner's agent moderates: remove (rows, with their images, or an image alone), ban and unban (on `simple_group` directly, with a token for `simple-group.pilely.app` itself), list one author's posts, pin, close; and which tables email the owner a count of new rows (`new_row_email`).

Update `README.md` whenever a table, column or rule changes.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.