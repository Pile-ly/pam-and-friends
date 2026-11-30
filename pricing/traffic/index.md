# Traffic pricing

What an app's traffic costs, and how to estimate it. Part of `https://pam.pilely.app/pricing.md`. All of it is charged to the app's owner, out of their prepaid balance.

## Only what goes through our servers is billed

Traffic is billed only when one of Pilely's servers answers a request. What a browser fetches straight from the CDN is not billed by its size. That is why most of an app's bytes cost almost nothing:

- **A website app (a single-page app).** Our servers answer only the small page shell, the first HTML file. Every other file of the app (scripts, styles, images, fonts) comes from the CDN. For each such file our servers send the browser on to it, and that hand-off is what is billed: a small fixed amount per file, **whatever the file's size**. A **public** app's files come from Pilely's public CDN (`pilely-public-cdn.com`), which answers most requests from its cache, so they cost a fifth of a protected or private app's files, which come through a short signed link. A file is one of the app's files only if the published bundle lists it at exactly that path; every other path is answered with the page shell.
- **Uploaded files (a `file` column of a `@simple_db` or `@simple_db_v3` table).** The same: the file itself comes straight from storage through a short signed link, and only the download link the database service hands out is billed, a small fixed amount per link, whatever the file's size.
- **An app's own server (a backend app).** Every answer it sends back goes through our servers, so each answer is billed: the fixed fee plus its bytes.

## Prices

| What | Price |
| --- | --- |
| Each response our servers send (a page shell, an answer from the app's server) | $0.00000133 (**$1.33 per million**) |
| The bytes of those responses | **$0.30 per GB** |
| Each file of a public website app, served from the public CDN | $0.00000024 (**$0.24 per million files**), not by size |
| Each file of a protected or private website app, served through a signed link | $0.0000012 (**$1.20 per million files**), not by size |
| Each uploaded file downloaded (a `@simple_db` or `@simple_db_v3` download link) | $0.0000048 (**$4.80 per million downloads**), not by size, charged by the database service that hands out the link |

"GB" is 1,024 × 1,024 × 1,024 bytes. A page shell of a few KB costs about $0.000002 to serve, fee and bytes together.

Calls from the page to Pilely's services (database, files, email) are charged by those services: `https://pam.pilely.app/pricing/service_cost.md`.

## What counts and what does not

- **Counted:** every request a visitor's browser, a signed-in user, the app's own server or the owner makes. The owner's own visits are counted too.
- **Counted per request, not per visitor:** a file is charged each time the page asks our servers for it, also when the visitor's browser already has it saved.
- **Not counted:** requests we refuse (an app or page that does not exist, a caller who is not allowed, a call that needs a bot check and has no valid answer, a caller over a rate limit); the sign-in page a visitor sees on an app that is not public; and the bytes a visitor sends in (an upload's size, a form's text).
- **At a $0 balance** a public website and an app's server answer `503` until the owner tops up, and nothing more is charged.

## How to estimate an app's traffic

You need, per visit:

- **pages** the visitor opens (on a single-page app, only the first is a shell; moving between pages inside the app loads no new shell);
- **files** the first page loads (a built app usually has a handful: a script, a stylesheet, an icon, maybe a font or two);
- **downloads** of uploaded files it shows (each photo shown is one download);
- **answers from the app's own server**, and their typical size, if it has one.

Then:

```
traffic per visit = shells × ($0.00000133 + shell size × $0.30/GB)
                  + files × $0.00000024   (public app; $0.0000012 protected or private)
                  + downloads × $0.0000048
                  + server answers × ($0.00000133 + answer size × $0.30/GB)
```

Add the service calls of the same visit (`https://pam.pilely.app/pricing/service_cost.md`), and multiply by visits.

### Example: a public blog

One visit opens the blog: one shell (3 KB), 4 app files, and the three newest posts with one photo each. Its database call is priced on the service-cost page.

| Part | Count | Cost |
| --- | --- | --- |
| Page shell | 1 | $0.0000022 |
| App files | 4 | $0.00000096 |
| Photo download links | 3 | $0.0000144 |
| **Traffic for one visit** | | **about $0.000018** |

About **$0.018 per 1,000 visits**, or about 57,000 visits per $1, before the database call. A visitor who opens three more posts adds three photos ($0.0000144) and three database reads, but no new shell or app files.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.