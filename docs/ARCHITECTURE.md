# How it's built

One background service does the work. Every window is only a view of it.

```
desktop window ─┐
phone ─────────┼── WebSocket, each with its own door and key ── core service ── engine (separate program)
team ───────────┘                                         │
                                                          ├── one event log on disk
                                                          ├── tuner: what fits, how fast, what is locked
                                                          ├── store: models, engines, downloads
                                                          ├── agent: tools, permission gate, undo, terminals
                                                          ├── control: a browser of its own, programs by name (separate process)
                                                          ├── connector: Ollama, cloud providers, own servers
                                                          └── voice: speech to text, rewriting
```

| Folder | What it holds |
|---|---|
| `packages/shared` | The contract: types for hardware, models, tuning, events, and the list of requests |
| `packages/core/src/hardware` | Reads the computer, passively |
| `packages/core/src/store` | Catalogue of models and engines, GGUF reader, downloads |
| `packages/core/src/tuning` | Places a model in memory, estimates its speed, computes the locks |
| `packages/core/src/engine` | Starts, limits, watches and stops the engine |
| `packages/core/src/sessions` | Event log, sessions, the loop that answers, what fits in the window |
| `packages/core/src/app` | What the AI knows about the app and may do in it: its own chat, its memory, other chats, turning into work |
| `packages/core/src/agent` | The tools, the gate that decides when to ask, helpers |
| `packages/core/src/control` | Computer sessions: the browser, Windows programs, what a button would do, Esc and pause |
| `packages/core/src/files` | Pictures and documents in chats: arriving in pieces, reading, making, handing out |
| `packages/core/src/web` | Search on the web, reading pages, pictures, places and maps, and what is kept of them |
| `packages/core/src/mix` | Two models in one session: which one gets a message, the pieces of work, and what may leave the computer |
| `packages/core/src/research` | Deep research: a run in steps that the app leads, its notes on the disk, and the checks of every sentence |
| `packages/core/src/better` | Setting profiles, measuring and comparing them, trying a change, and looking for something better |
| `packages/core/src/schedule` | Tasks at set times, and which model suits one |
| `packages/core/src/bots` | Who the user can talk to, their files and quiet hours |
| `packages/core/src/undo` | Saves the files of a folder, compares two states, brings one back |
| `packages/core/src/terminal` | Real terminals for the user |
| `packages/core/src/connector` | Models that run outside the app: connections, keys, prices, what was spent |
| `packages/core/src/voice` | Writes down speech with a model of its own, and rewrites texts |
| `packages/core/src/talk` | Live talk: hears turns, reads answers aloud, and stops when the person cuts in |
| `packages/core/src/server` | The WebSocket service |
| `packages/desktop` | Electron shell and the interface |
| `packages/android` | The Android app: a Kotlin shell with the keys and the line, and the phone's own screens |

## Choices
- **The engine is a separate program.** If it crashes, the service notices and the chat stays.
- **Write first, act second.** Each step is in the log before it takes effect, so a power cut loses at most the words being written.
- **A hard limit on the engine's RAM.** Measured on a 32 GB laptop: without it a 32 GB model leaves 1 GB free, with a 14 GB limit it leaves about 8 GB at almost the same speed.
- **A model that is split gets a limit too.** Windows keeps the whole file in the engine's RAM, also the part that is already on the card. A 17.7 GB model took 9 GB more than planned, and the app stopped it. With a limit of what it needs plus 3.5 GB, 8.8 GB stay free at the same speed (27 billion parameters, 32 GB laptop, 25 December 2026).
- **Low memory is a warning, not a wall.** `engine/memory.ts` warns first and stops the engine only when it gets critical. "Carry on" lifts the stop for this model until it is unloaded, overload lifts it for all. What the page file can still grow by counts as room, because Windows counts the memory of the card against it.
- **Heat is a wall.** `engine/heat.ts` reads the card's temperature while the engine runs on it, and nothing else. Above the limit the card names itself (88 °C if it names none) for 90 seconds without a break, the app stops the model, whatever the settings say. When the temperature can't be read, the app says so.
- **Instructions are read once.** A model shared between card and RAM reads short texts slowly, because every batch costs one to two seconds whatever its size. The instructions and tools of work on the computer took 19.8 seconds after each load. Now `engine/prepared.ts` keeps the engine's state right after them on the disk, and the first answer takes 2.1 seconds (a model of 35 billion parameters, 2,160 tokens, 25 December 2026). The file ends before the first word of the user, and its name depends on the model, the settings and every token. Only starts that take over 3 seconds to read are kept, 1 GB together. This is why nothing that changes, such as the date, may stand in the instructions.
- **The expert cache keeps its settings.** For short pieces we also tried 14 threads instead of 8, a processor share of 0.5 and 0 instead of 0.9, and a RAM limit of 19 GB instead of 14. None was better beyond the noise, and the cold start was often slower.
- **Few copies of the engine's memory.** Some models can't forget the end of a conversation, so the engine keeps copies to go back to. Its usual 32 grew to 10 GB with one of them. The app keeps between 3 and 16, about 1 GB together.
- **Two kinds of chat, one loop.** `chat` answers, searches and researches. `work` uses the computer: with a folder also files and commands, without one only pages and programs. Both write the same events, so stopping, crashing and going on work the same way. A chat becomes work and never the other way round, because what was read in work would then stand in a chat without its rules. Until December 2026 there were three kinds. Nobody could say which one a task needed, and the AI of a chat couldn't act at all.
- **A lasting memory of short sentences.** `memory/memory.ts` keeps one sentence for each thing, about the user or about a folder. No search by meaning, no second model: a few hundred sentences fit next to a message, and what doesn't fit is chosen by the words of the message. They stand next to the user's message and never in the instructions, so an engine doesn't read a long chat again because something was written down. A table says by number which entry stands next to which message, so what is forgotten is gone from every chat at once.
- **Strangers can't write into it.** As soon as a chat has read a file, a page or anything else from outside, an entry is only kept at once if its names, numbers and most of its words were typed by the user. Everything else waits for a yes.
- **The app has tools like everything else.** `app/tools.ts` lets the AI look itself up, shorten its memory, change its chat, turn it into work, begin another chat and read old ones. They go through the same gate and the same handlers as the buttons of the window. Its rights are the one thing it can't change, not even with a yes. Nothing about the app stands in the instructions but its name and the name of the model: the rest costs memory in every chat, so it comes from `about_this_app` when somebody asks.
- **A small memory gets fewer tools.** All tools of work with a folder take about 6,300 tokens with the instructions. In a window under 16,384 the ones that can be missed stay out.
- **One gate.** Every call of a tool goes through `agent/gate.ts`. It answers with a risk (read, change, risky) and a reason in one sentence. It never looks for what is bad: `agent/options.ts` lists what is harmless, down to the single option, and everything else is risky. Places are looked at once more right before something runs, because a folder can become a link while a question is open. Then the level of the session decides: go, ask or refuse. `test/agent/attacks.test.ts` holds the ways around it that were open once. Found another one? Add it there first.
- **The model never sees more than the user.** Everything a tool gave back is in the log, in full or shortened with a note that says so.
- **Undo works per call.** The folder is saved before and after each call that may change something. Undo applies these pairs from the newest to the oldest and touches a file only when it is still as the agent left it.
- **One model, many sessions.** The engine does one request at a time. Sessions take turns step by step, and one that waits for an answer of the user holds nobody up. Two sessions can't work in the same folder at once.
- **Four languages, no packages.** `connector/` speaks to Ollama, to the chat completions most providers offer, to the Responses API of OpenAI and to the Messages API of Anthropic. Each is one small file behind the interface in `wire.ts`. A new provider is a line in `providers.ts`, unless it speaks a fifth language.
- **A group is one more model outside.** `connector/group.ts` chooses who answers a step, `connector/limits.ts` remembers what each provider said about its limits. Everything else in the app asks a group like a single model, so chats, folders, schedules, research and talks needed no change.
- **A model outside looks like any other.** Its id starts with `@` and its connection. Sessions, agent, undo and notes don't know the difference. It doesn't wait for the engine, so a cloud session and a local one can answer at the same time.
- **Never a silent cost.** What a request cost is written down with where the number comes from: the provider, a price list, or nobody. An unknown price is shown as unknown, never as zero. The budget is checked before a request leaves.
- **Keys stay in the service.** They are encrypted with the account of the user (Windows) or with a key file only the user can read (macOS, Linux; the keychain is planned). They never go back into a window, and they go only to the address they were entered for.
- **Names before pictures.** Pages and windows become a list of numbered things, read from what the system offers to screen readers. The model says a number. Before the app presses, it reads the thing again: when its name changed or something covers it, nothing is pressed. Pictures and clicks at a place are the last means, only offered to models that see.
- **The browser is a guest.** The app starts the user's own Chromium browser with a profile in its data folder and talks to it over a pipe, not a port, so no other program can join in. Chrome doesn't allow this for the everyday profile, and the app doesn't try to get around it.
- **Programs have their own process.** `control/programs/worker.ts` talks to Windows. A program that hangs takes only this process with it. It is ended and started again, and so it is on every stop.
- **Files are known by what they hold.** `control/files.ts` lists the kinds the app saves: pictures, documents, sound and video. Everything else is refused, and so is a file whose content isn't what its name says. The file is fetched into the app's own folder first, so the question can name it with its size. It is asked every time, never opened, never replaces another file, and Windows learns that it came from the internet. A site the user hasn't agreed to is asked for before anything is fetched. The address of a picture comes from the browser, because a page can lie about it.
- **Documents are read in a locked room.** `files/reader.ts` runs once per file in a process of its own. It may read that file and its own program, and nothing else: no writing, no other programs, none of the user's settings, 2 minutes, 1.5 GB. The content decides what a file is. Programs, macros, archives and the old Office forms are refused, and an archive that unpacks to more than it says is stopped.
- **Long documents stay outside the window.** A short one goes along whole. A long one is cut into numbered parts: the model gets the outline and reads or searches with `read_document`. Pictures and the first four pages of a scan go to models that see, at most 1,280 dots wide. The newest come first, up to about a third of the window.
- **The model writes, the app builds.** `make_file` takes Markdown for every kind, and the ending of the name decides what comes out. So a 4B model manages it. PDF and chart pictures are printed by the user's browser without scripts and without a network. Every page the app makes carries a rule that shuts scripts and the web out. Only simple sums become formulas in Excel.
- **Files belong to one chat.** Each has a folder of its own, named by a number the app made. Another chat can't find it, and it goes with the session. What nobody sent goes after two days. Opening works on a copy that Windows knows as coming from outside, and the window can only open such copies.
- **Numbers, not addresses.** A model sees `[12] link "Night lake"`, never where it leads. When it needed addresses it made them up and got pages that don't exist. So `open_tabs` takes numbers, and a guessed address on a site that is open is refused. Several new sites are named in one question.
- **The web is asked by the app, not by the model.** `web/` asks several services at once, reads the best pages itself and gives the model pieces with numbers. One call is enough for a small model. Cards are made from what pages say about themselves, never from the model's words.
- **No address leaves a model's hands.** A page could tell it to open an address that carries the user's words away. So `read_page` opens only what a search found, what is linked on a page it read, or what the user wrote, and it opens the address the app knows, not the one the model spelled. What remains: a page can still suggest words for the next search, and those go to the search services.
- **Nothing at home can be reached.** `web/net.ts` checks every address after the name is looked up and after every redirect, and connects to the very address it checked. The networks this computer is in are closed too, because at home a device can have an address that looks public.
- **A no is a no.** `web/gate.ts` keeps the pace each service asks for. One that refuses, is too slow or wants to see a human rests, and nothing tries to get around it.
- **A second door for phones.** `phone/` listens on one home address, only after the user turned it on, with a certificate of its own. A phone shows two keys: one says which phone it is, the other needs a finger for everything with a risk. `server/talk.ts` carries requests for both doors, and both end in the same functions. The phone's screens are built from the window's, so a question looks the same in both places. See [PHONE.md](PHONE.md).
- **The question belongs to the button, not to the model.** `control/risk.ts` judges the name of what would be pressed. Deeds that can't be taken back have no key, so no permission is ever stored for them and they are asked every time. Everything else has keys: `site:`, `program:`, `start:`, `press:`, `click:`, `keys:save:`. A yes counts for the session, "Allow always" for all sessions.
- **One session at the computer.** There is one mouse and one user to ask.
- **The part that sees is loaded late.** It takes memory, so the engine loads it with the first work that has no folder or has used pages and programs, on the card only when there is room to spare. With a small model one picture took about 2 seconds on the card and about 17 on the processor.
- **The window draws only what changed.** It runs beside the model, so whatever it uses is missing there. A screen names the parts of the state it needs (`useParts`), never the whole state: that changes with every word and every two seconds. Finished answers and steps are `memo`, words are shown 20 times per second, and a growing text is split where a part surely ends (`lib/blocks.ts`), so only its end is read again. What isn't certain stays whole, and `blocks.test.ts` compares both ways.
- **The start doesn't read old output.** The list of sessions comes from `log.outline`, which leaves out the words of all events the list doesn't need. The output of commands makes up most of a log.
- **A phone gets long sessions shortened** (`phone/short.ts`). A coding session can hold tens of megabytes of output. What waits for a yes is never shortened.
- **Our own requests.** Node gives up on an answer that doesn't begin within five minutes. A slow computer needs longer for a long text, so the engine and all connections use `util/http.ts`.
- **Speech has its own process.** It runs on the processor, so it doesn't push the main model off the card, and goes away after a few idle minutes.
- **llama.cpp first.** It runs on every system and card, and on the processor alone. Other engines can plug in behind the same interface.
- **The app leads a research, not the model.** A small model loses its way in a long task. So the app holds the plan, the list of pages and the notes, and asks the model one small question at a time in an empty window. A note counts only when its quote stands in the page, a figure only when the quote has it. What is known is on the disk after each step, so memory never fills up and a closed app loses one step at most.
- **The whole web is searched by one service after the other.** Each person's own internet line asks, so there is no server to pay for and the limits count for each user, not for all together. The next service is asked only when one says no, finds too little or is slow. That spares daily limits and tells fewer companies what somebody looks for.
- **One page is no research.** A small model likes to pick one page and to call it enough. Then the app reads the next best pages that fit, until each question has at least two that said something, or none is left.
- **A search says what it couldn't do.** When a service rests, the answer and the report name what is missing instead of passing off the rest as everything.
- **Sources are numbers of the session.** A page keeps its number in all answers of a chat. The window makes a link of each number, the model never writes an address.
- **Going back hides, it doesn't delete.** The log only grows, so an event says from where on nothing counts. That is why going back can be taken back.
- **A newer build takes the place of an open one.** The new window asks the old one to finish and close. While the AI works, the user decides. Without this a new version seemed to change nothing, because the old window just came to the front.
