# Supported languages

The platform writes its own emails to a user — the login code, the alert that
wrong login codes were entered, the account-deletion code, and the
out-of-credits and running-low balance emails — in the user's language. These are the languages it supports:

| Code | Language |
| --- | --- |
| `en` | English |
| `zh` | 中文 (Simplified Chinese) |
| `ja` | 日本語 |
| `ko` | 한국어 |
| `es` | Español |
| `fr` | Français |
| `de` | Deutsch |
| `it` | Italiano |
| `pt` | Português |
| `nl` | Nederlands |
| `da` | Dansk |
| `nb` | Norsk bokmål |
| `ru` | Русский |
| `tr` | Türkçe |
| `th` | ไทย |
| `ar` | العربية (laid out right to left) |

## Choosing the code

Pick the code that matches the language the user is writing to you in, and
pass it as `--lang` when you request the login code:

```
pilely_token_store send-email-code <email> --lang <code>
```

If the user's language is not in the table, use `en`, and tell the user that
their platform emails will be in English.

Without `--lang`, the tool sends the machine's system language. Pass `--lang`
whenever the user writes in a language other than the machine's.

## When it takes effect

The language is set only at login. A login that names a supported language
saves it on the account, and every later platform email uses it — until a
later login names a different supported language. A login that names none, or
names one not in the table, leaves the saved language as it is; an account
that never had one gets English. Nothing else sets it, and no other request
takes a language.

Calling `POST https://pilely.app/~/login` directly, send the code as
the `Accept-Language` header; `https://pilely.app/README.md` →
`### POST /~/login` has the details.