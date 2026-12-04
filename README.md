# Narsil Mastermind

A voice assistant for Claude Code, for one person on Windows. From one window it orchestrates sessions across repositories (the rules of narsil-boss), facilitates projects (the actions of narsil-idea), and approves permissions and answers Claude's questions by voice. All the work still happens in Claude Code, on the Claude subscription.

It is at its fourth step: the hub, the mod and the window work; the voice comes next. The project record, with the brief, ideas and plan, is in `docs/project/PROJECT.md`.

## Install

In Claude Code, on Windows, with Node.js installed:

```
/plugin install narsil-mastermind --marketplace davshn/narsil-mastermind
```

## Layout

| Part | Where | What it does |
| --- | --- | --- |
| The mod | `.claude-plugin/`, `hooks/` | Runs inside each Claude Code session: starts the hub, reports the session and its tool calls, waits for your voice on permissions and questions while the window is open, and submits the prompts you dictate. |
| The hub | `hub/server.mjs`, `hub/registry.mjs` | One local server per computer, on `127.0.0.1` only, that the mods report to and the window reads from: sessions, work-map events, and permissions and questions waiting for a reply. |
| The window | `app/` | The Electron app: the live mind map of a session at the centre, the project panels around it, the chat below, and a card for every permission or question waiting for you. |

## The mod

Every session with the mod does this on its own:

- **Starts the hub.** When the hub is not up, the session starts it hidden through PowerShell's `Start-Process`, so it outlives the session. The token is made once and kept in the mod's store, so every session sends the same one.
- **Reports the session** every 5 seconds and at each turn's start and end: `working` during a turn, then `done`, `error` or `idle`, and `waiting` while it waits for you. A subagent's turn does not count.
- **Feeds the mind map.** Each tool call, turn, model step, hook check, typed skill and compaction becomes an operation on the session's map board (`begin`, `finish`, `background`, `settle`, `skill`, `clear-faults`, `agent-done`, `turn-end`, `reset`), sent to the hub one at a time so they arrive in order. The classification, ported from narsil-check, runs inside the session: the hub gets a station and a short label (a file's name, the description Claude gave a command or an agent, a web address's host), never a command, a file's contents, a search pattern or a query; an MCP tool shows its name only.
- **Feeds the chat** with your messages (not task notifications) and Claude's answers (not interrupted ones).
- **Permissions.** When Claude Code is about to ask for a permission and the window is open, the session waits up to 30 seconds for your yes or no, by a click on the window's card now and by voice from step 7; then the usual prompt shows for you to click. With the window closed, the usual prompt shows at once. Only a plain yes or no counts: a hub that is down, slow or answers anything else leaves it to the usual prompt.
- **Questions.** Claude's questions (AskUserQuestion) follow the same rule; a reply counts only when it answers every question.
- **Dictated prompts.** While the session is idle, it takes the prompts queued for it in the hub and submits them in order, as if you had typed them. During a turn they wait in the hub.

`/mastermind` says whether the hub is up.

## The hub

Whoever starts the hub sets its environment:

| Variable | Default | What it is |
| --- | --- | --- |
| `MASTERMIND_PORT` | `47290` | The port, on `127.0.0.1`. `0` takes a free one. The hub prints `listening <port>` once it is up. |
| `MASTERMIND_TOKEN` | none | The token every request but `/health` must send as `x-mastermind-token`. Without it the hub refuses them all, since an open hub would let any local program approve a permission. |
| `MASTERMIND_IDLE_MS` | `60000` | The hub quits after this long without an authorized request. |
| `MASTERMIND_WINDOW_MS` | `10000` | The window counts as open this long after its last beat. |
| `MASTERMIND_STATE_DIR` | `%LOCALAPPDATA%
arsil-mastermind` | Where the hub leaves `hub.json`, `{ port, token, pid }`, for the window. It writes the file once it listens with a token (to a temporary file, then renamed) and removes it at exit while the pid in it is its own. The folder is the user's, so only they, and what runs as them, can read the token. |

Only requests addressed to `127.0.0.1:<port>` or `localhost:<port>` are answered, against DNS rebinding. A body over 1 MB is refused with `413`. When the port is taken, a second hub exits quietly: one hub per computer.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /health` | | `{ "name": "narsil-mastermind-hub", "ok": true }`, without a token. |
| `POST /sessions` | `{ sessionId, cwd, title, status }` | `204`. A session reports itself; a later report replaces it. `sessionId` is `local_` and up to 64 letters, digits or dashes; `status` is `error`, `waiting`, `working`, `done` or `idle`. |
| `GET /sessions` | | The sessions, errors first, then those waiting for you, then those working. A session silent for an hour is dropped. |
| `POST /sessions/<id>/events` | `{ kind, ... }` | `{ seq }`. A map operation. The hub keeps only the board's fields, each checked and dropped when malformed: `tool`, `id`, `station` (one of the ten stations), `label`, `from`, `status`, `agentId`, `task`, `mark`, `uncounted`, `model`, `step`, `context`. `400` for a malformed id, `404` for a session the hub does not know. |
| `GET /events?since=<seq>` | | The events after `seq`, oldest first, each with its `seq`, `sessionId` and `at` (the newest 500 are kept). |
| `POST /sessions/<id>/chat` | `{ from: "you" | "claude", text }` | `204`. A chat entry; `text` up to 100,000 characters. |
| `GET /sessions/<id>/chat` | | The newest 50 entries, oldest first, as `[{ from, text, at }]`. |
| `POST /sessions/<id>/prompts` | `{ text }` | `204`. Queues a dictated prompt for the session; `400` without text or for a malformed id, `404` for a session the hub does not know. |
| `GET /sessions/<id>/prompts` | | The queued prompts, oldest first, as `[{ text }]`; reading them empties the queue. |
| `POST /window` | | `204`. The window's beat. |
| `GET /window` | | `{ open }`: whether the window beat within `MASTERMIND_WINDOW_MS`. The mods wait for a voice reply only while it is open. |
| `POST /asks` | `{ sessionId, kind: "permission", tool, summary }` or `{ sessionId, kind: "question", questions }` | `201 { id }`. Opens an ask that waits for a reply. |
| `GET /asks` | | The asks still waiting. |
| `GET /asks/<id>?wait=<ms>` | | `{ status: "pending" }`, `{ status: "answered", reply }` or `{ status: "withdrawn" }`. With `wait`, it answers as soon as the ask settles, or after `wait` ms (at most 30 s). |
| `POST /asks/<id>/reply` | `{ decision: "allow" \| "deny", reason }` for a permission, `{ answers }` for a question | `204`; `409` once already answered. |
| `DELETE /asks/<id>` | | `204`. The mod withdraws an ask it no longer waits for; its waiting readers get `withdrawn`. |
| `POST /quit` | | `204`, then the hub stops. |

## The window

`app/` is an Electron app. The page runs sandboxed, with context isolation and no Node; it reaches the hub only through six calls the preload gives it (`sessions`, `events`, `chat`, `asks`, `prompt`, `reply`), which the main process answers only for its own page and checks before passing on: a reply is exactly an allow, a deny with an optional reason, or text answers. The main process reads `hub.json` on every request, and sends the token to a new port only after it answered `/health` as the hub. The page never holds the token. While the window is open it beats every 3 seconds, so the sessions wait for its replies.

- **The mind map**, at the centre, is narsil-check's: a station per kind of work, pulses, faults, subagents, background tasks, the model and its step, the context ring, and baby Narsil at the core, awake while work runs. The window applies the operations the mod sends, one board per session.
- **The panels** Files, Ideas and Concepto on the left, Brief above the map, Plan, Warnings and Next steps on the right. They show empty states until step 5 fills them from the project facilitator.
- **The chat**, below the map, shows the chosen session's messages; its box queues a prompt for that session, which takes it when idle. The microphone waits for step 7.
- **The session** shown is the one that most needs you (an error, then waiting, then working, then the latest), or the one picked in the selector.
- **Cards** over the map, one per permission or question any session is waiting on: a permission shows its tool and the whole of what it approves, with Permitir and Denegar; a question shows its options and a field for another answer, with Responder once every question has one. Each counts down the session's 30 seconds, after which the usual prompt shows in Claude Code.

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

The mind map, its classification, its drawing and baby Narsil come from narsil-check, by the same author, who ports them here under MIT. narsil-check's map is itself a port of [lot-map](https://github.com/alexeyw/lot-map), MIT, Copyright (c) 2026 Aleksei Volodin; its notice is in `hooks/map/LICENSE-lot-map.txt` and `app/renderer/map/LICENSE-lot-map.txt`, and the files that carry its code say so in their headers.

## License

[MIT](LICENSE).
