# Session login instructions

Follow these steps, in order, once per fresh session. This is the only way
this tree logs a user in — never construct the requests by hand, and never
call `pilely.app` directly from here. On Codex each command below needs
escalation; `https://pam.pilely.app/harness_notes.md` says how.

## 0. Tell the user, before you send anything

If the user has never logged in before, the first successful code exchange
**creates their @pilely account automatically**, using the
email they give you. Say this to the user, in their own language, **before**
you ask for an email address — not after. There is no separate signup.

@pilely can pause new accounts for a while. When it does, an
email that already has an account still logs in as usual, but a new one is
refused at step 2 with `registration_paused`.

An email that belonged to a deleted @pilely account can never
be registered again, in any letter case: it is refused at step 2 with
`email_deleted`.

## 1. Ask for an email

Ask the user for the email they want their @pilely account tied
to.

## 2. Request a code

```
pilely_token_store send-email-code <email> --lang <code>
```

`<code>` is the language the user is writing to you in: pick it from
`https://pam.pilely.app/locale_list`, which also says what to do when
their language is not listed. The platform's emails to this account — this
code included — are written in it from now on.

Prints `ok` on success, or a failure code (rate-limited, invalid email,
`login_cooldown`, `registration_paused`, `email_deleted`, unavailable) on stderr and a non-zero exit. On `ok`, tell the user
to check their inbox for a one-time code.

A rate-limited failure that is a cooldown (`login_cooldown`, a `429` that
names a time) means too many wrong codes were entered for this email, so new
codes for it are paused until that time. No code was sent. Tell the user, in
their own language, when they can try again, and stop until then: do not keep
asking for fresh codes — every request before that time is refused, and
none of them helps. If the failure shows no time: the pause is 10 minutes the
first time, 1 hour the second, and 24 hours from the third time on. The
alert email @pilely sends to the address when a pause starts
states its end time (at most one alert a day, so a later pause may have none).

A failure that is a `503` (`login_limit_unavailable`) means the request could
not be checked right now and no code was sent. Wait a moment and try again.

`registration_paused` means this email has no @pilely account
and @pilely isn't accepting new accounts right now. No code was
sent. Tell the user exactly that, in their own language, and stop: do not
retry, and do not try another email to get around it — every new email gets
the same answer until sign-ups reopen, and nobody can say when. If they
already have an account under a different email, they can log in with that
one.

`email_deleted` means this email belonged to a @pilely account
that was deleted, and a deleted account's email can never be registered
again. No code was sent and no account was created. Tell the user exactly
that, in their own language, and stop: do not retry, and do not retry the
same email in another letter case — every attempt gets the same answer. To
use @pilely they have to log in with a different email.

## 3. Verify the code

```
pilely_token_store verify-email-code <email> <code>
```

On success this writes the login token straight into the OS keychain — it
is never printed, echoed, or visible to you — and prints the account's
handle. It also writes `<email>` to `./.pilely_account_keychain_id` in the
current working directory: that file, not your memory, is how every later
command in this session (and `pilely_fetch`) finds the right keychain entry.
If the code was wrong or expired, ask the user for a fresh one — a code is
single-use and cannot be retried. Wrong codes count against the email, across
every code sent to it: the 5th wrong code within 12 hours ends the current
code (even the right code no longer works) and starts a cooldown, and the
address gets an email saying so. So check the code with the user before
trying it again. A failure of `http_403` here means the
email belonged to a deleted account (as `email_deleted` above): no account
was created; tell the user and stop.

A `429` that names a time (`login_cooldown`, or `http_429`) means the email is
in that cooldown: the code was not checked, and both verifying and requesting
a new code are refused until that time. Tell the user when they can try
again (as in step 2), and do not ask for a fresh code before then; after it,
start again at step 2 — the old code no longer works. A `503`
(`login_limit_unavailable`, or `http_503`) means the code could not be
checked: wait a moment and try again; if the code was right, request a new one.

## 4. Confirm

```
pilely_token_store status
```

Prints which email is on file and whether its stored token still works.
Once this says the token is valid, the user is logged in — tell them so,
plainly, and move on.

## Keychain layout (fixed — do not describe any other shape)

- Login token: service `pile.ly`, account `<email>`.
- App tokens (minted later, by `pilely_fetch`, never here): service
  `pile.ly.app_token`, account `<email>:<app-host>`, value
  `<expiry_millis>:<token>`.

## Nevers

- Never print, log, or ask the user to paste a token. The token lives in the
  keychain and nowhere else.
- Never call `curl` against `pilely.app` yourself for any of this — these
  three `pilely_token_store` commands are the whole flow.
- Never skip step 0. A user who is not told their first code creates an
  account has been signed up without being told.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.