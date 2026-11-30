# pilely_secret_store

Keeps an app's own secrets, such as its Stripe keys and webhook signing secrets, in the OS keychain on the user's computer. A secret is named `<app-host>/<NAME>`: the app it belongs to (the host from its register answer, for example `shop-api.pilely.app`) and a name in capital letters, digits and `_`, such as `STRIPE_SECRET_KEY`.

No command shows a value, and no command takes one as an argument. A secret comes in from the user, through a window this tool opens, or from an answer, through `pilely_fetch --save-secret`. It goes out only inside a `pilely_fetch` call, by its name (`[pilely_fetch](https://pam.pilely.app/helper_tool/pilely_fetch)`, "Secrets"). So a secret never passes through your context, the chat, an artifact or the tool log. Never ask anyone to tell you one.

## How to run

From the session's working directory (ask your harness which one it is):

```bash
node .pilely/tools/pilely.ts secret_store <command>
```

Below, `pilely_secret_store` is short for that. The user must be logged in (`[pilely_token_store](https://pam.pilely.app/helper_tool/pilely_token_store)`): secrets are kept per Pilely account.

## Usage

**Ask the user for a secret.** Opens a small window on the user's screen with a hidden field, titled with the app's host, showing `<prompt>`. The user pastes the secret and presses Save.

```bash
pilely_secret_store ask <app-host> <NAME> "<prompt>" [--expect <prefix>]
```

- `<prompt>` is what the user reads in the window: what to paste, and where they find it, in plain words. For example: `Paste the live secret key from your Stripe account. It starts with sk_live_.`
- `--expect <prefix>`: refuse anything that does not start with it, such as `sk_live_` or `whsec_`, so a wrong paste is not saved.
- Before you run it, tell the user, in plain words, that a window will open where they paste the key, and that you never see it.
- It waits up to 10 minutes for the user. Give the command that long to finish (`https://pam.pilely.app/harness_notes.md`, for how your harness runs a long command).

Prints one line:

```bash
saved <NAME>                                    # exit code 0
cancelled                                       # exit code 3: the user pressed Cancel, or let it time out; nothing saved
not_saved: it does not start with <prefix>      # exit code 1: the wrong kind of key; nothing saved
```

Saving a name that is already saved replaces the old value.

**List what is saved for an app.** Names only, one per line, or `none`.

```bash
pilely_secret_store list <app-host>
```

**Delete one.** Deleting a name that is not saved is not an error.

```bash
pilely_secret_store delete <app-host> <NAME>
```

## Where it does not work

The keychain is on the user's own Mac. The tool fails with a reason when there is no keychain or no window can open: on another operating system, in a cloud sandbox, or with nobody signed in at the computer. On Codex, run it with escalation, like every helper tool call (`https://pam.pilely.app/harness_notes.md`). When it cannot run, do not look for another way to take the secret: tell the user plainly that the key has to wait until you run on their own computer.