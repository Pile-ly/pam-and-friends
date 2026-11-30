# Agent helper tools

## Where the tools live

The helper tools live in the Pile-ly reference-code repository (`https://github.com/Pile-ly/reference-code`). Do not clone the repository with Git; download its ZIP archive instead.

Keep the download in `.pilely/reference-code/` and the installed tools in `.pilely/tools/`, both inside the session's current **working directory**. Ask your harness which working directory belongs to the session rather than assuming one.

## Download the tools

Download the latest archive with `curl` or a similar command-line tool:

```
curl -L -o .pilely/reference-code.zip https://github.com/Pile-ly/reference-code/archive/refs/heads/main.zip
```

## Replace an existing download

From the session's working directory, this sequence removes an older copy, downloads the latest archive, and installs it in the expected location:

```
rm -rf .pilely/reference-code .pilely/reference-code-main
curl -L -o .pilely/reference-code.zip https://github.com/Pile-ly/reference-code/archive/refs/heads/main.zip
unzip -q .pilely/reference-code.zip -d .pilely
mv .pilely/reference-code-main .pilely/reference-code
rm .pilely/reference-code.zip
```

## Install the tools

Copy the tools out of the download into `.pilely/tools/`. Run this after every download, so the copy is the latest one:

```
rm -rf .pilely/tools
cp -R .pilely/reference-code/agent_tools .pilely/tools
```

## How to run a tool

Always from the session's working directory:

```bash
node .pilely/tools/pilely.ts <tool> <arguments>
```

`<tool>` is `fetch`, `token_store`, `secret_store` or `workspace`.

Every call appends one JSON line to `.pilely/tool.log` in the working directory: when, which tool and arguments, exit code, duration, and the output (long output is clipped). It is the place to look when an agent reports a tool problem.

## Available tools

Read below tool guides if you need to use either of them:
- `[pilely_token_store](https://pam.pilely.app/helper_tool/pilely_token_store)`: login flow helpder. It log user in with email and OTP code. Store credential in OS keychain.
- `[pilely_fetch](https://pam.pilely.app/helper_tool/pilely_fetch)`: http helper to interact with pilely endpoints and hosted apps. It autoamtically attach credential when available. Agents should always use this one.
- `[pilely_secret_store](https://pam.pilely.app/helper_tool/pilely_secret_store)`: an app's own secrets, such as Stripe keys, in the OS keychain. The user pastes one into a window it opens; no command shows a value, and `pilely_fetch` uses them by name.
- `[pilely_workspace](https://pam.pilely.app/helper_tool/pilely_workspace)`: workspace helper. It registers current working directory as a Pilely workspace, and manages its agents and chatrooms.