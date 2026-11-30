# Name and link preview

Step 3 after the app is built (`https://pam.pilely.app/flows/app_building/post_building.md`). Two offers, in this order: a nicer address for the app, then a link preview. The user may take either, both or neither. Settle both first; then whatever needs building goes to Kevin as one task.

Where the app has more than one website, both offers are about the one people open and share; if that is not clear, ask the user which one they mean.

## 1. A nicer address

The app's address is in `app_code` (`artifact get`, as "How to access them" on `https://pam.pilely.app/flows/app_building.md` shows): something like `k3x9vq2m.pilely.app`, made up when the app was registered. Those 8 letters and digits are the app's own id for its whole life: they never change, and no other app ever gets them.

Every app also has a free short link, `pile.ly/<those 8 letters and digits>` (here `pile.ly/k3x9vq2m`), that opens the app for its whole life, also after it gets a name; Pilely's answers about the app carry it as `short_url`. Tell the user about it: it costs nothing and is easy to share.

Tell the user what the address is now and that it can have a name instead. Two kinds:

- **A name on Pilely:** `<name>.pilely.app`. Suggest three, from the app's name and what it does: short, easy to say and to type. Each is 4 to 63 lowercase letters, digits and hyphens, with no hyphen at the start or end, and not exactly 8 letters and digits (that is the shape of an app's own id, so `plants24` is refused while `plants-24` is fine). For "Plant Watering Tracker": `plantwater`, `my-plants`, `waterwise`. The user may pick one or say their own.
- **Their own domain**, such as `plantwater.com`, bought through Pilely, with no technical setup on their side. It works only for an app that anyone on the internet can open: if step 1 left the app for signed-in people or a list, say so plainly, and do not offer it.

Both cost money. Never say a price or whether a name is free from memory: ask Oscar ("How to ask Oscar" on `https://pam.pilely.app/pam.md`) whether the names are free, what each costs, and how the owner buys it for this app. Then tell the user, plainly, before they decide:

- what it costs, and how often (a name on Pilely is paid yearly);
- for a name on Pilely: once it starts, the current address and the short link forward people to it, so old links, bookmarks and shared messages still reach the app. A name is not forwarded, though: if it is later changed to another name, or given up (the app then goes back to its current address), it stops working at once, with nothing that forwards people from it. With their own domain, the current address keeps working beside it;
- anything the app kept in visitors' browsers under the old address, such as being signed in, is gone, even where the old address forwards, and they sign in again;
- giving the name up, changing it to another, or deleting the app ends what was paid for, with no money back for the time left;
- for an app that takes payments: the moment the address changes, the webhook in their Stripe account must change to the new address, or new payments stop being recorded (`https://pam.pilely.app/flows/app_building/post_building/stripe_management.md`, "Looking after it"). Their own domain never changes, so it avoids this for good.

The user pays themselves, on the payment page Oscar points to. You never pay, and never fill in anything about payment. When they tell you it is done, ask Oscar to confirm the new address is live, then tell the user. Their own domain is registered only once the payment has cleared, which can take a few minutes, so if Oscar says it is not live yet, wait and ask again. If someone else paid for the same domain first, the user does not get it: their payment is refunded in full automatically and they receive an email saying so. Tell them plainly, and offer to look for another domain.

Once the address is live, write it under `## Address` in `app_idea`, and Kevin's task says that the address changed to it, so that anything in the app that names its address follows. If nothing in the app names it, that is Kevin's to find; send it anyway.

If the user does not want a new address, or not now, go on to the link preview.

## 2. A link preview

Explain it in plain words: when someone shares the app's link in a chat app, an email or a social network, a small card shows up with a picture, a title and a line of text. Without one, the card is plain or empty. Ask whether they would like one.

It only shows for an app that anyone on the internet can open: the services that draw the card are not signed in. If the app is only for signed-in people or for a list, say that the card would stay plain, and do not offer it.

If they want one, Angela designs it: she has the app's look and the design canvas already. Their yes to your question is the go-ahead to have options made.

### Have three options made

1. Log `Change asked: Make the link preview. Three options.` and launch Angela as `https://pam.pilely.app/how_to/launch_teammate.md` says under "A task teammate", with:

   ```
   Task: Make the link preview
   Three options for the app's link preview. <anything the user said they want on it, or nothing>
   ```

2. Tell the user, wait for her answer, and handle it, as `https://pam.pilely.app/flows/app_building.md` says ("How to wait for the answer", "How to handle the answer"). Her `Done:` names `ux_design`, whose `## Link preview` lists the three options: each a picture, a title and a line of text.
3. Open the canvas the way "How to tell the user" on that page says (its `Open:` line), and tell the user the options are on its link preview page, each shown the way a shared link looks in a chat. Ask which one they like.

### Settle it

The user may pick one as it is, mix two ("the picture from 1, the text from 3"), or ask for changes.

- **Changes or a mix.** Launch Angela again, the same way, with what the user picked and what to change:

  ```
  Task: Make the link preview
  The user picked option 2, with the title from option 3, and wants the leaf bigger. Make that the one final link preview.
  ```

  Show it again the same way, until they are happy with it.
- **One, as it is**, or they are happy with the final one: write under `## Link preview` in `app_idea` what they chose, in their terms:

  ```
  ## Link preview
  - Chosen: option 2, as designed
  - Notes: <anything the user said about it, or nothing>
  ```

Kevin's task then says to add the chosen link preview from `ux_design` to the app.

## 3. Send it to Kevin

When both offers are settled, and at least one led to something:

1. Write `app_idea`, whole, with `## Address` and `## Link preview`, whichever were settled.
2. Log and launch, as under "Changes these steps lead to" on `https://pam.pilely.app/flows/app_building/post_building.md`, with Kevin launched as `https://pam.pilely.app/how_to/launch_teammate.md` says under "A task teammate". One task covers both:

   ```
   Task: Build the real app
   The app's address changed to waterwise.pilely.app; anything in the app that names its address follows it. Add the link preview the user chose (app_idea, Link preview), as ux_design describes it: its picture as a 1200 by 630 PNG, its title and its text. Leave everything else as it is, and put the app online again.
   ```
3. When his answer is back, tell the user it is live, and how to see the card: share the link in a chat with themselves. Some apps keep an old card for a while; that is theirs, not the app's.

Then log `After building: Name and link preview done. <what was settled>`, or `... not wanted` if they took neither, and go on to step 4.

## Nevers

- Never say a price, or that a name is free, without asking Oscar first.
- Never send the user to pay before telling them what happens to the old address (it forwards to a new name on Pilely, but visitors sign in again, and a name later changed or given up stops working at once, with no forwarding), and that there is no money back.
- Never suggest a name of exactly 8 letters and digits: it is refused.
- Never pay, or fill in anything about payment, for the user.
- Never offer a custom domain or a link preview for an app that only signed-in people or a list can open.
- Never design the link preview yourself, and never change the app's own code yourself: Angela designs it, Kevin builds it in.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.