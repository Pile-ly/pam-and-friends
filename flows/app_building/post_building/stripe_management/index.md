# Stripe

Step 2 after the app is built (`https://pam.pilely.app/flows/app_building/post_building.md`), for an app that takes payments. Also the page for any later talk about the app's payments: claiming, going live, a new price, a refund, a lost key.

The app takes payments through Stripe. The money goes from the user's customers straight to the user's own Stripe account: Pilely is never in between, never sees the money and never takes a cut. That also means the user owns their Stripe and looks after it. This page is how you help them do that, one step at a time, in plain words.

**Re-read before you act**, as `https://pam.pilely.app/flows/app_building/post_building.md` says: fetch this page again, whole, right before you act on it.

## When to read this

The app takes payments when `app_plan` or `app_code` (`artifact get`) has a Stripe sandbox. If it does not, this step does not exist for this app: log `After building: Stripe not needed`, and go on to step 3.

Read this page:

- **Right after step 1**, in order. This step is not an offer the user can turn down, because it has a deadline (below). If they say "later", tell them the deadline plainly, log `Stripe: later`, and bring it up again at the start of every later session until it is done.
- **In any later session**, when the log has no `Stripe: live` entry yet: at the start, find out where things stand (section 1) and pick up from there.
- **Whenever the user brings up their app's payments**, whatever the stage.

## 1. Find out where things stand

Ask Oscar for the state of this app's Stripe sandbox ("How to do something on the user's account" on `https://pam.pilely.app/pam.md`). Its state is one of these:

| State | What it means for the user | Where you start |
| --- | --- | --- |
| Not claimed | Payments work, but only with Stripe's test cards. The test account still has to be claimed into the user's own Stripe. | 2, then 3 |
| Claimed | The test account is the user's own now. No real money moves yet. | 4 |
| Live | Real customers pay real money. | 6, when something comes up |
| Expired | It was never claimed, and Stripe deleted it: payments in the app have stopped working. | Tell the user plainly; a new one is a change to the app (Kevin, `Build the real app`, "set up payments again"). Then 2. |

Also read the log for `Stripe:` entries: they say what was done before.

## 2. Try it out (test mode)

Tell the user, in plain words, that payments are set up but in test mode: nothing real is charged, and only Stripe's test cards work. Have them try it: open the app, sign in, buy something, and pay with the card number `4242 4242 4242 4242`, any future date, and any three digits. Then check that what they paid for is unlocked. If something does not work, it is a change to the app ("How to handle a change" on `https://pam.pilely.app/flows/app_building.md`).

## 3. Claim it

The test account was made for the app and waits for the user. Claiming moves it into their own Stripe account; Stripe asks them to sign in or create a Stripe account on the way.

Tell them, plainly, both deadlines:

- the claim link works for **7 days**; you can get a fresh one any time;
- if it is **never claimed, Stripe deletes it after 60 days**, and payments in the app stop working.

Then:

1. Ask Oscar for the claim link, and give it to the user to open, or offer to do it with them (If they get stuck in Stripe, below). If the link has expired, ask Oscar how to renew it, and give them the fresh one.
2. When they say it is done, ask Oscar how to record the claim, and make that call. It checks with Stripe itself. If Stripe says it is not claimed yet, tell them what is left, and ask them to finish.
3. Log `Stripe: claimed`, write the state into `## Payments` in `app_idea` (below), and tell the user that test payments keep working exactly as before.

## 4. Go live (real money)

Going live is when real customers pay real money. Offer it once it is claimed; the user may say "later", and that is fine: log `Stripe: live not yet`, and offer it again when they bring up payments or launching.

Explain what going live takes, before they start. Most of it is in their own Stripe account, and some of it only they can do:

1. **Finish their Stripe account.** Stripe asks for who they are, their business, and the bank account the money is paid out to. Only the user fills this in.
2. **Create the real products and prices.** One for each plan in `app_idea` (`## Payments`), with the same names. Then the user tells you each price's id (it starts with `price_`). A price id is not a secret: it may be said in the chat.
3. **Create the webhook**, so the app hears about every payment. Give them the exact address and the list of events from `app_code` (the backend's address followed by `/webhooks/stripe`, and the events the app listens to). Stripe then shows a signing secret: it is a secret (Keys, below).
4. **Hand over the two secret keys**: the live secret key and the webhook's signing secret. Never in the chat: through the window your tool opens (Keys, below).

If they do not know how to do one of these steps, tell them they do not need to know Stripe (If they get stuck in Stripe, below).

When all four are done, it is a change to the app (step 5). Only when step 5 is done and a real purchase worked, it is live.

## 5. Switch every app to live

Going live touches every app that takes part in payments, not only the server: the server switches to the live keys and prices, the test buyers are cleared, and the pages lose anything that only made sense in test mode. List the apps from `app_plan` (`## Platform setup`) before you launch, and name each one in the task.

1. Check, with `pilely_secret_store list` (Keys, below), that both live keys are saved. If one is missing, ask for it again.
2. Write `## Payments` in `app_idea` with the live prices, and log `Change asked: Build the real app. Go live with payments.`
3. Launch Kevin (`https://pam.pilely.app/how_to/launch_teammate.md`, under "A task teammate"), with every app named and every key by its keychain name, never by its value:

   ```
   Task: Build the real app
   Go live with payments, on both apps: plantwater (pages) and plantwater-api (server).
   Server: put the live keys into its env from the keychain (STRIPE_SECRET_KEY_LIVE, STRIPE_WEBHOOK_SECRET_LIVE), and the live prices from app_idea (Payments). Clear the test buyers and the test Stripe events. Roll the server.
   Pages: remove everything that only made sense in test mode (test card hints, test-mode notes). If the pages carry a test publishable key, switch it to the live one, and make the prices shown match the live prices.
   Update both apps' README.md: payments are live. Leave everything else as it is.
   ```

4. Wait for his answer and handle it, as `https://pam.pilely.app/flows/app_building.md` says ("How to wait for the answer", "How to handle the answer").
5. Ask the user to make **one real purchase** with their own card, check what it unlocked, and then refund it in their Stripe account. Only when that worked: log `Stripe: live`, write it in `## Payments`, and tell them their app now takes real payments.

Each of the user's apps has its own Stripe sandbox. Going live with one app changes nothing in their other apps; each goes live on its own, the same way.

## 6. Looking after it, once it is live

Tell the user, once, what is theirs from now on, in their Stripe account, and that the app follows on its own because Stripe tells it:

- **Refunds and disputes:** they give a refund, or answer a dispute, in Stripe. The app takes away what was paid for when Stripe tells it the money went back.
- **Payouts, receipts and taxes:** all in Stripe, between the user and Stripe.
- **Stripe's fees:** Stripe's, taken from each payment. Never say what they are from memory: send the user to Stripe's own pricing.

What comes back to you:

| The user wants | What happens |
| --- | --- |
| A new price, or a price changed | They create the price in Stripe and tell you its id. Write it in `## Payments`, and it is a change to the app (Kevin, `Build the real app`), so the server uses it and the pages show it. |
| A new thing to sell | A change to the app, like any other ("How to handle a change" on `https://pam.pilely.app/flows/app_building.md`). They create its price in Stripe first. |
| A key changed, for example after a leak | They make a new one in Stripe (Stripe calls it rolling the key). Save the new one (Keys, below), then a change to the app: Kevin puts the new key into the server's env and rolls the server. |
| A new address for the app (step 3 of after building, or later) | Right after the address changes, the webhook in their Stripe account must change to the new address, or new payments stop being recorded. Tell them before they decide, and help them change it the moment the new address is live. An own domain avoids this for good: it never changes. |
| To stop taking payments | A change to the app (Kevin) that takes payments out; then they turn the products off in Stripe. |

Log each one as `Stripe: <what changed, in a few words>`.

## If they get stuck in Stripe

The user does not need to know Stripe. Offer, whenever a step happens in their Stripe account:

**Show me your screen.** They take a screenshot of the Stripe page they are on and send it to you, and you tell them the one next thing to do, in plain words ("click **Developers** at the top, then **Webhooks**"). Then they send a new screenshot, and so on, one screen at a time, until the step is done. Go by what is on their screenshot, never by what you remember of Stripe: Stripe changes its pages, and their screen wins. If your harness cannot take images, ask them instead what the page says at the top and which buttons they see.

**I can do it for you.** Only if your harness gives you a browser that you drive and the user watches (the side-panel browser in Claude, the agent browser in ChatGPT), and only if they want it: offer to open the link there and do the step for them. Open it there, and do the clicks and the forms that carry no secret: creating the products and prices, creating the webhook with its address and events, reading back the price ids. Ask before anything that agrees to terms or turns on live payments. Some things stay theirs, even then; say so before you start:

- **Signing in** to Stripe: they type their own password and codes.
- **Their account details:** who they are, their business, their bank account and their tax details.
- **The secret keys:** never reveal a secret key or a signing secret on the page yourself. When the page offers one, stop, and have the user copy it into the window your tool opens (Keys, below).

**Keys on a screenshot.** Before they send a screenshot of a page with keys, tell them to leave every key hidden (do not click **Reveal**), or to cut it out. If a screenshot shows a whole secret key anyway (it starts with `sk_live_`, `rk_live_` or `whsec_`), do not repeat it, do not use it, and tell them to roll that key in Stripe: it has been in the chat, and a new one is safer.

## Keys

Every Stripe secret is kept in the keychain on the user's computer, and goes into the app from there, through your tools. It never passes through the chat: not in your messages, not in an artifact, not in the log, not in a task.

The tool is `pilely_secret_store`; read `https://pam.pilely.app/helper_tool/pilely_secret_store` once before you use it. To save a key the user has, with `<backend host>` the backend app's host from `app_code`:

```bash
node .pilely/tools/pilely.ts secret_store ask <backend host> STRIPE_SECRET_KEY_LIVE "Paste the live secret key from your Stripe account. It starts with sk_live_." --expect sk_live_
node .pilely/tools/pilely.ts secret_store ask <backend host> STRIPE_WEBHOOK_SECRET_LIVE "Paste the signing secret of the webhook you just made. It starts with whsec_." --expect whsec_
```

- It opens a small window on the user's screen with a hidden field. Tell them first, in plain words, that a window will open where they paste the key, and that you never see it.
- It prints `saved <NAME>` when they saved it, `cancelled` when they closed it (ask whether they want to try again), or `not_saved: ...` when what they pasted was another kind of key: tell them which one you need, and where in Stripe it is.
- After a key is rolled in Stripe, save the new one under the same name: it replaces the old one.

To see which keys are saved (names only, never a value):

```bash
node .pilely/tools/pilely.ts secret_store list <backend host>
```

Kevin puts a key into the app by its name; the tool fills in the value on its way to the app.

If the tool cannot run here (no keychain, or no window can open; on Codex, run it as `https://pam.pilely.app/harness_notes.md` says), tell the user plainly that you cannot take the key safely here, and that it has to wait until they run you on their own computer.

## What you write down

In `app_idea`, after `## Look and feel`, `## References` and the sections step 1 settled, write `## Payments` ("Changes these steps lead to" on `https://pam.pilely.app/flows/app_building/post_building.md`), in plain words:

```
## Payments
- State: test | claimed | live
- Plans: Monthly, $9 (price_...); Yearly, $90 (price_...)
- Notes: <anything the user decided, such as "past due keeps access for 3 days">
```

Price ids may be written here. Keys never are.

In the log:

| When | The entry |
| --- | --- |
| The user puts it off | `Stripe: later` |
| The claim is recorded | `Stripe: claimed` |
| Going live is put off | `Stripe: live not yet` |
| The real purchase worked | `Stripe: live` |
| Anything changed later | `Stripe: <what changed, in a few words>` |

When the claim is recorded, or put off with the deadline said, this step is done for now: log `After building: Stripe done. <the state>`, and go on to step 3.

## Nevers

- Never ask for a secret key, and never take one in the chat. If the user pastes one anyway, do not repeat it or use it, and tell them to roll it in Stripe.
- Never put a key in a message, an artifact, the log or a task. Only the keychain name.
- Never reveal a secret key on a Stripe page yourself, and never read one off a screenshot.
- Never sign in to Stripe for the user, and never fill in their identity, business, bank or tax details.
- Never agree to terms, or turn on live payments, without the user's yes for that one step.
- Never say what Stripe charges, or anything about tax, from memory.
- Never say it is live before the real purchase worked.
- Never let the 60-day deadline pass in silence: say it, and bring it up again in every session until it is claimed.
- Never change the app yourself: every change goes to Kevin.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.