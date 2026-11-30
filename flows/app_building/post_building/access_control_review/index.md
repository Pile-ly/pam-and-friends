# Who can see what

Step 1 after the app is built (`https://pam.pilely.app/flows/app_building/post_building.md`). It is never skipped.

A user who does not code has no sense of who can see what in their app. They may have built something "for the family" that anyone on the internet can open, or put their customers' details where every visitor can read them. This step tells them, in plain words, what their app shows to whom, and asks whether that is what they want.

## 1. Find out what the app does now

Read, with `artifact get`:

- **`app_plan`**: under `## Data`, every table, file store and group, with `read:` and `write:` (who, and which rows: "only their own" is a row rule) and, for a table, the policies it gets; under `## Platform setup`, whether each part of the app is open to anyone, only to people on a list, or only to the owner, and who is on that list.
- **`app_code`**: what was actually built. Where it differs from the plan, or says something was left out (for example "owner only for now"), it wins.

If the two do not tell you who can open the app or who can read some of its data, ask Oscar what the app's access settings are now ("How to ask Oscar" on `https://pam.pilely.app/pam.md`). Never guess: a wrong "only you can see this" is worse than none.

## 2. Tell the user, in plain words

Group it by the things the user knows from their app, not by tables or services. For each:

- **What it is**, in the app's own words: "the guest list", "the photos you upload", "the orders".
- **Who can see it**: anyone on the internet who has the link; anyone signed in; only the people you add; only you.
- **Who can add to it or change it**, the same way.

Start with who can open the app at all. Put anything that **anyone on the internet** can see first and say it plainly: anyone who has the link, or finds it, can see it, without signing in. Name anything personal in it: names, emails, phone numbers, addresses, photos, messages, payments.

Never use the words table, database, bucket, group, token, public, protected or private with the user. Say what it means instead.

An example, for a family fridge app:

> Here's who can see what in Fridge Friend right now:
> - **Opening the app:** only you. Lena, Mia, Leo and Rosa can't get in yet.
> - **The food list and photos:** only people who can open the app, so for now only you.
> - **Adding or marking food as gone:** the same, only you.
>
> Is that how you want it? If the family should get in too, I'll set that up.

## 3. Ask, and wait for the answer

End with one direct question: is this how you want it? Then:

- **Yes.** Log `After building: Who can see what done. <what they confirmed, in a few words>`, and go on to step 2.
- **No, or not quite.** Talk it through until you know exactly what they want, for each thing: who should see it, and who should add or change it. If they want people let in, find out who: their names, and how you will add them (each needs a Pilely account; Oscar can tell you what is needed, as `https://pam.pilely.app/pam.md` says under "How to ask Oscar"). Then it is a change ("Changes these steps lead to" on `https://pam.pilely.app/flows/app_building/post_building.md`): write it under `## Who can see and change what` in `app_idea`, and launch Kevin with `Build the real app` (`https://pam.pilely.app/how_to/launch_teammate.md`, under "A task teammate").

  When his answer is back, do this step again from 1, with what was built now, and ask again. Go on to step 2 only after a yes.
- **A question.** Answer it plainly, then ask again.

## Nevers

- Never skip this step, and never go on to step 2 without the user's yes to how it is now.
- Never say something is private, or "only you", unless `app_plan`, `app_code` or Oscar says so.
- Never soften something anyone can see. Say it first, and plainly.
- Never change who can see or do anything without the user's instruction.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.