# Files and media

Photos, attachments, documents and any other uploaded file. A file is a value in a row: a `simple_db` table declares a `file` column, a row holds at most one file in each such column, and the table's policies decide who uploads, sees, replaces and deletes it, exactly as they decide for the row. There is no file outside a row and no separate file service. A frontend-only app needs nothing more; this page covers every file pattern, with a public photo gallery as the worked example.

## What it fits

Photo gallery or portfolio, product photos in a shop catalogue, a listing with pictures, receipts on expenses, a document or certificate on a record, a profile picture, a screenshot on a bug report, an attachment on a contact form, a CV on a job application, a voice note or a short video on a post, a PDF menu, a downloadable price list.

Not here: a file a server must make or transform (resizing on the server, converting, scanning, generating a PDF), which needs a server (`https://pam.pilely.app/recipes/server`).

## Architecture

| Piece | Holds | Read by | Written by |
| --- | --- | --- | --- |
| The frontend bundle at `https://<label>.pilely.app` | The pages, the owner's user id | Anyone (a `public` app) | The owner's agent, by uploading a new bundle |
| An `albums` table | One row per album: title and position | Anyone | The owner |
| A `photos` table with two `file` columns, `thumb` and `image` | One row per photo: its album, caption, position, a small copy for the grid and the full image | Anyone, rows and files alike | The owner |
| `simple_limiter` | `ip` limits on the lists and download links anyone can ask for | | |

**A file is a column value** (`https://simple-db.pilely.app/README.md` → `### File columns`). Declare it in `tables/create` or `columns/add` with `"type": "file"` (no default). A read answers the field as `{"file_id", "content_type", "size_bytes"}` (`DbFile` in `@pilely/simple-db`), or `null` when the row holds no file. `size_bytes` is what storage received.

**Who does what with a file follows the row:**

| To | Needs | Policy key |
| --- | --- | --- |
| Upload a file into a new row | an upload start, then the create | `files/upload/start` and `records/create` |
| Upload a file into an existing row (add or replace) | an upload start, then the update | `files/upload/start` and `records/update` |
| See a file (a link) | to be allowed to download from that row | `files/download` (on `records/list`, `records/get` with `file_urls`, or the `download` route) |
| Clear a file | an update setting the field to `null` | `records/update` |
| Delete a file with its row | the delete | `records/delete` |

`files/upload/start` is decided by `group` alone, since the row does not exist yet; `rows` must still be sent (`{}`) and is not applied. The owner bypasses every policy (`### Table access: policies`).

**Uploading takes three steps, or one call with the package** (`### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`):

1. `upload/start` for the column with `{"content_type": "image/jpeg"}` answers `upload_id` (the ticket) and `upload_url` (a link valid 5 minutes).
2. `PUT` the bytes to `upload_url` with exactly that `Content-Type` and no credential. The bytes go straight to the storage host, never through a pilely.app server.
3. Write the row with `{"upload": "<upload_id>"}` as the field's value, in `records/create` or `records/{record_id}/update`. That write is the completion: the field becomes the `DbFile`.

With `@pilely/simple-db`, a browser `File` or `Blob` as the field's value in `useCreateRecord` or `useUpdateRecord` does all three in one call (`.pilely/reference-code/npm/simple-db/README.md` → `### Files`). A ticket works once, only for the caller who started it, only for its own table and column; an upload never attached is deleted 1 hour after its link expired and never counts toward storage.

**Showing and downloading.** Links are signed `GET` links to the storage host, valid 5 to 10 minutes, never stored:

- **Many files:** list or get the rows with `file_urls: true` (`fileUrls: true` on `useRecords` and `useRecord`): every non-null file field the caller may download gains a `url`. One list call signs every link on its page.
- **One file:** `### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download` answers `{url, content_type, size_bytes}`; `useFileUrl(table, id, column)` reads it and renews the link before it expires. A field holding no file is the uniform `404`.
- A page left open longer than the link lives reads again; `useFileUrl` does it by itself.

**Replacing and deleting.** An update that attaches a new upload replaces the file, and `null` clears it; either way the old file is deleted once the update commits. Deleting the row deletes every file it holds. A refused or failed write deletes nothing (`### File columns`, Lifecycle).

**Files per row and galleries.** Each `file` column holds one file, so a row holds as many files as it has `file` columns: a fixed set of named files (`thumb` and `image`, `front` and `back`, `cv` and `cover_letter`) is one column each. A changing number of files is a child table with one row per file and a column naming its parent (`photos.album_id`): that is a gallery. List the children with `eq` on the parent column, in a declared sort (`position`), and follow the cursor to the end.

**Thumbnails.** A grid of full-size images downloads every full image. Store a small copy in its own column (`thumb`), made in the browser before upload, list the grid with `fileUrls` (one link per `thumb` and per `image` on the page, each billed), and open the full image only when asked.

**Signed-out uploads.** On a `public` app, a table whose `records/create` and `files/upload/start` policies name the platform-wide anonymous group takes a row and its file from a visitor who is not signed in; the visitor never updates or deletes, so they upload only into the row they create (`### Table access: policies`). All signed-out visitors are one caller to `simple_db`, so whoever holds a signed-out `upload_id` can attach that upload: keep it in the page that started it, which the package does inside its one call. Put an `ip` and an `all` limit and a bot check on both paths. The whole pattern: `https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`.

## Access setup

**The app:** `app_type: frontend`, `access_mode: public` for the gallery (`https://pilely.app/README.md` → `### POST /~/apps/register`). Files follow the app's mode like every row: on a `protected` or `private` app no signed-out visitor reaches them. Choosing the mode: `https://pam.pilely.app/recipes/data_and_access_control/sign_in_and_access_modes`.

**Groups:** none of the app's own for the gallery. Its tables name the two platform-wide groups, which every app shares and nobody creates: the anonymous group (every signed-out visitor) and the authenticated group (every signed-in person). Get each id from `simple_group`, free: `POST https://simple-group.pilely.app/groups/anonymous` and `POST https://simple-group.pilely.app/groups/authenticated` answer it as `group_nanoid` (`https://simple-group.pilely.app/README.md` → `### The anonymous and authenticated groups`).

**Tables** (`https://simple-db.pilely.app/README.md` → `### Table access: policies`, `### Access recipes`): `albums` and `photos` both carry this policy set: anyone, signed out included, lists, gets and downloads; only the owner writes and uploads.

```json
{ "policies": {
    "records/list":   [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "records/get":    [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ],
    "files/download": [ {"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}} ] },
  "deny_group": null }
```

The same file in other apps takes the policy set of the app's own pattern. The file keys that matter:

| The app | File policies |
| --- | --- |
| Only the owner (a journal with photos) | none: `{"policies": {}, "deny_group": null}` (`https://pam.pilely.app/recipes/data_and_access_control/only_me`) |
| Published only: drafts' photos stay hidden | the three read keys with `{"status": "published"}` for both groups in place of `{}`: a hidden row's file has no link either |
| Every signed-in person posts a photo; authors replace and delete their own | read keys `[{AUTH, {}}]`; `records/create` and `files/upload/start` `[{AUTH, {}}]`; `records/update` and `records/delete` `[{AUTH, {"_submitter_user_id": "$$CALLER_ID"}}]` (`https://pam.pilely.app/recipes/data_and_access_control/open_board`) |
| Each person's own files, nobody else's (a profile picture, my documents) | read keys, `records/update`, `records/delete` `[{AUTH, OWN}]`; `records/create` and `files/upload/start` `[{AUTH, {}}]` (`https://pam.pilely.app/recipes/data_and_access_control/my_own_rows`) |
| Members of one group share files | every key the group needs, `files/upload/start` included, `[{members, {}}]` (`https://pam.pilely.app/recipes/data_and_access_control/members_only_shared_space`) |
| Signed-out visitors attach a file to a form | `records/create` and `files/upload/start` `[{ANON, {}}, {AUTH, {}}]`, no read key (`https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms`) |

`AUTH` and `ANON` are the platform-wide group ids, `OWN` is `{"_submitter_user_id": "$$CALLER_ID"}`, and each `[{AUTH, {}}]` is written `[{"group": "<authenticated group id>", "rows": {}}]`. A `deny_group` member gets the uniform `404` on `files/upload/start` too, so a ban stops uploads.

**Sorts** (`### Sorts`): `albums` and `photos` list in `position`, ascending, so the owner orders them: `"sorts": ["position"]`. Every sort adds write units to every write and a copy of every row to storage; a file's bytes are never copied by a sort.

**Limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### Limiting a simple_db table`): every list with `file_urls` and every `download` call is billed to the owner, links included, so cap what one visitor can ask for: on `simple-db.pilely.app`, one policy keyed `ip` on each read that signs links, `POST /apps/<pile_id>/tables/*/records/list`, `POST /apps/<pile_id>/tables/*/records/*/get` and `POST /apps/<pile_id>/tables/*/records/*/files/*/download`, and one keyed `all` on the download route as a ceiling for every visitor together, since `ip` alone does not stop many addresses at once. A `user` key never counts signed-out visitors, and `all` is one counter for the whole route (`### Who is counted`). The owner is never counted. How to size limits: `https://pam.pilely.app/recipes/abuse_protection/rate_limits`.

## Setup calls

The owner's agent makes every call with `pilely_fetch` (`https://pam.pilely.app/helper_tool/pilely_fetch`): root's `/~/apps/*` routes and `/~/me` with no `--as` (the login token); every `simple_db` call with an app token for this app (`--as <label>.pilely.app`); `simple_group` and `simple_limiter` with a token for that service itself (no `--as`). The `PUT` of a file's bytes is a plain `curl` with no credential. `<pile_id>` and `<label>.pilely.app` are the `pile_id` and `host` that register answers.

1. **Register the app** as `public`, with its README (see Agent surface). Keep `pile_id` and `host`.

   ```bash
   pilely_fetch POST https://pilely.app/~/apps/register '{
     "access_mode": "public",
     "app_type": "frontend",
     "title_i18n": {"en": "Gallery"},
     "description_i18n": {"en": "Photo albums"},
     "readme_md": "<the app README.md, see Agent surface>"
   }' --json
   ```

2. **Read the owner's user id** (`### POST /~/me`, `user_id`), for the bundle, and the two platform-wide group ids (keep each `group_nanoid`):

   ```bash
   pilely_fetch POST https://pilely.app/~/me --json
   pilely_fetch POST https://simple-group.pilely.app/groups/anonymous --json
   pilely_fetch POST https://simple-group.pilely.app/groups/authenticated --json
   ```

3. **Create the app's database** (`https://simple-db.pilely.app/README.md` → `### POST /apps/{app_id}/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/create --as <label>.pilely.app
   ```

4. **Create the tables**, each `file` column declared with `"type": "file"` (`### POST /apps/{app_id}/tables/create`):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "albums",
     "columns": [{"name": "title", "type": "text"}, {"name": "position", "type": "integer"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["position"]
   }' --as <label>.pilely.app

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/create '{
     "table": "photos",
     "columns": [{"name": "album_id", "type": "text"}, {"name": "caption", "type": "text"},
                 {"name": "position", "type": "integer"},
                 {"name": "thumb", "type": "file"}, {"name": "image", "type": "file"}],
     "policies": {
       "records/list":   [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "records/get":    [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}],
       "files/download": [{"group": "<anonymous group id>", "rows": {}}, {"group": "<authenticated group id>", "rows": {}}]
     },
     "deny_group": null,
     "sorts": ["position"]
   }' --as <label>.pilely.app
   ```

5. **Check the tables** (`### POST /apps/{app_id}/tables/list`): each has the three read keys only, `thumb` and `image` read `file`, and `sorts` is `position`.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/list '{"limit": 100}' --as <label>.pilely.app --json
   ```

6. **Upload the first photo from the agent**, the three steps for each file (`### POST /apps/{app_id}/tables/{table}/files/{column}/upload/start`), then one create that attaches both. Create the album first and keep its `id`:

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/albums/records/create '{"fields": {"title": "Summer", "position": 1}}' --as <label>.pilely.app --json

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/files/thumb/upload/start '{"content_type": "image/jpeg"}' --as <label>.pilely.app --json
   curl -X PUT "<thumb upload_url>" -H "Content-Type: image/jpeg" --data-binary @beach_thumb.jpg

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/files/image/upload/start '{"content_type": "image/jpeg"}' --as <label>.pilely.app --json
   curl -X PUT "<image upload_url>" -H "Content-Type: image/jpeg" --data-binary @beach.jpg

   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/records/create '{
     "fields": {"album_id": "<album id>", "caption": "The beach", "position": 1,
                "thumb": {"upload": "<thumb upload_id>"}, "image": {"upload": "<image upload_id>"}}
   }' --as <label>.pilely.app --json
   ```

   The create answers `thumb` and `image` as `{"file_id", "content_type", "size_bytes"}`. A `400` names a ticket that is unknown, used, expired or never `PUT` to; start again.

7. **Read it back with links** (`### POST /apps/{app_id}/tables/{table}/records/list`, `file_urls`), and one file's link (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/files/{column}/download`, no body):

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/records/list '{"eq": {"album_id": "<album id>"}, "sort": {"by": "position", "dir": "asc"}, "limit": 50, "file_urls": true}' --as <label>.pilely.app --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/records/<photo id>/files/image/download --as <label>.pilely.app --json
   ```

8. **Replace or clear a file** (`### POST /apps/{app_id}/tables/{table}/records/{record_id}/update`): start and `PUT` a new upload as in step 6, then attach it; or send `null`. The old file is deleted once the update commits.

   ```bash
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/records/<photo id>/update '{"fields": {"image": {"upload": "<new upload_id>"}}, "if_version": 1}' --as <label>.pilely.app --json
   pilely_fetch POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/records/<photo id>/update '{"fields": {"caption": null, "thumb": null}}' --as <label>.pilely.app --json
   ```

9. **Create the limiter policies** (`https://simple-limiter.pilely.app/README.md` → `### POST /policies/create`), one call per policy; the limits are examples:

   ```bash
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "gallery lists per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/list", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "gallery gets per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/get", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "full images per visitor", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/files/*/download", "key": "ip",
     "strategy": {"type": "fixed_window", "limit": 300, "window_secs": 3600}
   }'
   pilely_fetch POST https://simple-limiter.pilely.app/policies/create '{
     "name": "full images, all visitors", "host": "simple-db.pilely.app", "app_id": "<pile_id>",
     "method": "POST", "path": "/apps/<pile_id>/tables/*/records/*/files/*/download", "key": "all",
     "strategy": {"type": "fixed_window", "limit": 20000, "window_secs": 86400}
   }'
   ```

10. **Build the pages** with the owner's user id in the bundle, and install the packages at ranges the registry resolves:

    ```bash
    node .pilely/reference-code/npm/create-pilely-app/index.js app --services simple-db --sign-in --app-id <pile_id> --no-install --json
    npm --prefix app install @pilely/core@^0.4.4 @pilely/simple-db@^0.8.1 @tanstack/react-query@^5
    VITE_OWNER_ID=<user_id> npm --prefix app run build
    ```

11. **Upload the bundle** (`### POST /~/apps/{pile_id}/bundle/start`, a `PUT` of each file, then `### POST /~/apps/{pile_id}/bundle/commit`), listing every file of `app/dist` with its exact size:

    ```bash
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/start '{"files": [{"path": "index.html", "size": 512}, {"path": "_assets/index-3f2a.js", "size": 48211}]}' --json
    curl -X PUT "<uploads[i].url>" -H "Content-Type: <uploads[i].headers.Content-Type>" --data-binary @app/dist/_assets/index-3f2a.js
    pilely_fetch POST https://pilely.app/~/apps/<pile_id>/bundle/commit '{"version_ms": <version_ms from start>}'
    ```

12. **Try it:** signed out, open the app and check the grid shows thumbnails and a click opens the full image; as the owner, add a photo, replace its image and delete it. Check that a signed-out `upload/start` and a signed-out create answer `404`, with the anonymous credential a signed-out page holds (no `pilely_fetch`, whose tokens are the owner's, who bypasses every policy):

    ```bash
    curl -X POST https://pilely.app/~/mint/anon -H "Content-Type: application/json" -d '{"target": "<label>.pilely.app"}'
    curl -X POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/files/image/upload/start -H "Authorization: Bearer <token from mint/anon>" -H "Content-Type: application/json" -d '{"content_type": "image/jpeg"}'
    curl -X POST https://simple-db.pilely.app/apps/<pile_id>/tables/photos/records/create -H "Authorization: Bearer <token from mint/anon>" -H "Content-Type: application/json" -d '{"fields": {"caption": "x"}}'
    ```

**Later changes:** add a `file` column to an existing table with `### POST /apps/{app_id}/tables/{table}/columns/add` (`{"name": "attachment", "type": "file"}`, no default); columns cannot be dropped, renamed or retyped. Who uploads and downloads changes only with `### POST /apps/{app_id}/tables/{table}/access/set`, which replaces the policies and `deny_group` whole and applies to files already stored. A limiter policy cannot be changed: disable it and create a new one.

## Frontend code

The scaffolder's `index.html` loads `https://pilely.app/~/client.js` before the bundle. Render `<PilelyProvider>` once at the root (`.pilely/reference-code/npm/core/README.md`):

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

One album: a grid of thumbnails for everyone, the full image on a click, and upload, replace and delete for the owner (`.pilely/reference-code/npm/simple-db/README.md` → `## Hooks`, `### Files`):

```tsx
// Album.tsx
import { useState } from "react";
import { SignedOut, usePilelyAuth } from "@pilely/core";
import {
  useCreateRecord,
  useDeleteRecord,
  useRecords,
  useUpdateRecord,
  type DbFile,
  type DbRecord,
} from "@pilely/simple-db";

interface Photo extends DbRecord {
  album_id: string;
  caption: string | null;
  position: number;
  thumb: DbFile | null;
  image: DbFile | null;
}

const OWNER_ID = import.meta.env.VITE_OWNER_ID as string;

// A small JPEG copy for the grid, made in the browser before upload.
async function downscale(file: File, max: number): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("could not encode"))), "image/jpeg", 0.8),
  );
}

export function Album({ albumId }: { albumId: string }) {
  const { user, signIn } = usePilelyAuth();
  const isOwner = user?.id === OWNER_ID;
  const [open, setOpen] = useState<string | undefined>();

  const photos = useRecords<Photo>("photos", {
    eq: { album_id: albumId },
    sort: { by: "position", dir: "asc" },
    fileUrls: true, // a link on every thumb and image of the page, valid 5 to 10 minutes: never store one
  });
  const openPhoto = photos.data?.find((p) => p.id === open);
  const add = useCreateRecord<Photo>("photos");
  const update = useUpdateRecord<Photo>("photos");
  const remove = useDeleteRecord("photos");

  async function onAdd(file: File) {
    // Each File or Blob field is uploaded (upload/start, PUT) and attached in this one call.
    const thumb = await downscale(file, 400);
    add.mutate({ album_id: albumId, caption: file.name, position: (photos.data?.length ?? 0) + 1, thumb, image: file });
  }

  async function onReplace(photo: Photo, file: File) {
    const thumb = await downscale(file, 400);
    // The old files are deleted once this update commits.
    update.mutate({ id: photo.id, patch: { thumb, image: file }, ifVersion: photo._version });
  }

  return (
    <section>
      <SignedOut>
        <button onClick={() => void signIn()}>Login with Pilely</button>
      </SignedOut>
      {isOwner && (
        <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && void onAdd(e.target.files[0])} />
      )}
      {add.error && <p role="alert">The photo was not saved: {add.error.message}</p>}
      <ul>
        {photos.data?.map((p) => (
          <li key={p.id}>
            {p.thumb?.url && (
              <button
                onClick={() => {
                  // Links live 5 to 10 minutes from the list's fetch: read the page again before reusing an older one.
                  if (Date.now() - photos.dataUpdatedAt > 4 * 60_000) void photos.refetch();
                  setOpen(p.id);
                }}
              >
                <img src={p.thumb.url} alt={p.caption ?? ""} />
              </button>
            )}
            {isOwner && (
              <>
                <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && void onReplace(p, e.target.files[0])} />
                <button onClick={() => remove.mutate({ id: p.id, ifVersion: p._version })}>Delete</button>
              </>
            )}
          </li>
        ))}
      </ul>
      {photos.hasNextPage && <button onClick={() => void photos.fetchNextPage()}>More</button>}
      {openPhoto?.image && (
        <FullImage image={openPhoto.image} onClose={() => setOpen(undefined)} />
      )}
    </section>
  );
}

// The list already signed this link (and billed it): reuse it rather than calling download again.
// useFileUrl is for a file the page has not listed with fileUrls.
function FullImage({ image, onClose }: { image: DbFile; onClose: () => void }) {
  if (!image.url) return <p role="alert">This image is not available.</p>;
  return (
    <figure>
      <img src={image.url} alt="" />
      <a href={image.url} target="_blank" rel="noreferrer">Open the original ({Math.round(image.size_bytes / 1024)} KB)</a>
      <button onClick={onClose}>Close</button>
    </figure>
  );
}
```

- **A new file is not optimistic; a clear is.** The row appears at once without its files, and the `DbFile` lands with the refresh. Show a "uploading" state from `add.isPending` / `update.isPending`.
- **Errors** reach `error` as a `PilelyError`: `413 file_too_large` before anything is sent (over 2 GB); `upload_failed` when the storage host refused the `PUT` or it never reached it (offline: status `0`), with no row written; the uniform `404` for a caller the policies refuse; `402 storage_exceeded` to the owner when the storage allowance is full (`.pilely/reference-code/npm/simple-db/README.md` → `## Error codes`).
- **A signed-out upload** is the same `useCreateRecord` call on a table whose policies name the anonymous group, with `{ optimistic: false, challenge }` as `https://pam.pilely.app/recipes/data_and_access_control/signed_out_forms` shows: the challenge goes on each file's `upload/start` and on the create.
- **A file a person picks** is a `File` from an `<input type="file">`; `accept` narrows the picker but checks nothing. Check `file.type` and `file.size` before sending.

Run these pages with no account and no network in mock mode, where uploads go to memory and links are `blob:` links: `https://pam.pilely.app/recipes/data_and_access_control/local_dev_and_testing`.

## Security pitfalls

- **A file is exactly as private as its row.** Never give a table holding private files a `files/download` policy naming the anonymous or authenticated group; check `tables/list` after every `access/set`.
- **Hiding a row hides its file.** A read policy filter (`{"status": "published"}`) withholds both; there is no separate file permission to forget.
- **Never store a link** in a row, the bundle or `README.md`: it stops working within 10 minutes, and while it works anyone holding it can download the file. Ask again with `fileUrls` or `useFileUrl`.
- **Never store a `file_id`** to point at a file from another row: a field accepts only a new upload or `null`. A file is shared by putting it in a row both readers may read.
- **Keep a signed-out `upload_id` in the page that started it**: all signed-out visitors are one caller, so whoever holds it can attach that upload.
- **The `content_type` is what the uploader declared,** nothing checks the bytes. Show an uploaded file as an `<img>`, `<video>` or a link only; never insert its contents into the page as HTML, and treat every file from someone else as untrusted.
- **Downscale images in the browser** before upload: every byte counts toward the owner's storage and every view downloads it.
- **Replacing or clearing a file deletes the old one for good**, and deleting a row deletes all its files. Export what must be kept first.
- **A `file` column is never an `eq` filter, an `if` condition or an `inc` target** (`400`); in `where` it takes only `is_null`. Keep what a page filters on in ordinary columns.
- **Listing a gallery with `eq` on `album_id`** reads the table's rows in order and keeps the album's, billed for every row read. For many large albums, a `text` sort column holding the album and the position (`album_key`: `<album id>:0001`), read with `where: { album_key: { begins_with: "<album id>:" } }`, reads only that album's rows, in order (`### Filter`).
- **If the owner's storage is full,** uploads answer the owner `402 storage_exceeded` and everyone else the uniform `404`. Check and buy storage with `https://pilely.pilely.app/README.md` → `### POST /subscription/quota` and `### POST /subscription/buy_storage`.

## What it costs the owner

Every upload, link and stored byte is charged to the owner, whoever caused it (`https://pam.pilely.app/pricing`, The balance). Quote the numbers from the pricing pages, never from memory:

- **Each upload:** one `upload/start`, charged up front at the `@simple_db` files row, whatever the file's size and whether or not it is ever attached; the record write that attaches it is an ordinary write (`https://pam.pilely.app/pricing/service_cost`, Per service).
- **Each view:** each link `fileUrls` signs on a list or get page, and each `download` call, at the `@simple_db` files row, whatever the file's size (`https://pam.pilely.app/pricing/traffic`, Prices: "Each uploaded file downloaded"). A grid of 50 thumbnails signs 50 links per page load, more with `image` beside them; the bytes themselves come from the storage host and are not billed as traffic.
- **Every list, get and write:** the `@simple_db` row plus the read and write units it uses (`https://pam.pilely.app/pricing/service_cost`, Per service and Database units).
- **Storage:** every attached file by its size from attach to removal, weighed as uploaded files, and every row by its billed size, against the free allowance (`https://pam.pilely.app/pricing/service_cost`, Storage; `https://pam.pilely.app/pricing`, Storage and Over the allowance). Files are what fill the allowance; an upload never attached never counts.
- **Each visit:** the page shell and each bundle file (`https://pam.pilely.app/pricing/traffic`, Prices).
- **Free:** the limiter policies, the group-id reads, and every call a limit refuses (`https://pam.pilely.app/pricing/traffic`, What counts and what does not).

`https://pam.pilely.app/pricing/traffic` → Example: a public blog, and `https://pam.pilely.app/pricing/service_cost` → Example: a public blog, work through photos on a public page. To estimate, use `https://pam.pilely.app/pricing/scripts/cost_estimate.ts` (`https://pam.pilely.app/pricing`, Estimating an app's cost).

## Agent surface

The app's manual for agents is its `README.md`, sent as `readme_md` with the app's registration and replaced with `update_readme` whenever it changes. Root serves it at `https://<label>.pilely.app/README.md` to everyone the app's access mode admits. It covers:

- What the app is, and who uploads, sees, replaces and deletes files in each table.
- The app's id and address.
- Every table: name, columns with types and meaning, which columns are `file` columns and what each holds (`thumb`: a small JPEG for the grid; `image`: the original), its sorts, and the filters the pages use.
- How to read files: `records/list` or `records/<id>/get` with `file_urls: true`, or the `download` route, and that a link lives 5 to 10 minutes and is never stored.
- How to add a file: `upload/start` for the column with its `content_type`, the `PUT` with that `Content-Type` and no credential within 5 minutes, then `{"upload": "<upload_id>"}` in `records/create` or `records/<id>/update`; and that clearing, replacing or deleting the row deletes the file.
- The limits it will meet: 2 GB per file, `429 rate_limited` with `Retry-After`.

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