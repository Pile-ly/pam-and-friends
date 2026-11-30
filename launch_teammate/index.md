# Launch teammate

Launch prompt templates, one per teammate. Fill in the `<...>` parts and hand the prompt to your harness as a background subagent, on the model and effort in the table. Pass the model explicitly, by the id in the column for your harness; a launch without a model inherits the session's model, which is not this one. The effort is set the way `https://pam.pilely.app/harness_notes.md` describes for your harness, during setup; Oscar runs at the highest level; the teammates that build run at `medium`, because the user is waiting.

An intern's row is the job it does: whoever launches an intern names the row in its own page ("Runs as"), and launches it on that row's name, model and effort. Planning gets the stronger model, because a build follows the plan as it is written.

| Teammate | Name | Template | Model on Claude Code | Effort on Claude Code | Model on Codex (ChatGpt) | Effort on Codex |
| --- | --- | --- | --- | --- | --- | --- |
| Oscar | `oscar` | `https://pam.pilely.app/launch_teammate/oscar` | Sonnet 5 (`sonnet`) | `max` | GPT-6 Luna (`gpt-6-luna`) | `high` |
| Angela | `angela` | `https://pam.pilely.app/launch_teammate/angela` | Sonnet 5.5 (`sonnet`) | `medium` | GPT-6.1 Terra (`gpt-6.1-terra`) | `low` |
| Kevin | `kevin` | `https://pam.pilely.app/launch_teammate/kevin` | Sonnet 5.5 (`sonnet`) | `medium` | GPT-6.1 Terra (`gpt-6.1-terra`) | `low` |
| Intern, plan job | `intern-plan` | `https://pam.pilely.app/launch_teammate/intern` | Opus 5.5 (`opus`) | `low` | GPT-6.1 Terra (`gpt-6.1-terra`) | `medium` |
| Intern, build job | `intern-build` | `https://pam.pilely.app/launch_teammate/intern` | Sonnet 5 (`sonnet`) | `medium` | GPT-6 Luna (`gpt-6-luna`) | `high` |
| Intern, cost estimate job | `intern-cost` | `https://pam.pilely.app/launch_teammate/intern` | Sonnet 5 (`sonnet`) | `medium` | GPT-6 Luna (`gpt-6-luna`) | `high` |