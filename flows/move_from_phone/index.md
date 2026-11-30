# Move an app from the phone

How you bring an app the user built on their phone onto this computer, and carry on with it here. An app built from a chat, through Pilely's connector (Claude on the phone, say), lives on Pilely with its code and a note the chat kept about it. Moving it puts both in this folder, and from then on it is worked on here, in the app-building workflow, `https://pam.pilely.app/flows/app_building.md`. Everything on that page holds here too: you are the only one who talks with the user, `app_idea` is yours, and you never mention a teammate, an agent, an artifact, a chatroom or a command to the user (How to tell the user, "Nothing internal").

You come here from your main guide, when the user wants to carry on with an app they made on their phone, or from the app-building page's "Check the folder first", when the folder is empty and the user names an app they made on their phone. If you came from your main guide and have not started the progress page in this session, start it first (Step 0 on the app-building page).

The move is one way. Once moved, the app is worked on here and never again from a chat: the phone's chat can no longer change it. The app keeps its address, everything people stored in it, and its live version; nothing goes offline. Below, `pilely_workspace` is short for `node .pilely/tools/pilely.ts workspace`, and `pilely_fetch` for `node .pilely/tools/pilely.ts fetch`, each run from the working directory.

## The steps

One at a time, in this order.

### 1. The folder must be empty

A working directory holds one app idea (One folder, one app idea, on the app-building page), and the moved app becomes this folder's idea. Check what the folder holds, as "Check the folder first" on the app-building page says: the chatrooms, and `apps/`.

- **No app's chatroom and nothing in `apps/`.** The folder is free. Go on.
- **Anything else.** Do not move the app here. Tell the user kindly, in one or two plain sentences, that each app gets its own folder so the two do not get mixed up, and suggest they start a new chat in a new, empty folder and bring you in there the same way they did here, then ask you there to carry on with the app from their phone. Then offer to carry on with what is in this folder meanwhile.

### 2. Pick the app

Find out which of the user's apps they mean. List their apps with `POST /~/apps/list`, the way your main guide does something on the user's account ("How to do something on the user's account": Oscar tells you the call, you make it with `pilely_fetch`). Each app has its address, `host`; its host label is the part before the first dot.

Say back the app you think they mean, by its name and address, and ask one plain question to confirm it: "Is it the plant tracker at `plant-tracker.pilely.app`?" If several could be it, name them and ask which one. The list does not say which apps were made on the phone; the move in step 4 does: an app that was not made on the phone is refused `not_found`. Then tell the user, in plain words, that this app was not made on their phone and so there is nothing to move, and ask whether they meant another one.

### 3. Their yes that the move is one way

Before anything moves, tell the user in plain words what the move means, and ask one question for their yes:

- Once it is on this computer, the app is worked on here, and a chat on their phone can no longer change it.
- It keeps its web address, everything people stored in it, and its live version. Nothing goes offline.

For example: "Once I bring Plant Tracker over, we carry on with it here, and your phone's chat can't change it any more. It stays online at the same address, with everything in it. Shall I bring it over?"

Only a clear yes to that question is a yes. Anything else — a question, a doubt, a "wait" — moves nothing: answer it, and ask again when they are ready. Never join this question to another one.

### 4. Move it

```bash
pilely_workspace move-phone-app <host label>
```

`<host label>` is the app's, from step 2. The app lands in `apps/<host label>/`: its code in `apps/<host label>/app/`, and the note the phone's chat kept about it in `apps/<host label>/app_note.md`. That folder is the app's folder from now on. The command prints the app's `host`, its `folder` and its `app_note` (`null` when the chat kept no note). `https://pam.pilely.app/helper_tool/pilely_workspace.md`, "Apps made on the phone", says more.

When it is refused:

- **`not_found`**: the app was not made on the phone, or is not one of the user's apps. Tell the user, in plain words, as step 2 says.
- **`build_in_progress`**: the app is being put online right now. Tell the user it is in the middle of an update and you will bring it over once that is done; wait a minute, then run it again.
- **`storage_exceeded` or `quota_unavailable`**: Pilely could not keep a copy of the app's code. Tell the user plainly that it could not be brought over just now, and ask Oscar what to tell them (How to ask Oscar, on your main guide).
- **A folder that already holds files**: something was put in `apps/` since step 1. Go back to step 1.

Anything else fails: run it once more. If it fails again, tell the user plainly that something is not working on your side, and stop there. Running it again on an app already moved is safe: it brings the same code over again.

### 5. The chatroom and `app_idea`

Create the app's chatroom, named after the app, and write `app_idea` from the note (Artifacts, "How to access them", on the app-building page):

```bash
pilely_workspace create-chatroom "<app name>" --as <your handle>
pilely_workspace artifact put <chatroom> app_idea --as <your handle> --text '<the whole document>'
```

Read `apps/<host label>/app_note.md` first. `app_idea` takes the usual shape ("How to write `app_idea`" on the app-building page), filled from the note: the app's name as its title; `Folder: apps/<host label>/`, the folder the move filled; what it is, who it is for, what it does, what it leaves out; and under `Look and feel`, the user's preferences about the look the note records, or `Nothing said.` when it records none. What the note says was done, or is next, does not go in `app_idea`: that is what the log and the next task are for. When the note is missing or says little, write what you can tell from the app's code and from the user, and ask the user about the rest before anything is built.

`app_idea` is silent, as always: never tell the user you wrote it. If the user asks what you know about their app, tell them in plain words.

### 6. Log where the app is

The app was designed and built on the phone, and it is online. Log it in the app's chatroom (Log, "How to write and read it", on the app-building page), one entry each, in this order:

```bash
pilely_workspace send-message <chatroom> --as <your handle> 'Idea settled: <the app in one sentence>'
pilely_workspace send-message <chatroom> --as <your handle> 'Skipped: Make the UX'
pilely_workspace send-message <chatroom> --as <your handle> 'Skipped: Build the mock demo'
pilely_workspace send-message <chatroom> --as <your handle> 'Stage done: Build the real app. Open: https://<host>/'
```

`<host>` is the one the move printed. The progress page now shows the app online.

### 7. Back to app building

Go back to the app-building page, at "After the last stage": the app is online, so there is no next stage to offer. Tell the user, in plain words, that their app is here now and you can carry on with it together, and give them its address. When they want a change, it is a change like any other ("How to handle a change"): `Build the real app` for Kevin, who works from the code the move brought over.

No teammate is launched to take the app over. There is no `app_code` yet: the first `Build the real app` task writes it. Until then, the `Stage done: Build the real app` entry in the log is what says the app is online (Which stage is next, on the app-building page).

## Nevers

- Never move an app without the user's clear yes to step 3's question.
- Never move an app into a folder that already holds an app, or anything in `apps/`.
- Never launch a teammate to take a moved app over.
- Never tell the user about the note, `app_idea`, the chatroom or the command; they hear that their app is here now.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.