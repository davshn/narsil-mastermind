# Narsil Mastermind

A voice assistant for Claude Code, for one person on Windows. From one window it orchestrates work across repositories (the rules of narsil-boss), facilitates projects (the actions of narsil-idea), and approves permissions and answers Claude's questions by voice. All the work still happens in Claude Code, on the Claude subscription.

It is at its tenth and last step: the hub, the mod, the window, the project facilitator, the orchestrator, the voice input, Gemini's spoken voice and approving by voice work, and it replaces narsil-boss and narsil-idea, whose rules, templates and decisions now live here. The project record, with the brief, ideas and plan, is in `docs/project/PROJECT.md`.

## Install

In Claude Code, on Windows, with Node.js installed:

```
/plugin install narsil-mastermind --marketplace davshn/narsil-mastermind
```

## Layout

| Part | Where | What it does |
| --- | --- | --- |
| The mod | `.claude-plugin/`, `hooks/` | Runs inside each Claude Code session: starts the hub, reports the session and its tool calls, waits for your voice on permissions and questions while the window is open, submits the prompts you dictate, facilitates projects in `docs/project/`, and orchestrates sessions with the orchestrator's rules. |
| The hub | `hub/server.mjs`, `hub/registry.mjs` | One local server per computer, on `127.0.0.1` only, that the mods report to and the window reads from: sessions, work-map events, and permissions and questions waiting for a reply. |
| The window | `app/` | The Electron app: the live mind map of a session at the top of the centre, the panels around it (Brief and Ideas, Plan and Warnings), the chat below, a card for every permission or question waiting for you, and the voice: Windows' recognizer for "Narsil" and "Confirmo", Gemini Live for dictations, Gemini's voice reading answers, reports and warnings aloud, and approving permissions and answering questions by voice. |

## The mod

Every session with the mod does this on its own:

- **Starts the hub.** When the hub is not up, the session starts it hidden through PowerShell's `Start-Process`, so it outlives the session. The token is made once and kept in the mod's store, so every session sends the same one.
- **Reports the session** every 5 seconds and at each turn's start and end: `working` during a turn, then `done`, `error` or `idle`, and `waiting` while it waits for you. A subagent's turn does not count.
- **Feeds the mind map.** Each tool call, turn, model step, hook check, typed skill and compaction becomes an operation on the session's map board (`begin`, `finish`, `background`, `settle`, `skill`, `clear-faults`, `agent-done`, `turn-end`, `reset`), sent to the hub one at a time so they arrive in order. The classification, ported from narsil-check, runs inside the session: the hub gets a station and a short label (a file's name, the description Claude gave a command or an agent, a web address's host), never a command, a file's contents, a search pattern or a query; an MCP tool shows its name only.
- **Feeds the chat** with your messages (not task notifications) and Claude's answers (not interrupted ones). When the mod loads (a conversation started, resumed or reloaded) and whenever the hub answers a report with `201` (it did not know the session: it was restarted or the window removed the session), the mod rebuilds the chat from the conversation's own messages (`$.session.messages`, `hooks/chat.ts`): your messages and each turn's last answer, the newest 50, leaving out tool results, task notifications, reminders and the summary of an earlier conversation. So the chat survives a hub restart and shows what came before.
- **Permissions.** When Claude Code is about to ask for a permission and the window is open, the session waits for your yes or no with no time limit, by a click on the window's card or by voice (see Approving by voice), so you can approve it whenever you want without leaving the window. It stops waiting, and the usual prompt shows, when the window closes. With the window closed, the usual prompt shows at once. Only a plain yes or no counts: a hub that is down, slow or answers anything else leaves it to the usual prompt.
- **Attached files.** Claude may `Read` a file the window attached to your message without asking (`hooks/attachments.ts`): only a file directly in the attachments folder (`attachments` in the hub's folder, `MASTERMIND_STATE_DIR`, by default `%LOCALAPPDATA%\narsil-mastermind`), named as the window names them (letters, digits, dots, dashes and underscores). Any other tool on it, a file beside or below that folder, a path spelled with `..`, a stream or a `\\?\` prefix, or a device name (`CON`, `NUL`, `COM1`…) is asked as usual. The check reads the path as written: it does not follow links, so a link someone made in that folder would be read too (making one is itself a command Claude asks for).
- **Questions.** Claude's questions (AskUserQuestion) follow the same rule: while the window is open the session waits for your answer as long as it takes, so you can answer whenever you want without leaving the window. It stops waiting, and the usual dialog shows, when the window closes or the turn is stopped. A reply counts only when it answers every question.
- **Dictated prompts.** While the session is idle, it takes the prompts queued for it in the hub and submits them in order, as if you had typed them. During a turn they wait in the hub.
- **Feeds Warnings.** Each report also carries, when known:
  - whether the session is the orchestrator;
  - the plan's usage limits (5-hour and weekly);
  - the status its last answer's report starts with (`STATUS: needs-decision`, say), until your next message;
  - the failing and pending checks of its branch's open pull request, from `gh pr view`;
  - the repository's open pull requests (up to 10, each with its number, title, address and whether it is a draft), from `gh pr list`;
  - how many commits of the default branch its branch lacks, from `git ls-remote` and `git rev-list`.

  The repository is read at most every two minutes, and only read: nothing is fetched or changed.
- **Feeds Plan.** The task list the main conversation keeps with the app's `update_plan` tool goes with every report, each step with its status and who runs it: the main conversation, a session started from it (the step's `session`, or `start_session` called while the step runs) or a subagent (`Agent` called while it runs, with its description). Only the steps' own short texts leave the session, never a subagent's or a session's brief. A subagent's own `update_plan` changes nothing.
- **Opens the window.** A conversation of the Claude app you talk to opens the Narsil Mastermind window as it starts, when the window is closed and Electron is installed beside the mod; it does not change the conversation the window shows. The window runs once: a second start quits at once.
- **Ideas for your approval.** Every session lists `propose_idea` (`name`, `description`, and `project` only for another repository's folder), and the working agreement asks Claude to use it, never Anduril's `save_task`, for the ideas, corrections and follow-ups it notices outside the task. An idea waits in the window's Ideas, kept in the session's state so it outlives a reload, until you approve or discard it. The window's decisions reach the mod through the hub; at its next beat the mod saves an approved idea to Anduril's Pendientes with `save_task`, under the project (the repository's folder name, also from one of its worktrees), and drops a discarded one. An approval Anduril refuses keeps the idea with the reason, under a new id, so it shows again. The mod also reads the project's open tasks with Anduril's `list_tasks`, with the repository every two minutes and again after an approval, or says Anduril could not be read.
- **Claude's warnings.** Every session lists `set_warnings`, and its system prompt asks Claude to keep it current: the problems or things to check it notices in the task at hand, up to 10 short lines, each call replacing the list. They go with the next report at once. The task list and the warnings outlive a reload of the mod.
- **Narsil's levels**, as narsil-pet counts them, with a counter of the mod's own: 10 XP for each turn that ends in an answer (one that leaves background work running earns none), 5 for each test run that passes (`npm test`, `node --test`, `claude plugin test` and the like) and 3 for each subagent that finishes. Level N needs N × 100 XP, and her five stages start at levels 1, 5, 10, 20 and 35. The XP is kept in the mod's store, shared by every session, and goes with each report as the total, the level, how far into it and the stage; with no XP yet, nothing goes.
- **Narsil's mood**, under narsil-pet's rules (`hooks/mood.ts`), goes with every report and is reported again as soon as it changes: `greeting` as the session starts, `thinking` as a turn starts and while the model thinks, `talking` while the main conversation's answer streams, each tool's own (`reading` for Read, `searching` for Grep, Glob and the web, `writing` for Edit and Write, `thinking` for Agent, `running` for Bash, PowerShell and any other), `asking` for a question, a plan or a permission, `scared` when a tool fails, and at the turn's end `celebrating` for an answer, `asking` when it leaves you a question (`wrap_up`'s), `running` while background work goes on, `idle` when you stop it and `failed` on an error. The task list tools change nothing, and neither do other mods' own calls.

`/mastermind` says whether the hub is up.

## Projects

The mod carries narsil-idea's project facilitator. In facilitator mode Claude shapes a project with you, one question at a time, through four stages: the brief, then ideas (proposed, collected, then chosen or discarded), then a plan of ordered steps, then next steps. It keeps the record in the session's folder:

- `docs/project/project.json`: the record itself, which the tools write.
- `docs/project/PROJECT.md`: a readable copy of it.
- `docs/project/concept.<ext>`: the concept image.

| Command | What it does |
| --- | --- |
| `/idea <name>` | Starts a project in this folder and turns the mode on. |
| `/idea` | Resumes the folder's project. |
| `/idea imagen` | Asks Claude to make the concept image. Claude writes a prompt from the brief, generates the image in Gemini through Claude in Chrome, downloads it and saves it. |
| `/idea cerrar` | Leaves the mode. It refuses while the plan or next steps are missing, and asks Claude to draft them. |
| `/idea cerrar forzar` | Leaves the mode even without them. |
| `/idea cerrar sin enviar` | Leaves the mode without sending anything to Anduril. |

`project_mode` is always listed, so you can also turn the mode on or off in your own words, typed or dictated. Its options:

- `action`: `open` or `close`.
- `name`: the project to start; without it, `open` resumes the folder's project.
- `force`: closes even without a plan and next steps.
- `sendToAnduril: false`: closes without sending anything.

While the mode is on, Claude also has these tools, and a facilitator section in its system prompt:

- `save_brief`
- `save_plan`
- `add_idea`
- `set_idea_status`
- `set_next_steps`
- `attach_file`
- `save_concept_image`
- `get_project`

Writes to the record take turns, so two at once never overwrite each other.

**Closing sends tasks to Anduril.** They go to Anduril's to-do list as tasks of a project with the same name, in this order: the next steps, the plan's steps, then the open and chosen ideas. Discarded ideas are not sent. Each item goes once. Without Anduril, the tasks wait for the next close. A closed project leaves the window; `/idea` in its folder opens it again.

**The window shows the record.** Opening a project opens the window when it is closed and Electron is installed beside the mod. Otherwise the mod says how to open it.

narsil-idea is retired: uninstall it, or both mods offer `/idea` and `project_mode`.

## The orchestrator

The mod carries the orchestrator's rules, which replace narsil-boss: from one conversation you direct work across the repositories in `E:\Proyectos`. That conversation does the work itself, in the repository each task is about and in its own worktree, and starts subagents only when they are needed: independent pieces of an approved plan that can run at the same time, or reading wide enough to fill the conversation. It never opens another conversation, since you could not follow it by voice and Remote Control stops one in another folder. It follows the working agreement for every task, and every subagent gets it in its brief: the rules are mandatory, never skipped because a task is small. It also applies the spending brake and sends ideas to Anduril.

| Command | What it does |
| --- | --- |
| `/orquestar` | Makes this conversation the orchestrator. |
| `/orquestar salir` | Leaves the mode. |

`orchestrator_mode` (`action`: `open` or `close`) is always listed, so you can ask for the mode in your own words, typed or dictated. The mode is kept in the session's state, so it outlasts a reload. Opening it brings the Narsil Mastermind window to this conversation, or opens the window on it.

While the mode is on:

- **The rules.** The system prompt carries the rules word for word, with the subagent brief and the report format. The rules include the owner's standing decisions:
  - the plan of every task is approved in the conversation, and a subagent starts only for an approved plan;
  - the gentle-ai review is always approved;
  - nothing is pushed, opened as a pull request or merged without you.
- **`plan_usage`.** This tool says how much of each plan limit is used, when it resets, and whether the spending brake applies (any limit at 80 %).

A session whose first prompt is a brief (it starts with `# Brief:`) is a project session. The mod puts the working agreement and the report format in its system prompt, so the rules stay in one place: `hooks/boss/rules.ts`. Every other conversation, one you open yourself, gets the same agreement and report format as a direct session: you approve its plan in the conversation itself, it works in its own worktree only when it has one, and the ideas it notices outside the task also go to Anduril's Pendientes (`save_task`). Only the orchestrator gets its own rules instead. The owner's decisions about how the orchestrator works are in `docs/decisions/`, one file per month, moved from narsil-boss.


## The hub

Whoever starts the hub sets its environment:

| Variable | Default | What it is |
| --- | --- | --- |
| `MASTERMIND_PORT` | `47290` | The port, on `127.0.0.1`. `0` takes a free one. The hub prints `listening <port>` once it is up. |
| `MASTERMIND_TOKEN` | none | The token every request but `/health` must send as `x-mastermind-token`. Without it the hub refuses them all, since an open hub would let any local program approve a permission. |
| `MASTERMIND_IDLE_MS` | `60000` | The hub quits after this long without an authorized request. |
| `MASTERMIND_WINDOW_MS` | `10000` | The window counts as open this long after its last beat. |
| `MASTERMIND_STATE_DIR` | `%LOCALAPPDATA%\narsil-mastermind` | Where the hub leaves `hub.json`, `{ port, token, pid }`, for the window. It writes the file once it listens with a token (to a temporary file, then renamed) and removes it at exit while the pid in it is its own. The folder is the user's, so only they, and what runs as them, can read the token. |

Only requests addressed to `127.0.0.1:<port>` or `localhost:<port>` are answered, against DNS rebinding. A body over 1 MB is refused with `413`. When the port is taken, a second hub exits quietly: one hub per computer.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /health` | | `{ "name": "narsil-mastermind-hub", "ok": true, "version", "root" }`, without a token: `root` is the plugin folder the hub runs from, `version` a hash of its `hub/server.mjs` and `hub/registry.mjs` (their text with LF ends). Once a minute each session compares them with the files of its own plugin folder; a hub of that folder running other code (or from before it said its code) is told to `POST /quit` when no ask is pending, and the session's next beat starts the new code. A hub of another folder, such as a worktree tried with `--plugin-dir`, is left alone. |
| `POST /sessions` | `{ sessionId, cwd, title, status, role?, limits?, report?, ci?, branch?, prs?, proposals?, anduril?, steps?, notes?, next?, approval?, context?, cache? }` | `201` the first time the hub hears of the session, `204` after. A session reports itself; a later report replaces it. `sessionId` is `local_` and up to 64 letters, digits or dashes; `status` is `error`, `waiting`, `working`, `done` or `idle`. The rest is for Warnings, each kept only in its shape and dropped otherwise:<br>- `role`: `orchestrator`.<br>- `limits`: up to 5 `{ kind, percentUsed, resetsAt? }`.<br>- `report`: `plan`, `working`, `needs-decision`, `blocked` or `done`.<br>- `ci`: `{ pr, failing, pending }`, with up to 10 failing names.<br>- `branch`: `{ name, base, behind }`, where `behind` is null when the count is unknown.<br>- `steps`: up to 12 `{ text, status, runner, by? }` for Plan: `status` is `pending`, `in_progress` or `completed`; `runner` is `main`, `session` or `subagent`.<br>- `notes`: up to 10 texts of up to 300 characters, Claude's warnings.<br>- `next`: `{ ask, replies }`, the question the session's last `wrap_up` left you (up to 300 characters) and up to 2 reply buttons (up to 40 characters each), until your next message.<br>- `approval`: up to 200 characters, what the session waits for you to approve in the Claude app ("iniciar una sesión en anduril"), while it waits.<br>- `context`: `{ percent, tokens?, window }`, how full the context window is (a whole percent, 0 to 100).<br>- `cache`: `{ endsAt, minutes }`, when the prompt cache the last request of a finished turn left goes cold (ms since the epoch) and how many minutes it lasts (1 to 1440). |
| `GET /sessions` | | The sessions, errors first, then those waiting for you, then those working. A session silent for an hour is dropped. |
| `POST /sessions/<id>/events` | `{ kind, ... }` | `{ seq }`. A map operation. The hub keeps only the board's fields, each checked and dropped when malformed: `tool`, `id`, `station` (one of the ten stations), `label`, `from`, `status`, `agentId`, `task`, `mark`, `uncounted`, `model`, `step`, `context`. `400` for a malformed id, `404` for a session the hub does not know. |
| `GET /events?since=<seq>` | | The events after `seq`, oldest first, each with its `seq`, `sessionId` and `at` (the newest 500 are kept). |
| `POST /sessions/<id>/chat` | `{ from: "you" | "claude", text }` | `204`. A chat entry; `text` up to 100,000 characters. |
| `GET /sessions/<id>/chat` | | The newest 50 entries, oldest first, as `[{ from, text, at }]`. |
| `POST /sessions/<id>/chat/seed` | `{ entries: [{ from, text }] }` | `{ seeded: true }`. The chat rebuilt from the conversation, which replaces what the hub held for the session; entries without a speaker or text are dropped, the newest 50 kept. |
| `POST /sessions/<id>/prompts` | `{ text }` | `204`. Queues a dictated prompt for the session; `400` without text or for a malformed id, `404` for a session the hub does not know. |
| `GET /sessions/<id>/prompts` | | The queued prompts, oldest first, as `[{ text }]`; reading them empties the queue. |
| `POST /sessions/<id>/decisions` | `{ id, approve }` | `204`. Queues the window's approval (`true`) or discard (`false`) of an idea the session proposed; `400` for a malformed id or decision, `404` for a session the hub does not know. |
| `GET /sessions/<id>/decisions` | | The queued decisions, oldest first, as `[{ id, approve }]`; reading them empties the queue. |
| `POST /window` | | `204`. The window's beat. |
| `GET /window` | | `{ open }`: whether the window beat within `MASTERMIND_WINDOW_MS`. The mods wait for a voice reply only while it is open. |
| `POST /asks` | `{ sessionId, kind: "permission", tool, summary, openEnded? }` or `{ sessionId, kind: "question", questions, openEnded? }` | `201 { id }`. Opens an ask that waits for a reply. `openEnded: true` tells the window the session waits with no time limit. |
| `GET /asks` | | The asks still waiting. |
| `GET /asks/<id>?wait=<ms>` | | `{ status: "pending" }`, `{ status: "answered", reply }` or `{ status: "withdrawn" }`. With `wait`, it answers as soon as the ask settles, or after `wait` ms (at most 30 s). |
| `POST /asks/<id>/reply` | `{ decision: "allow" \| "deny", reason }` for a permission, `{ answers }` for a question | `204`; `409` once already answered. |
| `DELETE /sessions/<id>` | | `204`; `404` for a session it does not know. The window removes a session: the hub forgets it with its choice and queued prompts, until it reports again. |
| `DELETE /asks/<id>` | | `204`. The mod withdraws an ask it no longer waits for; its waiting readers get `withdrawn`. |
| `POST /quit` | | `204`, then the hub stops. |

## The window

`app/` is an Electron app. The page runs sandboxed, with context isolation and no Node; it reaches the hub only through nine calls the preload gives it (`sessions`, `events`, `chat`, `asks`, `prompt`, `reply`, `choose`, `project`, `audit`). The main process answers them only for its own page, and checks each before passing it on:

- A reply is exactly an allow, a deny with an optional reason, or text answers.
- `project` takes only a session id, never a path. The main process reads the record from the folder the hub reports for that session: a local folder, not a network share.
  - It reads `docs/project/project.json` only when it really lies inside that folder, links followed.
  - It passes on only the panels' fields.
  - It reads the concept image only from inside `docs/project/`: png, jpg or webp, at most 10 MB, sent as a data URL. A picture the page already holds is not sent again.
 The main process reads `hub.json` on every request, and sends the token to a new port only after it answered `/health` as the hub. The page never holds the token. While the window is open it beats every 3 seconds, so the sessions wait for its replies.

- **Where it opens.** Maximized on the screen the Claude desktop app is on: `app/claude-screen.ps1` reads where Claude's window is (in physical pixels), and the window opens on the screen nearest it. When Claude is minimized or not open, or the locator takes more than 4 seconds, it opens on the screen under the mouse.
- **Its icon** is Narsil's face, the one narsil-landing uses (`app/assets/narsil-icon.png`), on the title bar, the taskbar and Alt+Tab. The window has its own taskbar entry (`app.setAppUserModelId`), so Windows shows that icon and not Electron's; a shortcut pinned to the taskbar still shows Electron's, since it points at `electron.exe`.
- **Light by day, dark by night**, like every Narsil: from 6:00 until 18:00 by this PC's clock the window is light, the rest of the day dark (narsil-skin's rule, in `app/daylight.cjs`), checked every minute. Both take the tones of the author's Web3 portfolio: grounds, glass panels and an aqua-to-blue edge, with Warnings in amber. The main process sets the page's color scheme, so the styles, the map and Narsil follow it; `MASTERMIND_THEME=light` or `dark` holds one, for screenshots.
- **The mind map**, at the centre, is narsil-check's: a station per kind of work, pulses, faults, subagents, background tasks, the model and its step, the context ring, and Narsil at the core (see Narsil). The window applies the operations the mod sends, one board per session.
- **The panels**: Brief above Ideas on the left, Conversaciones above Plan and Warnings on the right. The map sits at the top of the centre and the chat takes the rest. The window has no File, Edit or View bar.
  - Ideas shows first "Por aprobar", the ideas the shown conversation proposed, each with ✓ to approve it (it goes to Anduril) and ✗ to discard it; a decided idea leaves the panel at once. Then the ideas of the folder's project record, and last "En Anduril", the project's open tasks there.
  - Brief and Ideas show the project record of the shown session's folder, live, where narsil-idea opened a browser dashboard. The record's ideas are shown chosen first, then open, then discarded, and each sent to Anduril is marked. The record's plan, next steps, files and concept image are still kept by `/idea`, but no panel shows them.
  - Plan shows the shown conversation's task list as it reports it: how many steps are done, then each step with its status (done, running, waiting) and who runs it ("Principal", "Sesión: …" or "Subagente: …"). While the conversation has no steps, Plan lists its repository's open pull requests instead, its branch's own marked "esta rama" and drafts "borrador", or says none is open; a click opens one in the default browser.
  - Warnings covers every session first, most urgent first:
    - the spending brake, for each plan limit at or past 80 %, with when it resets;
    - a session waiting on a permission or a question, on a decision, or blocked;
    - a pull request's failing checks;
    - a branch behind its default branch.

    Then "Para revisar", the warnings Claude keeps with `set_warnings` in the shown conversation, and then "Vulnerabilidades", the known vulnerabilities of its repository (see below).
  - A panel whose part changed glows for a moment.
  - A long list scrolls inside its panel.
- **Vulnerabilities**, as narsil-check finds them (`app/vulns/`, ported from narsil-check, also by the same author, under MIT). The main process reads the packages of the shown session's folder and asks OSV.dev about them: no key, but the package names and versions do leave the PC.
  - It reads every ecosystem narsil-check audits: npm (`package-lock.json`), PyPI (`uv.lock`, `poetry.lock`), Go, Cargo, Pub, RubyGems, SwiftPM, Maven and Gradle, NuGet and GitHub Actions. Where there is no lockfile it reads the declared versions.
  - It reads the folder's root, and, unlike narsil-check, every folder below it that git lists with a manifest of its own (`app/package.json`, a workspace), leaving out `node_modules`, `vendor` and test fixtures. A package installed in two folders is asked about once.
  - A folder is audited the first time it is shown and again every 15 minutes, one audit at a time; advisories are read once and kept while OSV says they have not changed.
  - Each advisory shows its package and version (marked "indirecta" when only a dependency installs it), its id, its severity (crítica, alta, moderada, baja) and the version that fixes it. When OSV cannot be reached, Warnings says so.
- **The chat**, below the map, shows the chosen session's messages, Claude's as their Markdown reads (headings, bold, italic, code, lists, quotes, tables; `app/renderer/markdown.js`) and yours as you wrote them. It builds the page's own elements, never HTML from the text, so nothing in an answer runs; a link shows its address on hover, and a click opens it in your default browser when it is a plain web address (http or https, with no name and password in it; `app/links.cjs`), while the window itself never navigates; its box queues a prompt for that session, which takes it when idle. The microphone dictates one, the crossed-out microphone beside it mutes the microphone, and the speaker mutes the window's voice (see The voice).
- **Attachments.** The clip beside the box picks files, and a file dropped on the chat or pasted (Ctrl+V, an image from the clipboard included) is attached too; a paste that also holds text (a table from Excel, say) pastes the text. Each shows as a chip above the box with its size and an ✕ to take it off, and goes with your next message, typed or dictated, up to 10 a message. A mod cannot put a file's bytes in a prompt, so the window's main process copies each into the attachments folder under a plain name (`app/attachments.cjs`) and the message lists their paths after your text ("Adjuntos (ábrelos con Read): …"); Claude opens them with `Read`, which shows images and PDFs, and the mod lets it read that folder alone without asking. A file over 30 MB, a folder, a pasted picture that is not PNG, JPEG, GIF or WebP, or one past the tenth is not attached nor copied, and the note under the chat says why. Pasting into another field of the window (a card's answer) attaches nothing. Copies attached more than 7 days ago are removed when the window opens and before each new one is copied. A dictation can attach a screenshot or a file found by its name too (Attaching by voice, under The voice).
- **Model and effort**, from Narsil at the core of the map: a click opens a panel for the session shown, which says what it runs on now (its last answer's model and effort) and offers the model (Opus 5.5, Sonnet 5.5, Haiku 5.5, Fable 5.2, Mythos 5.2) and the effort (bajo, medio, alto, muy alto, máximo), each or the session's own. The hub keeps the choice (`POST /sessions/<id>/choice`) and the session's mod reads it at every beat and turn, and sends it with each step of the main conversation from its next answer on; subagents keep their own. The app's own model setting is not changed, so its picker keeps showing the session's model. A session reports the model and effort of its last step.
- **The plan's limits**, at the top beside the hub's status: the 5-hour limit and the weekly one, each with how much is used and when it resets ("5 h: 19 % · se reinicia 02:10", "Semanal: 56 % · se reinicia lun, 23:00"), as a chip filled as far as it is used, amber at the spending brake's 80 %. Every session sends them with its report and they read them a little apart, so for each limit the highest reading of the current period stands. With no session reporting them, none show.
- **Narsil's level**, at the top before the limits ("⭐ Nivel 5 · 100/500 XP"): the highest any session reports. The level the window reads first is not celebrated.
- **Narsil**, over the map's core, is narsil-pet's: its sprite (`app/renderer/narsil/sprite.js`), acting out the mood of the session shown at her stage, with her animated pose for each state in the light or dark theme (hola, parada, trabajando, necesita, terminado, error; `app/renderer/narsil/etapa<n>/`), her aura, water, bubbles and splashes, the prop of what she does (a magnifier, a page, a laptop, a question mark...), her body's sway and her stage's pace. When she levels up she celebrates it for 6 seconds ("NIVEL 3"), and for 9 when she reaches a new stage ("¡ETAPA 2!"). She is drawn in a shadow root, apart from the page's styles, and only again when her mood, her stage or a celebration changes, so her animations run on; clicks go through her to the map. `tools/port-narsil-sprite.mjs` brings her art and sprite from a narsil-pet checkout again when they change, and takes this repository's own sharper loops where there are any (`assets/narsil/etapa<n>/`): made from 8-second Flow videos (Veo 3.1 Lite, 720p, her picture as the first and last frame) by `tools/narsil-loop.mjs`, which writes the prompt for each pose beside narsil-pet's green sources (`node tools/narsil-loop.mjs prompts <folder>`) and turns each video into a loop of 280 px at 20 frames a second with a soft edge (`node tools/narsil-loop.mjs encode <video> <stage> <pose> <theme>`, with ffmpeg). Stages 1 and 2 have them; the rest still use narsil-pet's small loops.
- **Conversaciones** lists every conversation the hub knows, as narsil-pet does (`app/renderer/conversations.js`): each in the place it got when it first came in, so a change of state or of the session shown moves none; a new one goes last, and the window keeps the order when it opens again. The one shown is framed and marked "aquí". Each row says:
  - its state, in narsil-pet's words and colors: TRABAJANDO (also after an answer that left background tasks running, until a turn ends without any), TE NECESITA (a permission, a question, a report that needs a decision or is blocked, a `wrap_up` question or an app approval), TERMINADA, PARADA or ERROR;
  - its name, and "orquestadora" for the orchestrator. The name is its repository's, also for a conversation in a worktree (`<repository>/.claude/worktrees/<name>` or `<repository>-worktrees/<name>`); when two share a repository, a worktree's also says its folder ("narsil-mastermind · voice-attachments"), and the voice reads it with a comma;
  - how full its context window is, as a bar and a percent, amber from 60 % and red from 85 %, with its tokens on hover ("82k / 200k");
  - how long its prompt cache lasts ("🧊 42 min", then "🧊 fría"), counted from the last request of its last turn: an hour on a plan, five minutes on an API key. A working conversation shows none, since its turn writes the cache again.

  A click shows that conversation in the window. Its arrow opens it in the Claude app with the app's link (`claude://code/continue?session=…`, `app/claude-link.cjs`), only for a well-formed session id. A conversation started before the mod reported its context shows "Contexto: —". Its ✕ asks first, then removes it from the list (`DELETE /sessions/<id>`) and tells another conversation (the orchestrator, else the one shown) to archive it in the Claude app with `archive_session`; with no other conversation open it is only removed from the list. The + beside the title opens a conversation: pick a repository and, if you like, what it is for; it goes the way "abre una conversación en …" does.
- **The session** shown stays put: the window opens on the one that most needs you (an error, then waiting, then working, then the latest) and changes only when you pick another in Conversaciones or by voice. If that session goes, it shows the hub's first and stays on it.
- **Idea and orchestrator mode** bring the window to the conversation that opened them (`/idea`, `project_mode`, `/orquestar`, `orchestrator_mode`): an open window comes to the front on it, a closed one opens on it.
- **Cards** over the map, one per permission or question any session is waiting on: a permission shows its tool and the whole of what it approves, with Permitir and Denegar; a question shows its options and a field for another answer, with Responder once every question has one. Both say "sin límite": the session waits while the window is open.

## The voice

While the window is open, it listens to the default microphone with Windows' own speech recognizer, on this computer, for two words only: **"Narsil"**, which opens a dictation, and **"Confirmo"**, the confirmation word. The recognizer runs in `app/voice/listen.ps1`, ported from narsil-pet: a closed list of the two words plus everyday words that give ordinary talk somewhere else to land, in Spanish when Windows has Spanish speech recognition. It works whichever window is in front. Approving never depends on the cloud.

- **Muting the microphone.** The crossed-out microphone beside the microphone button stops the ear itself (`app/voice/muted.cjs`, `voice:mute`): the microphone closes, a dictation going on is dropped, and nothing is heard (no "Narsil", no "Confirmo", no reply) until it is pressed again; the microphone button shows "Micrófono silenciado" meanwhile. An ask is then read with where to answer it ("El micrófono está silenciado: apruébalo en su tarjeta.") and left to its card. It stays muted across restarts, kept in the app's own folder (`microphone.json`), so a window that opens muted never opens the microphone. The speaker button is apart: it mutes what the window reads aloud.
- **Dictating.** "Narsil", or the microphone button, opens a dictation. "Narsil" counts only as a word said on purpose: on its own (a burst of voice of 3 seconds at most, after a silence of at least 0.6 seconds, heard within 3 seconds of its end) and not rejected by the recognizer (High, Medium or Low), so talk from a video or people nearby does not open one. That is looser than "Confirmo" (2 seconds, High or Medium for an approval), since "Narsil" only opens a dictation and was hard to say right. From then the microphone's audio goes to Gemini Live, which transcribes it in the ear's language (Spanish as Latin American Spanish, `es-419`), so a short phrase is not taken for another language; the words show under the chat as they come. About 2 seconds of silence after you speak ends it, or 4 seconds when your words so far hang (they end in a joining word, an article or a preposition such as "que", "y", "el" or "para", or in a comma), so a pause to think ("Quiero que…") does not cut you off. Then the text goes to the session shown, as the chat box sends it. Ten seconds with no speech drops it, and a minute is the longest. The button, amber while it dictates, ends it at once. You hear the microphone: two rising notes as it opens (the first 0.3 seconds after are left out, so the chime is neither sent nor taken for your voice), two falling ones as it closes, and two low ones when a dictation fails (nothing heard, Gemini unreachable or with nothing understood); the speaker button mutes them with the voice. Microphone audio leaves the computer only during a dictation; what the window reads aloud (below) goes to Fish Audio as text, unless the speaker is muted.
- **Heard.** When the session shown takes a message you dictated (its turn starts on it), the window says "Recibido, arranco.", also under the chat. Dictated while that session works or waits on you, the message waits in the hub and the window says "En cola, lo tomo al terminar." at once, then "Recibido, arranco." when the session takes it. Muted, it only shows them.
- **Changing session.** A dictation that asks for a session's conversation shows that session instead of being sent: "ve a la conversación narsil-pet", "cambia a la conversación orquestadora", "cambiar la conversación de Narsil Mastermind", "cambia de conversación a pet". Without "conversación" it is a message, so one that starts with "ve a" and holds a session name is still sent. The name is matched without capitals or accents against the session's title, its folder, and for a worktree the repository it belongs to ("anduril" finds a session in `anduril-bot\.claude\worktrees\…`). It is looked for as a whole name first, which wins over longer ones that hold it; then inside a name ("ve a la conversación pet", "master mind"); then word by word as Gemini may write it, cut short or a letter or two off ("robo" for robot, "Narciss" for Narsil), every word in one session and, failing that, any of them. The window says where it went ("Ahora veo pet."), also under the chat, then reads that session's last answer, so you know where it stands (a report as a report; "Todavía no tiene respuestas." when it has none). Picking a session in Conversaciones reads it too. A name that fits several sessions is read with them numbered and what each is doing, and "la dos" (half a minute at most) picks one; more than six asks for more of the name. A dictation that names no session ("ve a la conversación de ayer y resúmela") is a message, sent as usual. While a question waits for its spoken answer, a dictation answers it first.
- **The question a session leaves you.** When a session ends its turn with a question and reply buttons (the app's `wrap_up`), the mod sends them with its report and the window shows them above the chat box. Touching a button sends its text to the session, as the box does; so does a dictation that says a reply (case, accents and punctuation aside) or its place ("la primera", "opción dos"), sent as the button writes it. Anything else you say goes as you said it. The app's own actions (commit, create a pull request, verify) only run in the app, so the window leaves them out. The question clears with your next message.
- **Replying.** Once the window has read aloud the answer to a message you dictated to the session it shows, it opens a dictation by itself, so you can reply without saying "Narsil". Five seconds with no speech closes it with nothing sent ("No respondiste: cerré el micrófono."). It also opens after an answer that leaves you a question with reply buttons (below), however you wrote. It does not open after the answer to a message you typed (in the window or in Claude) otherwise, while the voice is muted, while an ask waits for "Confirmo" or for its answer, or when the window cannot dictate (no key, the ear not listening).
- **Opening a conversation.** "Abre una conversación en anduril" (or "crea una conversación nueva en el repositorio narsil-pet") opens a new, independent conversation in that repository instead of being sent. "… para arreglar el login" after the name is its first message; without it the new conversation waits for you. The repositories are the folders with a `.git` in the projects folder (the one that holds this repository, or `MASTERMIND_PROJECTS_DIR`), listed by `app/repos.cjs` and added to the dictation's vocabulary; the name is matched as in changing session. The window opens it as the Claude app's own draft (`claude://code/new` with the folder and the first message; `app/claude-link.cjs`, only for a repository of that list), and it is sent in Claude. It needs no other conversation, so a busy one or Remote Control does not stop it (Remote Control refuses one conversation starting another in another folder, or on an order that is not your own message). With a first message the window asks "Abrí una conversación en anduril en la app de Claude. ¿La envío? Di «Confirmo», o envíala tú.": within two minutes a «Confirmo» heard on its own, or dictated after «Narsil» («Narsil, confirmo», «envíala»), is not sent to the conversation shown: it brings Claude's window to the front and presses Enter there, in the draft it shows, only once the window in front is Claude's (`app/claude-send.ps1`; otherwise "No pude traer la app de Claude al frente: envía tú la conversación en anduril."). The Claude app asks your permission before it opens a draft from a link, every time: approve it with a click there, then say «Confirmo». Without a first message it says "… escribe para qué es y envíala.", since an empty draft is not sent. Once a new session reports from that folder or a worktree of it (five minutes at most) it shows it: "Ya estás en anduril." A name that fits no repository, or several, is said back ("No encuentro el repositorio zelda.").
- **Opening a pull request.** "Abre el PR 59" (or "ábreme el pull request número 59") opens that pull request in the default browser when it is one of the open pull requests Plan lists for the shown conversation's repository; otherwise the window says it does not see it open there.
- **Scheduling a cloud task.** "Programa una tarea en backendTemplate para revisar las dependencias cada lunes a las 9" (or "crea una tarea programada en la nube en …", "prográmame una tarea en …") asks for a cloud scheduled task in that repository instead of being sent; "crea una tarea en anduril" alone stays a message, since it is an Anduril to-do. The repository is matched as in opening a conversation. The window cannot reach the cloud tasks itself, so it tells the orchestrator, else the session it shows, to read the repository's GitHub remote, check with `RemoteTrigger` that no task already does it, ask you one question when what or when is unclear, and then create it with `RemoteTrigger`, answering with its name, next run in local time and link. The window says "Programando una tarea en backendTemplate."; without "para …" it says "Dime qué debe hacer la tarea en backendTemplate y cuándo."
- **Attaching by voice.** A dictation can attach instead of being sent, as the clip does (see Attachments), to go with your next message:
  - **A screenshot.** "Agrega un pantallazo de Chrome" (or "toma una captura de pantalla de la ventana de Spotify", "saca un screenshot de la pantalla 2") takes a picture of that window, found by its title as Alt+Tab shows it, or of that screen; with no name ("toma un pantallazo"), or "toda la pantalla", the first screen. The window takes it with Electron's `desktopCapturer` (`app/capture.cjs`), at most 3840 by 2400 pixels for a screen and 1920 by 1200 for a window (taking one draws every open window at that size), and saves it as a PNG named after it ("pantallazo Google Chrome.png"). Its own window is left out unless you say "Mastermind". A minimized window has no picture: the window says to open it first. "Agrega una captura de errores" alone stays a message: a bare "captura" counts only after "toma", "saca" or "haz". So does a name with joining words ("agrega un pantallazo de error en el readme"), which asks Claude for something.
  - **A file.** "Agrega el archivo informe que está en Descargas" (or "adjunta el documento presupuesto del escritorio", "adjunta el archivo login del repositorio") finds the file by its name (`app/find-file.cjs`): every word said starts a word of its name, accents and case aside, or a long word is a letter off. It looks in the folder said (Descargas, Escritorio, Documentos, Imágenes, two levels down; or the shown session's repository, five levels down, only when the hub knows a session in that folder, without `node_modules`, build output or hidden folders); "adjunta el archivo …" with no folder looks in all of them. "Agrega", "añade" and "manda" also ask Claude to add a file to the code, so with them a folder of yours must be named, else it is a message. A name that starts with "de", "para" or "con" ("agrega una imagen de fondo en el escritorio") describes a file to make, so it is a message too. "Oye" and "por favor" around a request are left out. Hidden files (`.env` and the like), keys and their stores (`.pem`, `.key`, `.keystore`, `.tfvars`, `id_rsa`…), `hub.json`, and files whose name says key, token, password, credential or secret are never found.

  One fit is attached and said ("Adjunté Informe.pdf. Va con tu próximo mensaje."). Two to six are read numbered, newest first, with where each is, and "la dos" (a minute at most, its reading included) picks one; more ask for more of the name. The page never sends a file's path or a window to take: the main process offers the choices by id and takes only one of those. A message already holding 10 files takes no more, not even the pick of a choice or a picture that arrives once it filled.
- **Approvals of the Claude app.** Some of the app's own tools ask for your click on a card of the app before they run: starting a session in another folder (`start_session`), showing another session, following a pull request, changing folder or permission mode. Hooks cannot see or answer those cards, so they are never approved by voice. When the main conversation's call to one of them has not answered after 2 seconds, the mod reports what it waits for, until the call returns. Warnings says it ("narsil-mastermind espera que apruebes en la app de Claude: iniciar una sesión en narsil-check.") and the window reads it aloud, and the window brings Claude to the front (`app/claude-front.ps1`) so one click approves it. While it waits, a message for that session stays in the chat box instead of being queued behind the card, and "Confirmo" says the approval is a click in Claude.
- **Other sessions.** While you look at one session, the window tells you in a few words when another finishes ("pet terminó.") or fails ("pet tiene un error."), so you know to switch. One that waits on a permission, a question or a decision, or is blocked, is read from Warnings ("pet espera una decisión."), and one that finished with a decision or blocked is said only there. What the sessions were when the window opened is not news.
- **"Mientras no estabas…"** When you come back to the computer (after 15 minutes without using it, a lock or a sleep, watched in `app/presence.cjs`) or open the window, a card over the map says what changed in the sessions since you left, and the window reads it aloud. It comes from plain templates (`app/renderer/briefing.js`), no model, in this order: what waits on you, the sessions that finished, left the hub, failed or opened, the pull requests whose CI fails, the ones whose CI passed and wait for your review, and then the limits. While you are here the window notes the sessions every minute (the last note kept across restarts) and compares with the note of when you left. When nothing changed there is no card: the limits alone are no news. "Entendido" closes it.
- **"Confirmo"** shows under the chat when heard outside a dictation, and approves what the window has just read aloud (see Approving by voice). Inside a dictation, "Confirmo" and "Narsil" are just words of it.
- **Reading aloud.** The window reads with one voice of Fish Audio (text to speech), so everything sounds the same. The free model (`s3-pro-free`, fair use) reads first; when it refuses (429 or 402), the paid model (`s3-pro`, about USD 15 per million characters) reads that piece and the next ones for an hour, then the free one is tried again. The note under the chat says when the paid model starts reading and when the free one is back. What it reads:
  - the shown session's new answers, whole, without code blocks, tables, link addresses or long paths;
  - a report (an answer with the report format) with the decision first: who it is and how it is, then `DECISION`, then `SUMMARY`;
  - a new warning (the spending brake, a session waiting on you, failing CI, a branch behind), once.

  "Narsil" in what is read is spelled out (N A R S I L), so the window's own voice does not open a dictation. What is already there when the window opens, or when it switches session, is not read. The speaker button beside the microphone mutes it, and stops what it is reading; it stays muted across restarts. "Narsil", or the microphone, stops the reading and opens a dictation. A permission or question waiting for you is read ahead of everything else.
- **Approving by voice.** While a session waits on you, the window reads the ask aloud, one at a time, oldest first, from any session, and its card says what the voice is doing. The window looks for asks four times a second, apart from the rest of its round, so one is read as soon as it arrives.
  - **A permission** is read as who asks, for which tool, and what it does ("e2e pide permiso para Bash: npm test. ¿Lo apruebas?"). Then "Confirmo" approves it. Denying is on the card.
  - **A question** is read with its options numbered ("Uno: …. Dos: …. Dicta tu respuesta."). Once it is read whole the microphone opens by itself, as for a reply (five seconds of silence close it; then say "Narsil"), and you dictate the answer: a number up to ten ("la dos", "segunda", "décima"), an option's label (its whole words: "push" does not name "Pushear todo"), or anything else as the written answer. For a multiple choice, every option you name counts. The window reads the answer back ("Respondo: …. ¿Lo envío?"), and "Confirmo" sends it. A new dictation before that replaces the answer. While a question waits for its answer, a dictation goes to it, not to the session. An answer dictated just after its question closed (up to 20 seconds after it was answered elsewhere, or a session of an earlier version stopped waiting) goes nowhere, and the window says "Esa pregunta ya se cerró: no envié tu respuesta."
  - **Background audio approves nothing.** "Confirmo" counts only for the ask just read, once its reading ended plus a second (so the window's own voice through the speakers does not count), while the session still waits, only when the recognizer is sure of it (High or Medium), and only as a word on its own: a short burst of voice (2 seconds at most) after a silence (at least 0.6 seconds), as you say it on purpose. Any other "Confirmo", such as one inside talk from a video or people nearby, is background. The window cannot tell your voice from another's: a lone, clear "Confirmo" from a speaker in the room still counts. The ear also hears the window, so a reading never says the two words: an ask that holds "Confirmo" is left to its card, "Narsil" is spelled out (N A R S I L) and left out of session names, and the rest of the reading waits while an ask waits for "Confirmo" or for its answer.
  - **What is not read is not approved by voice.** It stays on the card when the voice is muted, the Fish Audio key is missing or Fish Audio fails, when a permission's detail is over 400 characters, when an ask or a dictated answer holds "Confirmo", when an ask changes while it is read, when an ask has several questions, or when too little time is left to read it (8 seconds for a permission, 15 for a question).
- **The keys.** Dictation needs a Gemini API key: set `GEMINI_API_KEY`, or put the key on the first line of `gemini-key.txt` in the hub's folder (`MASTERMIND_STATE_DIR`, by default `%LOCALAPPDATA%\narsil-mastermind`). Reading aloud needs a Fish Audio API key (fish.audio, API keys): set `FISH_API_KEY`, or put it on the first line of `fish-key.txt` in the same folder. The voice is one of Fish Audio's library, by the id in its address (`fish.audio/m/<id>`, 32 characters): set `MASTERMIND_TTS_VOICE`, or put it on the first line of `fish-voice.txt`; without one, Fish Audio picks its own. They are read each time, so adding them needs no restart. Only the window's main process reads the keys and sends each to its own service only (never following a redirect); the page never holds them. Without the Gemini key, "Narsil" says it is missing and nothing is sent; without the Fish Audio key, the first reading says so and nothing is read.
- **The words a dictation expects.** Each dictation gives Gemini a list of words to write as they are meant (`customVocabulary`): Narsil's own names (Narsil, Mastermind, gentle-ai, Anduril, Confirmo…), software words as they are said in Spanish (mergear, mergeé, pull request, rama, commitear, pushear, deployar…), the folder name of each open session, and your own words: one word or phrase a line in `vocabulary.txt`, in the same folder as the keys (`#` starts a comment). It is read on every dictation, so a new word needs no restart. Gemini takes up to 1,000 and works best with about 100; the built-in list stays under 100.
- **Without a recognizer.** Outside Windows, or without a speech recognition language installed (Settings, Time & language, Speech), the button says why and stays off.

The page reaches the voice through four more calls of the preload (`voice.state`, `voice.dictate`, `voice.listen`, and `voice.say`, which takes a piece of text up to 4000 characters, at most two at once, and gives back its audio), answered only for its own page. Checks can change it:

| Variable | Default | What it does |
| --- | --- | --- |
| `MASTERMIND_VOICE` | on | `off` leaves the ear off. |
| `MASTERMIND_VOICE_LANG` | Spanish, else Windows' language | The recognition language, such as `es-MX`. One Windows does not have leaves the ear off, and the button says so; it never falls back to another. |
| `MASTERMIND_VOICE_LOG` | none | A file where the ear traces what it hears. |
| `MASTERMIND_VOICE_SCRIPT` | `app/voice/listen.ps1` | Another listener script in its place. |
| `MASTERMIND_GEMINI_MODEL` | `gemini-3.5-transcribe-live` | The Gemini Live model for dictations. |
| `MASTERMIND_DICTATION_LANG` | the ear's language | The language Gemini transcribes dictations in, such as `es-419` or `en-US`; `auto` lets Gemini guess. |
| `MASTERMIND_GEMINI_ENDPOINT` | Google's | A stand-in on this computer: only `ws://127.0.0.1:<port>` or `ws://localhost:<port>` is taken. |
| `MASTERMIND_TTS_VOICE` | `fish-voice.txt`, else Fish Audio's own | The Fish Audio voice, by its 32-character id. |
| `MASTERMIND_TTS_ENDPOINT` | Fish Audio's | A stand-in on this computer: only `http://127.0.0.1:<port>` or `http://localhost:<port>` is taken. |

## Development

```
claude plugin validate .
claude plugin test .
node --test --test-timeout=8000 hub/server.test.mjs
node --test --test-timeout=8000 app/test/*.test.mjs
```

To open the window, install Electron once and start it (if npm leaves Electron's binary out, `node node_modules/electron/install.js` fetches it):

```
cd app
npm install
npm start
```

## Credits

Narsil herself, her art, sprite, moods and levels, comes from narsil-pet, by the same author. The mind map, its classification and its drawing come from narsil-check, by the same author, who ports them here under MIT. narsil-check's map is itself a port of [lot-map](https://github.com/alexeyw/lot-map), MIT, Copyright (c) 2026 Aleksei Volodin; its notice is in `hooks/map/LICENSE-lot-map.txt` and `app/renderer/map/LICENSE-lot-map.txt`, and the files that carry its code say so in their headers.

The project facilitator (its tools, `/idea`, the record in `docs/project/` and the panels' dashboard) comes from narsil-idea, also by the same author, who ports it here under MIT.

The orchestrator's rules, its brief template and its report format come from narsil-boss, also by the same author.

The voice's listener (the recognizer with its closed list of words and the microphone reader) comes from narsil-pet, also by the same author, who ports it here under MIT.

## License

[MIT](LICENSE).
