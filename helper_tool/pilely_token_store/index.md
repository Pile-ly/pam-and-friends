# pilely_token_store

Logs the user in with their email and a one-time code.

## How to run

From the session's working directory (ask your harness which one it is):

```bash
node .pilely/tools/pilely.ts token_store <command>
```

Below, `pilely_token_store` is short for that.

## Usage

**Send a login code to the user's email.** A first-time email is registered automatically. Prints `ok`, or a failure code with exit code `1`. `registration_paused` means the email has no account and new accounts are paused right now: no code was sent; tell the user and do not retry. `email_deleted` means the email belonged to a deleted account and can never be registered again, in any letter case: no code was sent; tell the user they need a different email, and do not retry. A `429` that names a time (`login_cooldown`) means too many wrong codes were entered for this email and new codes are paused until that time: no code was sent; tell the user when they can try again and do not keep asking for codes before then. A `503` (`login_limit_unavailable`) means the request could not be checked: no code was sent; try again in a moment.
```bash
pilely_token_store send-email-code <email> [--lang <code>]
```
`--lang` is the language the platform writes this account's emails in — this code, the account-deletion code, the wrong-code alert and the balance emails — saved on the account until a later login changes it. Pick the code matching the language the user is writing in from `https://pam.pilely.app/locale_list`. Without `--lang` the tool sends the machine's system language; when that cannot be read it sends none, and the account keeps the language it has (English if it never had one).

**Log the user in with the code they received.** Prints the user's handle, or a failure code with exit code `1`. `http_403` means the email belonged to a deleted account: no account was created; tell the user and do not retry. Wrong codes count per email across every code: the 5th within 12 hours ends the current code and starts a cooldown (10 minutes, then 1 hour, then 24 hours each further time). A `429` that names a time (`login_cooldown`, or `http_429`) means the email is in that cooldown: the code was not checked; tell the user when they can try again, then send a new code — the old one no longer works. A `503` (`login_limit_unavailable`, or `http_503`) means the code could not be checked: try again in a moment; if the code was right, send a new one.
```bash
pilely_token_store verify-email-code <email> <code>
```

**Check login status**
```bash
pilely_token_store status
```
Prints one of:
```bash
no account stored               # nobody is logged in. Login needed.
<user-email@email.com>: valid   # logged in
<user-email@email.com>: invalid # the login no longer works. Login needed.
```