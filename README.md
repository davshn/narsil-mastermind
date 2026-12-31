# Narsil Mastermind

<p align="center">
  <img src="assets/narsil/etapa1/hola-claro.webp" width="150" alt="Narsil says hello (light mode)">
  <img src="assets/narsil/etapa1/hola-oscuro.webp" width="150" alt="Narsil says hello (dark mode)">
</p>

> **Narsil Workshop · [narsil.davshn.tech](https://narsil.davshn.tech)**
>
> A free workshop, in English, Spanish, Italian, French, and Brazilian Portuguese, that teaches step by step how to build Claude Code mods like [Narsil](https://github.com/davshn/narsil-pet) and [Narsil Check](https://github.com/davshn/narsil-check). No sign-up, no analytics, and it never asks for tokens or keys.

Narsil Mastermind is a voice assistant for Claude Code. One window on your desktop shows every Claude Code session at once, with a live mind map of what each one is doing, its chat, its plan and its warnings. You talk to it: say "Narsil" and dictate a message, hear the answers read aloud, and approve permissions or answer Claude's questions by voice, without going back to the keyboard. With the camera on, your hands can stop the reading, open a dictation, mute everything, switch conversations or zoom the screen.

It also carries two ways of working: a **project facilitator**, which shapes an idea with you into a brief, ideas, a plan and next steps, and an **orchestrator**, which directs work across all your repositories from one conversation. All the work still happens in Claude Code, on your Claude subscription.

Narsil, the chibi sea serpent of [narsil-pet](https://github.com/davshn/narsil-pet), lives at the centre of the window: she acts out what Claude is doing, levels up with your work, and is the name you call to talk.

It is an **open source** Claude Code mod, released under the [MIT](#license) license.

> **Language note:** Narsil Mastermind's interface, voice and commands are in Spanish. This README keeps those labels as they appear on screen, with their English meaning next to them.

## Contents

- [Features](#features)
- [Installation](#installation)
- [Commands](#commands)
- [Voice commands](#voice-commands)
- [Gestures](#gestures)
- [Configuration](#configuration)
- [Supported systems](#supported-systems)
- [Other Narsil mods](#other-narsil-mods)
- [Under the hood](#under-the-hood)
- [Development](#development)
- [Credits](#credits)
- [License](#license)

## Features

### Every session in one window
The window opens on its own when a conversation of the Claude desktop app starts, maximized on the screen it was last on while that screen is connected, else on the screen where Claude is. **Conversaciones** (*conversations*) lists every session with its state in narsil-pet's words and colors: **TRABAJANDO** (*working*), **TE NECESITA** (*needs you*), **TERMINADA** (*done*), **PARADA** (*idle*) or **ERROR**, its name (its repository's, and its worktree's when two share one), how full its context window is, and how long its prompt cache stays warm ("🧊 42 min"). A click shows that conversation; its arrow opens it in the Claude app; its ✕ removes it and archives it there; the + opens a new conversation in a repository you pick.

The session shown stays put: it changes only when you pick another. While you write or dictate a message, nothing changes it, so the message goes where you meant it.

### The live mind map
At the top of the centre, narsil-check's mind map draws what the shown session does as it happens: a station for each kind of work (reading, searching, editing, running commands, the web, agents...), pulses for each tool call, faults when one fails, subagents and background tasks, the model and its step, and a ring for the context. Only a short label leaves each session (a file's name, the description Claude gave a command), never a command, a file's contents or a query.

Narsil floats at the core, in her pose for the session's mood and her current stage. While the window speaks, the core pulses with the voice and an equalizer rises around it. A click on her opens the **model and effort** panel, to switch the session to Opus, Sonnet, Haiku, Fable or Mythos and pick its effort, from its next answer on.

### The chat
Below the map, the shown session's chat: your messages and Claude's answers drawn as Markdown, with a button to copy a message or a code block. While Claude writes, its reply shows live in a last dim bubble. The box sends a message to that session, entering a running turn after the step in progress, as a message typed mid-turn in the app does; messages still waiting show as "En cola" (*queued*), to edit or cancel. A slash at the start lists the session's slash commands, which run in the session. After each turn a suggested next message shows dim in the box (Tab takes it). A red square stops the turn, and a play button resumes it. Files dropped, pasted or picked with the clip go with your next message.

### Talk to Claude by voice
Say **"Narsil"**, or press the microphone, and dictate: the window transcribes your words with Gemini Live as you speak and sends them to the shown session when you stop. A short pause to think does not cut you off. You hear a rising chime as it opens and a falling one as it closes, and the window confirms "Recibido, arranco." (*got it, starting*) when the session takes it. After it reads you the answer, the microphone opens again by itself, so you can reply without saying "Narsil".

"Narsil" is heard by Windows' own speech recognizer, on your computer, and only counts as a word said on purpose and heard clearly enough, so talk from a video, the TV or people nearby does not open a dictation. Microphone audio leaves the computer only during a dictation. A muted microphone stays muted across restarts and hears nothing at all.

### Narsil reads to you
The window reads aloud, with one Fish Audio voice:

- each new answer of the shown session, as a short spoken summary written by Haiku, without code or file paths;
- a report with its decision first;
- a new warning, once;
- when another session finishes or fails ("pet terminó.", *pet finished*);
- every permission or question waiting for you, ahead of everything else.

Saying "Narsil" over the reading stops it and opens a dictation. The speaker button mutes the voice.

### Approve and answer by voice
While the window is open, a session that needs a permission or asks a question waits for you as long as it takes, with a card on the map. The window reads it aloud: for a permission, who asks, for which tool and what it does, and **"Confirmo"** (*I confirm*) approves it; for a question, its options numbered, and you dictate the answer ("la dos", an option's name, or your own words), which the window reads back before "Confirmo" sends it.

Only a clear, lone "Confirmo" said just after the reading counts, so background audio approves nothing. Anything the window could not read stays on its card, to click. With the window closed, Claude asks as usual.

### Hands-free with the camera
The **Cámara** button turns on the camera, and MediaPipe reads your hands and face right on your computer: no picture ever leaves it. One hand's gestures stop the reading, open a dictation, mute and unmute the microphone and the voice, switch conversations with a swipe, or point at a panel to enlarge it; an L on each hand zooms Windows' Magnifier in any program (see [Gestures](#gestures)). No gesture ever approves a permission or answers a question.

The camera also tells whether you are at the computer: a face or a hand in front of it means you are here.

### "Mientras no estabas…"
When you come back to the computer (after 15 minutes away, a lock or a sleep, or, with the camera on, 30 seconds with nobody in front of it), a card says what changed while you were away (*while you were gone*), and the window reads it aloud: what waits for you, the sessions that finished, failed or opened, the pull requests whose CI fails or that wait for your review, and your usage limits. While you are away, the window reads nothing aloud.

### Warnings, Plan and limits
- **Warnings** covers every session first, most urgent first: the spending brake for a plan limit at 80 %, a session waiting on you, failing checks, a branch behind its default branch. Then "Para revisar" (*to check*), the warnings Claude keeps for the shown conversation, and "Vulnerabilidades", the known vulnerabilities of its packages, from OSV.dev, as narsil-check finds them in a dozen ecosystems.
- **Plan** shows the shown conversation's task list with who runs each step, or its repository's open pull requests when it has none.
- The top bar shows the **5-hour and weekly limits**, Narsil's **level**, and the hub's live **telemetry**: how many sessions work, wait or failed.
- When a session waits for a click on one of the Claude app's own cards (starting a session in another folder, say), the window says so and brings Claude to the front.

### Projects
The project facilitator, from narsil-idea, shapes an idea with you one question at a time, in four stages: the brief, the ideas (proposed, collected, then chosen or discarded), a plan of ordered steps, and the next steps. The **Brief** and **Ideas** panels show it live, and the record lives in `docs/project/` of the session's folder. A message that opens with a new idea ("Tengo una idea…", *I have an idea*) starts it by itself. Closing it sends the next steps, the plan and the chosen ideas to Anduril's to-do list as tasks of the project.

### The orchestrator
From one conversation, `/orquestar` directs work across every repository in your projects folder: the conversation does each task itself, in that repository's own worktree, and starts subagents only for independent pieces of an approved plan. It follows a working agreement where you approve every plan, and nothing is pushed, opened as a pull request or merged without you. It watches your plan's limits and brakes the spending at 80 %.

### Ideas for your approval
Every session can propose the ideas, corrections and follow-ups it notices outside its task. They wait in the **Ideas** panel under "Por aprobar" (*to approve*): ✓ saves one to Anduril's to-do list under the project, ✗ discards it. Every session also keeps a short list of warnings for you in **Warnings**.

### Open conversations, pull requests and cloud tasks by voice
- "Abre una conversación en anduril para arreglar el login" (*open a conversation in anduril to fix the login*) opens a new conversation in that repository in the Claude app, with that first message written; "Confirmo" sends it.
- "Abre el PR 59" (*open PR 59*) opens that pull request of the shown repository in your browser.
- "Programa una tarea en backendTemplate para revisar las dependencias cada lunes a las 9" (*schedule a task...*) opens a conversation that creates that cloud scheduled task.
- "Ve a la conversación pet" (*go to the pet conversation*) shows that session and reads its last answer.
- "Llama a Claude" (*call Claude*), "llámame" or "abre la llamada" opens the shown conversation in the Claude app and clicks its **Talk to Claude** button, to start the app's own voice call there. Claude's window does not show Windows its buttons, so you mark this one once: rest the mouse on it and say "el botón de llamada está aquí". A call clicks there only when Claude's window is in front at the same size, the conversation is not waiting on a permission or a question, and the screen at that spot still looks as it did when you marked it; otherwise it clicks nothing and says why. The patch of screen it compares is kept in the window's own folder and never leaves your computer. Once the call opens, Mastermind comes back to the front, with the call going on in Claude behind it, mutes its microphone and its voice, so the call hears neither, says so in writing only, and ignores the index pointing up; a thumb up turns both back on. Meanwhile the voice band at the map's core moves with Claude's voice as it does with Narsil's, from the Claude app's level on Windows' volume meter, never its sound.

### Attach files and screenshots by voice
- "Toma un pantallazo de Chrome" (*take a screenshot of Chrome*) attaches a picture of that window, or of a screen.
- "Adjunta el archivo informe que está en Descargas" (*attach the report file in Downloads*) finds that file by its name in Descargas, Escritorio, Documentos, Imágenes or the session's repository, and attaches it; with several, it reads them numbered for you to pick. Keys, secrets and hidden files are never found.

### Tools in the top bar
- **Navegador** (*browser*): a browser over the map, with its own cookies, that grants no permission and downloads nothing.
- **Terminal**: PowerShell over the map, in the shown conversation's folder.
- **Archivos** (*files*): the files the shown conversation wrote or sent you, the newest first, with a preview, to show in their folder, save a copy or open.
- **Cámara** (*camera*): the camera's panel, with your hand drawn on the picture and what each gesture reads.
- **Control remoto** and **Auto-fix**: whether Remote Control and Auto-fix are on for the shown conversation, and switches that ask Claude to change them.

### Narsil's levels and moods
Narsil levels up with your work, as narsil-pet counts it: 10 XP for each turn that ends in an answer, 5 for each test run that passes and 3 for each subagent that finishes. Her five stages start at levels 1, 5, 10, 20 and 35, and she celebrates each new level and stage on the map. Her mood follows the shown session: greeting, thinking, talking, reading, searching, writing, running, asking, scared, celebrating, idle or failed.

### Light by day, dark by night
Like every Narsil, the window is light from 6:00 to 18:00 and dark the rest of the day, drawn as a head-up display that lights up when it opens. With Windows asking for less motion, it simply appears.

### Privacy and safety
- The hub that joins the sessions and the window listens only on `127.0.0.1`, needs a token for every request, and only the window's own key can answer a permission or send a message.
- Camera pictures never leave the computer, and microphone audio leaves it only during a dictation.
- No gesture approves anything, and only a deliberate "Confirmo" right after its reading approves by voice.
- A session's own hub files and port are always asked through Claude's own prompt, never by voice.
- The API keys stay in the window's main process, sent only to their own service.

## Installation

You need Windows, [Claude Code](https://claude.com/claude-code) and [Node.js](https://nodejs.org). Inside Claude Code, run:

```
/plugin marketplace add davshn/narsil-mastermind
/plugin install narsil-mastermind@narsil-mastermind
```

To update to the latest version:

```
/plugin marketplace update narsil-mastermind
/plugin update narsil-mastermind@narsil-mastermind
```

The mod starts the window from its own folder, so install the window's packages there once (Electron, node-pty and xterm.js), in its `app` folder:

```
npm install
```

For the voice, add your keys in `%LOCALAPPDATA%\narsil-mastermind` (see [Configuration](#configuration)): a Gemini API key for dictation and a Fish Audio API key for reading aloud. "Narsil" and "Confirmo" need Windows' speech recognition for your language (Settings, Time & language, Speech).

## Commands

| Command | What it does |
| --- | --- |
| `/mastermind` | Says whether the hub is up. |
| `/idea <name>` | Starts a project in this folder and turns the facilitator on. |
| `/idea` | Resumes the folder's project. |
| `/idea imagen` | Asks Claude to make the project's concept image with Gemini. |
| `/idea cerrar` | Leaves the facilitator and sends its tasks to Anduril; it asks for a plan and next steps first. It names any task Anduril did not save, and closing again sends it. |
| `/idea cerrar forzar` | Leaves it even without them. |
| `/idea cerrar sin enviar` | Leaves it without sending anything to Anduril. |
| `/orquestar` | Makes this conversation the orchestrator. |
| `/orquestar salir` | Leaves the orchestrator. |

You can also ask for the facilitator and the orchestrator in your own words, typed or dictated.

## Voice commands

| Say | What it does |
| --- | --- |
| "Narsil" | Opens a dictation; said over a reading, stops it first. |
| "Confirmo" | Approves the permission just read, sends the answer just read back, or sends a new conversation's draft. |
| "Ve a la conversación pet" | Shows that conversation and reads its last answer. |
| "Abre una conversación en anduril (para …)" | Opens a new conversation in that repository. |
| "Abre el PR 59" | Opens that pull request in your browser. |
| "Llama a Claude" · "Llámame" · "Abre la llamada" | Starts the Claude app's voice call in the shown conversation, and mutes Mastermind until a thumb up. |
| "El botón de llamada está aquí" | Marks the call button under the mouse, for "Llama a Claude". |
| "Programa una tarea en backendTemplate para …" | Opens a conversation that creates that cloud scheduled task. |
| "Toma un pantallazo de Chrome" | Attaches a screenshot of that window or screen. |
| "Adjunta el archivo informe que está en Descargas" | Attaches that file. |
| "La dos" | Picks the second of the choices just read. |

Anything else you dictate goes to the shown session as a message.

## Gestures

With the camera on, one hand alone:

| Gesture | What it does |
| --- | --- |
| Open palm | Stops the reading aloud; with a panel enlarged, only sets it back. |
| Index pointing up, held a second | Opens a dictation, turning a muted microphone back on first. |
| Thumb down | Mutes the microphone and the voice. |
| Thumb up, held a second | Turns both back on. |
| Victory, held | Points: a ring follows your hand, and a second on a panel enlarges it to the whole window. |
| Swipe right or left | Shows the next or the previous conversation. |
| Fist, held a second | Zooms Windows' Magnifier back to 100 % and closes it. |

With both hands, an **L on each hand** (index and thumb out) zooms Windows' Magnifier around the mouse: stretch them apart to zoom in, bring them together to zoom out. Set the Magnifier's zoom increment to 10 % (Settings, Accessibility, Magnifier) for a gradual zoom.

No gesture approves a permission or answers a question.

## Configuration

The keys and your words go in `%LOCALAPPDATA%\narsil-mastermind`, one per file, on the first line. They are read each time, so adding one needs no restart.

| File | Or variable | What it is |
| --- | --- | --- |
| `gemini-key.txt` | `GEMINI_API_KEY` | The Gemini API key, for dictation. |
| `fish-key.txt` | `FISH_API_KEY` | The Fish Audio API key, for reading aloud. |
| `fish-voice.txt` | `MASTERMIND_TTS_VOICE` | The Fish Audio voice, by the 32-character id in its address (`fish.audio/m/<id>`); without one, Fish Audio picks its own. |
| `vocabulary.txt` | | Your own words for dictation to write as you mean them, one word or phrase a line (`#` starts a comment). |

Reading aloud uses Fish Audio's free model first, and its paid one (about USD 15 per million characters) for an hour when the free one refuses; the note under the chat says when.

The voice's other settings:

| Variable | Default | What it does |
| --- | --- | --- |
| `MASTERMIND_VOICE` | on | `off` leaves the ear off. |
| `MASTERMIND_VOICE_LANG` | Spanish, else Windows' language | The recognition language, such as `es-MX`. One Windows does not have leaves the ear off, and the button says so; it never falls back to another. |
| `MASTERMIND_VOICE_LOG` | none | A file where the ear traces what it hears, and the window what it did with each "Narsil". |
| `MASTERMIND_VOICE_SCRIPT` | `app/voice/listen.ps1` | Another listener script in its place. |
| `MASTERMIND_GEMINI_MODEL` | `gemini-3.5-transcribe-live` | The Gemini Live model for dictations. |
| `MASTERMIND_DICTATION_LANG` | the ear's language | The language Gemini transcribes dictations in, such as `es-419` or `en-US`; `auto` lets Gemini guess. |
| `MASTERMIND_GEMINI_ENDPOINT` | Google's | A stand-in on this computer: only `ws://127.0.0.1:<port>` or `ws://localhost:<port>` is taken. |
| `MASTERMIND_TTS_VOICE` | `fish-voice.txt`, else Fish Audio's own | The Fish Audio voice, by its 32-character id. |
| `MASTERMIND_TTS_ENDPOINT` | Fish Audio's | A stand-in on this computer: only `http://127.0.0.1:<port>` or `http://localhost:<port>` is taken. |

The hub's settings, for whoever starts it:

| Variable | Default | What it is |
| --- | --- | --- |
| `MASTERMIND_PORT` | `47290` | The port, on `127.0.0.1`. `0` takes a free one. The hub prints `listening <port>` once it is up. |
| `MASTERMIND_TOKEN` | none | The token every request but `/health` must send as `x-mastermind-token`, or be signed with. Without it the hub refuses them all, since an open hub would let any local program approve a permission. |
| `MASTERMIND_IDLE_MS` | `60000` | The hub quits after this long without an authorized request. |
| `MASTERMIND_WINDOW_MS` | `10000` | The window counts as open this long after its last beat. |
| `MASTERMIND_STATE_DIR` | `%LOCALAPPDATA%\narsil-mastermind` | Where the hub leaves `hub.json`, `{ port, token, pid }`, for the window. It writes the file once it listens with a token (to a temporary file, then renamed) and removes it at exit while the pid in it is its own. The folder is the user's, so only they, and what runs as them, can read the token. |

## Supported systems

Narsil Mastermind runs on **Windows**: the window, the voice's recognizer, the Magnifier and the screenshots use Windows' own pieces. Its sessions can be any Claude Code conversation on that computer: the desktop app, the terminal or VS Code. A conversation of the desktop app also opens the window by itself.

## Other Narsil mods

Narsil Mastermind is one of a family of Narsil mods, also open source. Each one installs on its own and works alongside the others.

### [Narsil](https://github.com/davshn/narsil-pet)
A chibi sea serpent above the Claude Code prompt that shows at a glance whether Claude is working, waiting for you, done or failing, alerts you, gives you tips about the work in progress, and keeps an eye on context and usage limits.

```
/plugin marketplace add davshn/narsil-pet
/plugin install narsil-pet@narsil
```

### [Narsil Check](https://github.com/davshn/narsil-check)
A side pane that checks the project you are working on: the session environment, which libraries can be upgraded, the known vulnerabilities of the installed packages, and a list of pending tasks.

```
/plugin marketplace add davshn/narsil-check
/plugin install narsil-check@narsil-check
```

### [Narsil Skin](https://github.com/davshn/narsil-skin)
Reskins the Claude desktop app with color themes and animated wallpapers, including one with Narsil swimming in the night sea.

```
/plugin marketplace add davshn/narsil-skin
/plugin install narsil-skin@narsil-skin
```

## Under the hood

| Part | Where | What it does |
| --- | --- | --- |
| The mod | `.claude-plugin/`, `hooks/` | Runs inside each Claude Code session: starts the hub, reports the session, its chat and its tool calls, waits for your voice on permissions and questions while the window is open, submits the prompts you dictate, facilitates projects in `docs/project/`, and orchestrates sessions with the orchestrator's rules. |
| The hub | `hub/server.mjs`, `hub/registry.mjs` | One local server per computer, on `127.0.0.1` only, that the mods report to and the window reads from: sessions, map events, chats, queued prompts, and permissions and questions waiting for a reply. |
| The window | `app/` | The Electron app: the panels, the map, the chat, the cards, the voice (Windows' recognizer for "Narsil" and "Confirmo", Gemini Live for dictation, Fish Audio for reading aloud) and the camera (MediaPipe, on this computer). |

### The mod
Every session with the mod, on its own:

- **Starts the hub** hidden, so it outlives the session. It signs each request with the hub's token and takes an answer only with the hub's proof on it; an answer without it counts as a hub that is down, so permissions and questions go to the usual prompt.
- **Reports the session** every 5 seconds and at each turn's start and end, with what Warnings, Plan, Archivos and the panels show: its limits, its report's status, its branch's checks and open pull requests, its task list, its warnings, its files, its context and cache, its mood and Narsil's XP.
- **Feeds the mind map and the chat.** Each tool call becomes an operation on the session's map board, classified inside the session: the hub gets a station and a short label, never a command, a file's contents, a search pattern or a query. The chat is rebuilt from the conversation's own messages whenever the hub does not know the session.
- **Waits for your voice.** While the window is open, a permission or a question waits for your reply with no time limit; it falls back to the usual prompt when the window closes. Only a plain yes, no or complete answer counts.
- **Submits your prompts** in order, idle at its next beat, or within a second into a running turn, and runs a window message that names one of its slash commands with that command.
- **Lets Claude read the files you attach** without asking, only directly in the attachments folder, and always asks through Claude's own prompt for a call that names the hub's own files or port.
- **Suggests your next message and summarizes each answer** with Haiku, one request each per turn, counted in the session's cost.

### The hub

The window reaches the hub with the token, and with its own key for anything that answers a permission, sends a message or decides an idea; the mods sign their requests instead, and the hub proves its answers. Only requests addressed to `127.0.0.1:<port>` or `localhost:<port>` are answered, against DNS rebinding, and when the port is taken a second hub exits quietly: one hub per computer.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /health` | | `{ "name": "narsil-mastermind-hub", "ok": true, "version", "folder" }`, without a token: `folder` is a hash of the path of the plugin folder the hub runs from (never the path itself), `version` a hash of its `hub/server.mjs` and `hub/registry.mjs` (their text with LF ends). Once a minute each session compares them with the files of its own plugin folder; a hub of that folder running other code (or from before it said its code) is told to `POST /quit` when no ask is pending, and the session's next beat starts the new code. A hub of another folder, such as a worktree tried with `--plugin-dir`, is left alone. |
| `POST /sessions` | `{ sessionId, cwd, title, status, role?, limits?, report?, ci?, branch?, prs?, proposals?, anduril?, steps?, notes?, next?, approval?, context?, cache?, running?, paused?, suggestion?, files? }` | `201` the first time the hub hears of the session, `204` after. A session reports itself; a later report replaces it. `sessionId` is `local_` and up to 64 letters, digits or dashes; `status` is `error`, `waiting`, `working`, `done` or `idle`. The rest is for Warnings, each kept only in its shape and dropped otherwise:<br>- `role`: `orchestrator`.<br>- `limits`: up to 5 `{ kind, percentUsed, resetsAt? }`.<br>- `report`: `plan`, `working`, `needs-decision`, `blocked` or `done`.<br>- `ci`: `{ pr, failing, pending }`, with up to 10 failing names.<br>- `branch`: `{ name, base, behind }`, where `behind` is null when the count is unknown.<br>- `steps`: up to 12 `{ text, status, runner, by? }` for Plan: `status` is `pending`, `in_progress` or `completed`; `runner` is `main`, `session` or `subagent`.<br>- `notes`: up to 10 texts of up to 300 characters, Claude's warnings.<br>- `next`: `{ ask, replies }`, the question the session's last `wrap_up` left you (up to 300 characters) and up to 2 reply buttons (up to 40 characters each), until your next message.<br>- `approval`: up to 200 characters, what the session waits for you to approve in the Claude app ("iniciar una sesión en anduril"), while it waits.<br>- `context`: `{ percent, tokens?, window }`, how full the context window is (a whole percent, 0 to 100).<br>- `cache`: `{ endsAt, minutes }`, when the prompt cache the last request of a finished turn left goes cold (ms since the epoch) and how many minutes it lasts (1 to 1440).<br>- `running`: `true` while a turn of the main conversation runs; a report without it drops a stop the turn did not take.<br>- `paused`: `true` when the last turn was stopped, until the next one starts.<br>- `suggestion`: up to 300 characters, the next prompt suggested for the session.<br>- `files`: up to 100 `{ path, at, via }` for Archivos: `path` up to 1,000 characters, `at` ms since the epoch, `via` `written` or `sent`. |
| `GET /sessions` | | The sessions, errors first, then those waiting for you, then those working. A session silent for an hour is dropped. |
| `POST /sessions/<id>/events` | `{ kind, ... }` | `{ seq }`. A map operation. The hub keeps only the board's fields, each checked and dropped when malformed: `tool`, `id`, `station` (one of the ten stations), `label`, `from`, `status`, `agentId`, `task`, `mark`, `uncounted`, `model`, `step`, `context`. `400` for a malformed id, `404` for a session the hub does not know. |
| `GET /events?since=<seq>` | | The events after `seq`, oldest first, each with its `seq`, `sessionId` and `at` (the newest 2000 are kept). |
| `POST /sessions/<id>/chat` | `{ from: "you" | "claude", text, summarizing? }` | `{ at }`. A chat entry; `text` up to 100,000 characters. `summarizing: true` on an answer marks it as waiting for its spoken summary. |
| `POST /sessions/<id>/chat/spoken` | `{ at, spoken }` | `204`. The spoken summary of the answer sent at `at` (up to 2,000 characters), which ends its wait; an empty one ends it with none. `404` without an answer at that time. |
| `GET /sessions/<id>/chat` | | The newest 200 entries, oldest first, as `[{ from, text, at, summarizing?, spoken?, seeded? }]`. |
| `POST /sessions/<id>/chat/seed` | `{ entries: [{ from, text }] }` | `{ seeded: true }`. The chat rebuilt from the conversation, which replaces what the hub held for the session; entries without a speaker or text are dropped, the newest 200 kept. Each is marked `seeded`, and an answer keeps the spoken summary the hub held for the same text. |
| `POST /sessions/<id>/prompts` | `{ text }` | `204`. Queues a dictated prompt for the session; `400` without text or for a malformed id, `404` for a session the hub does not know, `429` once 50 wait for the session's mod. Needs the window's key. |
| `GET /sessions/<id>/prompts` | | The queued prompts, oldest first, as `[{ id, text }]`; reading them takes them from the queue. With `?slash=keep`, as the mod reads while a turn runs, those that read as a slash command (`/name` then a space or the end) stay queued. |
| `GET /sessions/<id>/queue` | | The queued prompts as `[{ id, text }]`, left in the queue: what the window shows as waiting. |
| `DELETE /sessions/<id>/prompts/<promptId>` | | `204`. Takes a queued prompt back; `404` once the mod took it or for a session the hub does not know, `400` for a malformed id. |
| `POST /sessions/<id>/decisions` | `{ id, approve }` | `204`. Queues the window's approval (`true`) or discard (`false`) of an idea the session proposed; `400` for a malformed id or decision, `404` for a session the hub does not know. |
| `GET /sessions/<id>/decisions` | | The queued decisions, oldest first, as `[{ id, approve }]`; reading them empties the queue. |
| `POST /sessions/<id>/stop` | | `204`. The window's Detener, for the session's mod; `400` for a malformed id, `404` for a session the hub does not know, `409` while it runs no turn. |
| `GET /sessions/<id>/stop` | | `{ stop }`, whether a stop waits; reading it takes it. |
| `POST /archives` | `{ sessionId }` | `204`. The window asks to archive a session in the Claude app; `400` for a malformed id, `429` with 50 waiting. |
| `GET /archives?session=<id>` | | `[{ sessionId }]`, the archives that session's mod takes: its own at once, any other once it waited 15 seconds, unless that session runs a turn; reading them takes them. One waiting 5 minutes is dropped. |
| `POST /sessions/<id>/commands` | `{ commands: [{ name, description }] }` | `204`. The session's slash commands, kept in memory alone, the first 500; a name that is not a command name is dropped, a description cut at 200 characters. `400` without a list or for a malformed id, `404` for a session the hub does not know. |
| `GET /sessions/<id>/commands` | | The session's slash commands as `[{ name, description }]`, `[]` for none. |
| `POST /sessions/<id>/live` | `{ text }` | `204`. The reply the session is writing, kept in memory alone, up to 100,000 characters; an empty text, Claude's answer in the chat, a report without `running` or the session's removal clears it. `400` without text or for a malformed id, `404` for a session the hub does not know. |
| `GET /sessions/<id>/live` | | `{ text }`, the reply being written, `''` for none. |
| `POST /window/key` | `{ key }` | `204`. Registers the window's key, 64 lower-case hex digits: the first one a hub is given is its window's for as long as it runs, and the same key again is taken. `409` for another key, `400` for a malformed one. |
| `POST /window` | | `204`. The window's beat. Needs the window's key. |
| `GET /window` | | `{ open }`: whether the window beat within `MASTERMIND_WINDOW_MS`. The mods wait for a voice reply only while it is open. |
| `POST /asks` | `{ sessionId, kind: "permission", tool, summary, openEnded? }` or `{ sessionId, kind: "question", questions, openEnded? }` | `201 { id }`. Opens an ask that waits for a reply. `openEnded: true` tells the window the session waits with no time limit. `400` for a session id that is not text or is malformed, `404` for a session the hub does not know, `429` once 20 asks of the session are pending. `questions` are kept as the window shows them, up to 10 of `{ question, header, multiSelect, options }` with up to 10 `{ label, description }` each, cut to size; one without text or options is dropped, and `400` when none is left. |
| `GET /asks` | | The asks still waiting. |
| `GET /asks/<id>?wait=<ms>` | | `{ status: "pending" }`, `{ status: "answered", reply }` or `{ status: "withdrawn" }`. With `wait`, it answers as soon as the ask settles, or after `wait` ms (at most 30 s). |
| `POST /asks/<id>/reply` | `{ decision: "allow" \| "deny", reason }` for a permission, `{ answers }` for a question | `204`; `409` once already answered. Needs the window's key. |
| `DELETE /sessions/<id>` | | `204`; `404` for a session it does not know. The window removes a session: the hub forgets it with its choice and queued prompts, until it reports again. |
| `DELETE /asks/<id>` | | `204`. The mod withdraws an ask it no longer waits for; its waiting readers get `withdrawn`. |
| `POST /quit` | | `204`, then the hub stops. |

### The window

The page is served under its own scheme, `mastermind://app/`, runs sandboxed with context isolation and no Node, and reaches the hub only through the calls its preload gives it, which the main process checks before passing on. It never holds the hub's token, the window's key or the API keys. A session's folder is used only when it is a folder on this computer, never a network share. The camera is granted to the page alone, for video only, and MediaPipe's WebAssembly and models are files of the app, so nothing is fetched from the network.

## Development

Narsil Mastermind is open source and contributions are welcome: open an issue or a pull request on [GitHub](https://github.com/davshn/narsil-mastermind).

```
claude plugin validate .
claude plugin test .
node --test --test-timeout=8000 hub/server.test.mjs
node --test --test-timeout=8000 app/test/*.test.mjs
```

To open the window from a copy of this repository, install its packages once and start it (if npm leaves Electron's binary out, `node node_modules/electron/install.js` fetches it; node-pty loads its prebuilt binaries and needs no compiler):

```
cd app
npm install
npm start
```

- `hooks/register.tsx`: the mod's hooks (reports, asks, prompts, chat, files).
- `hooks/boss/`: the orchestrator's rules and the working agreement.
- `hooks/idea/`: the project facilitator.
- `hooks/map/`: the mind map's classification, from narsil-check.
- `hub/`: the hub (`server.mjs`) and what it keeps (`registry.mjs`).
- `app/main.cjs`: the window's main process; `app/renderer/`: its page.
- `app/voice/`: the ear (`listen.ps1`), dictation and reading aloud.
- `app/renderer/hands.js` and `app/renderer/camera.js`: the gestures.
- `app/vulns/`: the vulnerability audit, from narsil-check.
- `docs/decisions/`: the owner's decisions about how the orchestrator works, one file per month.

Narsil's art and sprite come from a narsil-pet checkout with `tools/port-narsil-sprite.mjs`, which also takes this repository's own sharper loops in `assets/narsil/etapa<n>/`. Those are made from 8-second Flow videos (Veo 3.1 Lite, her picture as the first and last frame) by `tools/narsil-loop.mjs`: `node tools/narsil-loop.mjs prompts <folder>` writes the prompt for each pose in an `etapa<n>` folder of sources, and `node tools/narsil-loop.mjs encode <video> <stage> <pose> <theme>` turns a video into a 280 px loop at 20 frames a second (with ffmpeg), or only the span between `--from` and `--to` seconds of it, played there and back. Stages 1 to 3 and the dark theme of stage 4 have them; the rest still use narsil-pet's small loops.

## Credits

Narsil herself, her art, sprite, moods and levels, comes from [narsil-pet](https://github.com/davshn/narsil-pet), by the same author. The mind map, its classification and its drawing, and the vulnerability audit, come from [narsil-check](https://github.com/davshn/narsil-check), by the same author, who ports them here under MIT. narsil-check's map is itself a port of [lot-map](https://github.com/alexeyw/lot-map), MIT, Copyright (c) 2026 Aleksei Volodin; its notice is in `hooks/map/LICENSE-lot-map.txt` and `app/renderer/map/LICENSE-lot-map.txt`, and the files that carry its code say so in their headers.

The project facilitator (its tools, `/idea`, the record in `docs/project/` and the panels' dashboard) comes from narsil-idea, also by the same author, who ports it here under MIT.

The orchestrator's rules, its brief template and its report format come from narsil-boss, also by the same author.

The voice's listener (the recognizer with its closed list of words and the microphone reader) comes from narsil-pet, also by the same author, who ports it here under MIT.

## License

Narsil Mastermind is released under the [MIT](LICENSE) license: you can use, copy, modify, merge, publish, distribute, sublicense and sell copies of it freely, as long as the copyright notice and the license go with them. It comes with no warranty. See the [LICENSE](LICENSE) file for the full text.

Copyright © 2026 Davshn
