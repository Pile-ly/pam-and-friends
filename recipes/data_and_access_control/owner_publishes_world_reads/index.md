# Owner publishes, world reads

The owner writes the content, and anyone reads it, signed-out visitors included. A frontend-only app: a public bundle, and `simple_db` tables only the owner writes, images included in their rows' `file` columns, with `simple_limiter` limits on what visitors read.

## What it fits

Portfolio or personal site, link-in-bio page, blog or newsletter archive, restaurant or café menu, service and price list, resume, changelog or release notes, docs, FAQ or knowledge base, recipe site, photo gallery, event or exhibition page, team schedule and results, status page, and a curated directory the owner maintains.

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` (or a custom domain bound to the app) | The pages, the owner's user id, and content that rarely changes | Anyone | The owner's agent, by uploading a new bundle |
| Public `simple_db` tables | Content the owner edits: posts, menu items, links, a one-row site profile | Anyone | The owner |
| Drafts tables in `simple_db` | Unpublished work | The owner | The owner |
| `file` columns in those tables (`cover`, `photo`, ...) | Images and files, each held by the row that shows it | Whoever reads the row: anyone (public tables) or the owner (drafts) | The owner |
| `simple_limiter` | Read limits on the public tables, image links included | | |

Put text and images that change monthly or less in the bundle. Put content the owner edits often in tables.

**Reading.** The pages read tables, and the links to their images, with the `@pilely/simple-db` hooks, signed in or signed out. On a public app `client.js` mints the anonymous credential for a signed-out visitor at boot, and `<PilelyProvider>` holds every call until it is ready (`.pilely/reference-code/npm/core/README.md` → `## What the provider does`).

**Editing.** The owner edits in one or both of these ways:

- **An owner-only editor inside the app.** Show it when `usePilelyAuth().user?.id` equals the owner's user id. Get that id from `https://pilely.app/README.md` → `### POST /~/me` (`user_id`) and put it in the bundle at build time. Hiding the editor is only a convenience: the tables refuse every other writer.
- **The owner's agent.** It always calls with an app token for this app: `pilely_fetch POST <url> --as <label>.pilely.app` (`https://pilely.app/README.md` → `### POST /~/mint/app_id_token`). It also updates content that lives in the bundle.

**Content operations:**

- **Publish:** create the row in the public table from the draft, then delete the draft row. A file lives in exactly one row, so the image goes into the public row as a new upload: the editor downloads the draft's image from its link into a `Blob` and passes it as the public row's field, or the owner's agent uploads the original again. Deleting the draft row then deletes the draft's copy.
- **Unpublish:** delete the public row, or move it back to drafts the same way.
- **Order:** give rows a `position` column, declare it as a sort of the table when you create it (`"sorts": ["position"]`, or `["position", "_created_at_ms"]` when a page also lists newest first), and read with `sort: { by: "position", dir: "asc" }`, following the cursor (`https://simple-db.pilely.app/README.md` → `### Sorts`). Sorting rows in the page instead is right only while the table fits in one page of 100 rows.
- **Site profile:** keep the title, bio and avatar as one row in a `site` table, updated in place.
- **Images:** a `file` column (`cover`, `photo`) on the row that shows the image, attached when the row is created or updated (`https://simple-db.pilely.app/README.md` → `### File columns`). The pages read rows with `fileUrls: true` and use each field's `url` at once; never store a link. A new upload in the field replaces the image, and `null` removes it; either way the old file is deleted. Every file pattern: `https://pam.pilely.app/recipes/data_and_access_control/files_and_media`.

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` (`https://pilely.app/README.md` → `### POST /~/apps/register`). A public app's bundle is served from the public CDN, and only a public app can be bound to a custom domain. How the modes work: `https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`.

**Groups:** none of the app's own. The public tables name the two platform-wide `simple_group` groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person) (`https://simple-db.pilely.app/README.md` → `### Table access: policies`). Get each id from `simple_group`, free to any caller through any app: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`); a page gets them from `anonymousGroupId()` and `authenticatedGroupId()` in `@pilely/simple-group`. The policies below write them `<anonymous group id>` and `<authenticated group id>`. An API with no policy is the owner's alone.

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`):

| Table | Who lists, reads and downloads | Who creates, updates, deletes and uploads |
| --- | --- | --- |
| Each public table (`posts`, `menu_items`, `links`, `site`, ...) | Everyone, signed out or signed in | The owner |
| Each drafts table (`post_drafts`, ...) | The owner | The owner |

The ready-made policy sets, each the body of `access/set` and the access part of `tables/create`. Each public table:

```json
{ "policies": {
    "records/list":   [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":    [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download": [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": null }
```

Each drafts table: `{"policies": {}, "deny_group": null}`.

Never give a public table a `records/create`, `records/update`, `records/delete` or `files/upload/start` policy: one naming the authenticated group lets every signed-in account write it.

**Sorts**, chosen in the same `tables/create` call and with as much care as the access (`### Sorts`): one per order a page lists the table in (`position` for a hand-ordered menu or link list, the default `_created_at_ms` for posts newest first, a `published_at` or `starts_at` column for dated items), and no more, because each sort adds write units to every write and a copy of every row to storage. A table read only by id or as one row (`site`) needs none: `"sorts": []`.

**Images** (`### File columns`): no setting of their own. An image in a public table is public like its row (its `files/download` policies match its `records/get` ones), signed-out visitors included; an image in a drafts table only the owner reads. Only the owner uploads, because only the owner writes the tables: from the editor, or from the owner's agent with an app token for this app. Downscale images before upload.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`, `### Who is counted`), all on `simple-db.pilely.app`:

- One on `records/list` and one on `records/*/get` for this app's tables, keyed `ip`, so signed-out readers are counted too (a `user` key never counts them). Set each well above what one person browsing uses.
- One on `/apps/<pile_id>/tables/*/records/*/files/*/download` keyed `ip`, set well above the images one visitor's browsing loads, and a second on the same path keyed `all` as a ceiling for every visitor together. The links `fileUrls` adds to a list are billed as downloads and ride on the list call, so the list policy caps those.

The owner is never counted by these policies, whatever token the owner's editor or agent uses, so size them for visitors only. More on limits and bot checks: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group` and `simple_limiter` with a token for that service itself (no `--as`). `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers. The example is a blog: `posts`, `post_drafts` and `site`.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Ana writes"},
     "description_i18n": {"en": "Notes on bread and baking"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id** for the editor check (`### POST /~/me`, `user_id`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   ```

3. **Read the two platform-wide group ids** (`group_nanoid` of each answer):

   ```bash
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

4. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

5. **Create each table** with its policy set and its sorts in the same call (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "posts",
     "columns": [{"name": "slug", "type": "text"}, {"name": "title", "type": "text"},
                 {"name": "body_md", "type": "text"}, {"name": "cover", "type": "file"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["_created_at_ms", "slug"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "post_drafts",
     "columns": [{"name": "slug", "type": "text"}, {"name": "title", "type": "text"},
                 {"name": "body_md", "type": "text"}, {"name": "cover", "type": "file"}],
     "policies": {}, "deny_group": null
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "site",
     "columns": [{"name": "title", "type": "text"}, {"name": "bio", "type": "text"}, {"name": "avatar", "type": "file"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": []
   }' --as <label>.pilely.app
   ```

6. **Check the tables** (`### POST /apps/{app_id}/tables/list`): every public table's `policies` hold only the three read keys, every drafts table's `policies` are `{}`, and every table's `sorts` are the ones the pages list in.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

7. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`). The limits are examples; size them for the site:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "blog lists per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/list", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "blog gets per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/get", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 120, "window_secs": 60}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "image links per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/files/*/download", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "image links, all visitors", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/files/*/download", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 20000, "window_secs": 86400}
   }'
   ```

8. **Build the pages**, with the owner's user id in the bundle (here as `VITE_OWNER_ID`), and install the packages at ranges the registry resolves:

   ```bash
   node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
   npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
   VITE_OWNER_ID=<user_id> npm --prefix app run build
   ```

9. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
   curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
   pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
   ```

10. **Add the first content** with an app token for this app, attaching each image in the same row write (`### File columns`): `upload/start` for the column, the PUT, then the create.

    ```bash
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/posts/files/cover/upload/start '{"content_type": "image/jpeg"}' --as <label>.pilely.app --json
    curl -X PUT "<upload_url>" -H "Content-Type: image/jpeg" --data-binary @cover.jpg
    pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/posts/records/create '{"fields": {"slug": "first-loaf", "title": "My first loaf", "body_md": "...", "cover": {"upload": "<upload_id>"}}}' --as <label>.pilely.app
    ```

11. **Try it** signed out in a private window: the post and its cover show. Then try the editor signed in as the owner.

**Later changes:** `### POST /apps/{app_id}/tables/{table}/access/set` replaces the policies and the `deny_group` whole: send the table's whole policy set above every time. `### POST /apps/{app_id}/tables/{table}/sorts/set` replaces a table's sorts: an added sort is `"building"` while existing rows are filled in, billed for each, so get them right at creation. A limiter policy cannot be changed: disable it (`### POST /policies/{id}/disable`) and create a new one. Tables cannot be renamed or dropped, so choose names with care.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle; render `<PilelyProvider>` once at the root, as in `.pilely/reference-code/npm/core/README.md`. The reader page and the owner's editor (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Files`):

```tsx
import { usePilelyAuth } from "@pilely/core";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecords,
  type DbFile,
  type DbRecord,
} from "@pilely/simple-db";

interface Post extends DbRecord {
  slug: string;
  title: string;
  body_md: string;
  cover: DbFile | null;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

export function Blog() {
  const { user } = usePilelyAuth();
  // Newest first (the table's first sort), each cover's link added to the page.
  const posts = useRecords<Post>("posts", { fileUrls: true, limit: 10 });
  return (
    <main>
      {posts.data?.map((p) => (
        <article key={p.id}>
          {p.cover?.url && <img src={p.cover.url} alt="" />}
          <h2>{p.title}</h2>
          <Markdown text={p.body_md} />
        </article>
      ))}
      {posts.hasNextPage && <button onClick={() => void posts.fetchNextPage()}>Older posts</button>}
      {posts.error && <p>Content unavailable.</p>}
      {user?.id === OWNER_ID && <Drafts />}
    </main>
  );
}

function Drafts() {
  const drafts = useRecords<Post>("post_drafts", { fileUrls: true });
  const publishRow = useCreateRecord<Post>("posts");
  const removeDraft = useDeleteRecord("post_drafts");

  async function publish(d: Post) {
    // A file lives in one row: copy the draft's image into the public row as a new upload.
    // No README states that the storage host answers this cross-origin GET with CORS:
    // if the fetch fails, publish without the cover and attach it again from the device.
    const cover = d.cover?.url
      ? await fetch(d.cover.url).then((r) => (r.ok ? r.blob() : null)).catch(() => null)
      : null;
    await publishRow.mutateAsync({ slug: d.slug, title: d.title, body_md: d.body_md, cover });
    await removeDraft.mutateAsync({ id: d.id, ifVersion: d._version }); // deletes the draft's copy
  }

  return (
    <ul>
      {drafts.data?.map((d) => (
        <li key={d.id}>
          {d.title} <button onClick={() => void publish(d)}>Publish</button>
        </li>
      ))}
    </ul>
  );
}
```

`Markdown` stands for a renderer that sanitizes: never set row content as raw HTML. A signed-out reader's calls work the same, through the anonymous credential; a write from anyone but the owner is the uniform `404`. Run these pages with no account in mock mode: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **Everything in a public table is public**, including columns the page never shows. Keep drafts in drafts tables and private notes in an owner-only table, never behind a `published` flag.
- **Everything in the bundle and the app's `README.md` is public.** Never put drafts, unreleased content or keys in them.
- **Hiding the editor protects nothing.** The table policies are the protection: run the check in setup step 6 after every access change.
- **An image is exactly as public as its row.** Keep an image that is not ready in a drafts row, never in a public row the page merely hides.
- **Render row content as text or sanitized markdown, never as raw HTML.** Load no third-party scripts you do not trust: while the owner has the app open, any script on the page can rewrite every table.
- **On a `404` from a public table**, show "content unavailable" and do not retry in a loop.
- **Lists longer than 100 rows:** list in a declared sort, narrow with `where` or `eq`, and follow the cursor (`simple_db` → `### Filter`).
- **Deleting a row deletes its images for good**, and so does clearing or replacing a `file` field. Keep the originals elsewhere when the owner may want them back.
- **Never store a download link** in a row, the bundle or `README.md`: it stops working within 10 minutes.
- **If the owner's balance runs out, the site stops serving data.** Check and top up with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_traffic`.

## What it costs the owner

Every visit is charged to the owner, whoever the visitor is (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each visit:** the page shell, and each bundle file from the public CDN (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Each read:** a `@simple_db` call plus its read units (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Each image shown:** one `@simple_db` download link, whatever the image's size (`https://pam.pilely.app/pricing/service_cost`, the `@simple_db` files row). Images are usually most of what a visit costs.
- **The owner's writes:** an ordinary write per row, each sort adding write units, and each image upload at the files row.
- **Storage:** rows by their billed size and images by their size (`https://pam.pilely.app/pricing/service_cost`, Storage).
- **Free:** the limiter policies (`@simple_limiter`), and calls they refuse are not counted as traffic (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

`https://pam.pilely.app/pricing` → What $10 covers has this recipe's shape worked out ("A public blog", "A photo gallery"), and `https://pam.pilely.app/pricing/traffic` → Example: a public blog shows the sum.

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md`, and anyone can read it. It covers:

- What the app is: anyone reads, only the owner writes.
- The app's id and address.
- Every table: name, purpose, columns with types and meaning, public or owner-only, its sorts and the one each page uses (for example `position` ascending), and the `where` or `eq` filters the pages use (for example by `slug`).
- How to read: the `records/list` and `records/<id>/get` calls, and how an image field becomes a link (`file_urls: true`, or the `download` route, through this app).
- How the owner's agent edits: always with an app token for this app, the drafts tables, how to attach an image (`upload/start`, the PUT, then `{"upload": "<upload_id>"}` in the row write), and the publish steps, the image's new upload into the public row included. Which content lives in the bundle.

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