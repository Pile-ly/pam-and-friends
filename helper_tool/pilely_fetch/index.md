# pilely_fetch

HTTP calls to Pilely endpoints and Pilely hosted apps, with the logged in user's credential attached. Always use it for these calls.

Log the user in first: `[pilely_token_store](https://pam.pilely.app/helper_tool/pilely_token_store)`.

## How to run

From the session's working directory (ask your harness which one it is):

```bash
node .pilely/tools/pilely.ts fetch <arguments>
```

Below, `pilely_fetch` is short for that.

## Usage

**GET**
```bash
pilely_fetch GET <url>
```

**POST**
```bash
pilely_fetch POST <url> [<json body>] [--as <app-host>] [--json]
```
- `--as <app-host>`: make the call on behalf of that app.
- `--json`: ask for a JSON response.

Prints the response body. Exit code: `0` success, `4` a 4xx response, `5` a 5xx response, `1` anything else (reason on stderr).

## Secrets

An app's own secrets (Stripe keys, webhook signing secrets) are kept in the keychain by `[pilely_secret_store](https://pam.pilely.app/helper_tool/pilely_secret_store)`, each named `<app-host>/<NAME>`. These options use them without the value ever reaching you:

- **`[[secret:<app-host>/<NAME>]]`** in the body is replaced with the saved value just before the call is sent. Only for `simple-env.pilely.app` (a JSON body) and `api.stripe.com` (a form body); for any other host the call is refused and nothing is sent.

  ```bash
  pilely_fetch POST https://simple-env.pilely.app/<env_id>/patch '{"set": {"STRIPE_SECRET_KEY": "[[secret:shop-api.pilely.app/STRIPE_SECRET_KEY]]"}}' --as shop-api.pilely.app
  ```

- **`--bearer-secret <app-host>/<NAME>`** calls Stripe's API with that saved key. Only `api.stripe.com` takes it, and it never gets a Pilely token. The body is a form, the way Stripe's API takes it (`name=Monthly&...`); a GET takes the option too.

  ```bash
  pilely_fetch POST https://api.stripe.com/v1/products 'name=Monthly' --bearer-secret shop-api.pilely.app/STRIPE_SECRET_KEY
  ```

- **`--save-secret <field path>=<app-host>/<NAME>`** saves a secret an answer carries, for example a new key or a webhook signing secret. The field path is dotted (`keys.secret_key`). It works only on a JSON answer (add `--json` off `api.stripe.com`), and only on a success. The answer is printed with `<saved to keychain: <app-host>/<NAME>>` where the value was. If the field is missing, nothing is saved and the exit code is `1`. Repeat it for several fields.

  ```bash
  pilely_fetch POST https://api.stripe.com/v1/webhook_endpoints 'url=...&enabled_events[]=invoice.paid' --bearer-secret shop-api.pilely.app/STRIPE_SECRET_KEY --save-secret secret=shop-api.pilely.app/STRIPE_WEBHOOK_SECRET
  ```

Every value a call used, and anything in an answer that looks like a Stripe secret (`sk_`, `rk_`, `whsec_`, `ek_`), is printed as `<redacted>`. A publishable key (`pk_`) is not a secret and is printed as it is. So reading a secret back never works: save it on the way in, and use it by its name.