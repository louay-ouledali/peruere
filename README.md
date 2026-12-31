# Peruere

![The start page with the Swarm background](docs/pictures/start.webp)

Run AI models on your own computer, with or without a graphics card. The app reads your hardware, proposes the models that suit it, tunes them, and shows honestly what works and what doesn't. The models run on your computer, and what you write stays there, unless you connect a model that runs somewhere else. It can also work on a project with you: read it, change it, run its tests, and undo what it did.

**Status: public preview 0.1.** Chat, coding, models, the model shop, tuning, connections, voice and computer control on Windows work. An app for Android does nearly everything the window does, in the home network. Several people can work on one project, and their AIs tell each other what they touch. There are installers for Windows and Linux.

## Get it
- **Windows 10 and 11:** `Peruere-Setup-0.1.0.exe`. This preview isn't signed, so Windows says that it doesn't know who made it. Compare the checksum on the page of the release with your file, then choose "More info" and "Run anyway".
- **Ubuntu, Debian, Mint:** the `.deb`. **Any other Linux:** the `.AppImage`.

The setup brings the engine, the voices, the ear and the drawing program. The models are not in it: on the first start the app reads your hardware and proposes the ones that suit it.

![The first start, where the colours and the background are chosen](docs/pictures/setup.webp)

![Living embers, Galaxy, Falling lights, and a chat in front of the Swarm](docs/pictures/backgrounds.webp)

## What it does today
- **Knows your computer.** Reads the card, the processor, the RAM and the disks. It only reads, it never changes a setting.
- **Comes without a model.** A small store proposes a main model and a light one for small jobs. You can also add GGUF files you already have.
- **A model shop.** Search all of Hugging Face from inside the app. For each size it works out from the head of the file whether it runs on your computer, where it would sit, how fast it would be and which efforts and windows it opens up. Then it downloads it and checks the checksum. The speed is an estimate until the model has answered once.
- **Tunes itself.** Splits a model between card, RAM and disk, limits the RAM it may use, and learns the real speed from your own answers.
- **Shows the limits.** Effort and window size share one grid. Combinations that would take too long are locked, unless you turn on "Go past the limits". What can't work stays locked.
- **Loses nothing.** Every step is written to the disk before it happens. After a crash the words that were already there are still there.
- **Two kinds of chat.** A normal chat answers, looks things up and can do a deep research. Work also uses this computer: files and commands in a folder, web pages and programs. A chat can become work at any time, and it asks you before it does.
- **Knows itself.** Ask the AI what app it runs in, which model it is, how full its memory is or where a setting is found, and it looks that up in the app.
- **Uses the app too.** Tell it in plain words to shorten its own memory, rename the chat, take another model, think more, look something up in an old chat, or have another chat begin a task. Whatever costs, sends words out or gives it more reach asks you first.
- **Codes with you.** Open a folder and say what you want. The model looks, changes files, runs the tests and repairs what fails. You see every step and every changed line.
- **Asks first.** Four levels: read only, ask every time, ask if risky, free in this folder. A question shows the exact command or the exact lines.
- **Undoes its own work.** Files are saved before and after each change. One click brings them back, and what you changed yourself in the meantime is left alone.
- **Remembers you.** Tell it something once, such as your name, what you can't eat or how you want your answers, and it knows it in every later chat. What belongs to a project is only known in its folder. You see every entry, change it, forget it, or turn all of it off.
- **Goes on when its memory is full.** Older output goes first, then the model writes notes and continues from those. You can always see what fills the memory, shorten it yourself, or start fresh in a new chat that keeps the notes.
- **Finds old chats.** One search goes through every word of every chat.
- **Lets you go back.** Copy any message with one button, change one you sent, go back to an earlier place, or start a new chat from there. Going back can be taken back until you write the next message.
- **Searches the web.** Ask for a recipe and you get cards with pictures, ask for a place and you get a map with photos, ask for facts and every number in the answer leads to its page. Without any setup it asks open sources such as Wikipedia, OpenStreetMap and news sites. For the whole web you connect one service of your choice in a minute, some of them are free. You see which services were asked, and you can turn each of them off.
- **Researches.** For bigger questions it asks back, makes a plan you can change, reads up to 60 pages and writes a report with its sources. The app leads and the model only does one small job at a time, so a small model with a small memory can do it too. Every finding has to stand word for word in its page, and what can't be proved is left out. It can be paused and goes on after a restart. The report can be saved as a PDF, a Word document or a web page.
- **Works on a schedule.** Set up a task by hand, or tell the AI in a chat what should happen and when. It suggests a model you already have that suits the task. Tasks run while the app is open, and it can stay open without its window.
- **Gets better on your computer.** Keep the tuning of your engine and models in profiles and switch between them. Measure how fast and how good a model is with each. The AI can look for newer engines, models and settings, and every one is a suggestion: it is tried in a copy, measured against what you have, and taken over only when you say yes. One click takes it back.
- **A real terminal** below the session, in the same folder.
- **Connects to other models.** Ollama on your computer, Ollama Cloud, OpenRouter, Anthropic, OpenAI, DeepSeek, Mistral, and any server that speaks the OpenAI language. You choose which model starts chats, which one codes and which one takes the easy questions.
- **Turns many keys into one model.** Put any connections into a group: free and paid ones, several keys of the same provider, your own server. The group is chosen like one model. When one is at its limit or fails, the next one takes over the same step, and the app knows from the answers when each can be asked again. It never spends a request to find out. A group can also be the strong half of a pair, with a model on your computer that goes on when all are used up.
- **Counts the money.** Every answer says where your words went and what that cost. The amount comes from the provider when it reports one, and is worked out from its prices otherwise, marked with "about". A monthly budget stops paid models when it is reached.
- **Knows Ollama well.** It asks each model for its window, sets the window you chose (Ollama would otherwise cut long chats without a word), shows what is loaded and where, which plan your account has and what is left of it, and gets models from inside the app.
- **Listens.** Press the microphone and speak. A speech model on your computer writes it down, and no recording is kept. "Clean up" and "Make it a prompt" rework a text with the model of the chat, and the original stays one click away.
- **Talks with you.** Press the talk button and speak. A warm English voice answers sentence by sentence, and you can cut in at any time. Then the model only remembers what you heard. The ear, the speech model and the voice run on your computer, without a graphics card. On the phone too.
- **Uses your computer.** Work, with or without a folder, opens web pages and Windows programs, reads them, fills in fields and presses buttons. It goes by the names of the buttons, so your mouse stays free.
- **Takes and makes files.** Add pictures, PDF, Word, Excel, PowerPoint, tables, text and code to any chat, from the computer or the phone. Ask for a PDF, a Word document, slides, a table or a chart, and it comes back as a card you can look at, open, save or send to your phone.
- **Has a browser of its own.** It uses the Chrome, Edge or Brave you have, with a separate profile. Your tabs, sign-ins and history stay out of its reach.
- **Stops when you say so.** Esc twice stops everything, from anywhere. A small bar over all windows shows what it does. When it has to use the real mouse, touching the mouse pauses it.
- **Looks when names aren't enough.** A model that can see may take a picture of a page or window and click at a place in it. Other models don't get this.
- **Three levels.** Plain words, the main choices, or every switch with the numbers behind it.

## What the coding agent can't promise yet
- The question before a command is a reader, not a wall. The app knows which commands and options are harmless and asks about everything else. But a program you allowed can do anything you can do. A real sandbox is planned.
- Undo covers the files of the folder. It doesn't cover what a command did elsewhere, the `.git` folder, files your project ignores (such as `node_modules`), and files over 25 MB.
- "Always here" remembers the command, not what is behind it. If the script behind `npm test` changes later, it stays allowed.

## What computer control can't promise yet
- Paying, sending, deleting, agreeing, signing in and installing are asked about every time, at every level. The app goes by the words on a button, in eight languages. A button that lies about what it does can fool it, and so can a program that acts when a harmless field changes.
- Passwords and card numbers are never typed by the AI. It hands the page over to you.
- What a page or program says is marked as information, never as an order. A model can still fall for a clever text. That is why the questions don't depend on the model.
- Terminals, password managers, security settings and the app itself are off limits. Programs that run as administrator can't be used.
- With a model outside your computer, the text of the pages and windows it reads goes there too, and so do the pictures.
- Programs work on Windows only so far. Pages work wherever a Chromium browser is installed, but that was not tried on macOS and Linux yet.

## What search and research can't promise yet
- **The standard search is not reliable for a research.** Without any setup only open sources are asked: Wikipedia, Stack Overflow, OpenStreetMap, free pictures and recipes, and news straight from the publishers. That covers facts, places and recipes, but little of prices, tests of products and local matters. Connect Exa, Tavily, Brave, a SearXNG server or another service in the settings under Web, and the AI searches the whole web. The app tells you as long as none is connected, and a report says it too. Keys were built from the documents and not tried with real accounts yet.
- A search sends its words to the services that are asked, and opening a page tells that site about it. Each answer lists both.
- Checking every sentence against its page keeps made-up facts out. It doesn't make a wrong page right.
- A research keeps the computer busy for minutes to hours. The time is a guess from the measured speed of your model.

## What improving can't promise yet
- Eight small tasks show whether a change made a model clearly worse. They don't show how good it is at your work.
- A small model picks weakly from the news it reads, and without a connected search it only reads open sources, the releases of the engine and the lists of models.
- It never touches drivers, clocks, power or Windows, and doesn't suggest that either. What the app can't try itself is only shown with its link.

## What a talk can't promise yet
- The voice speaks English only. The speech model understands more languages than that.
- The microphone may hear the voice from your loudspeakers. The browser part of the app takes it out, but that wasn't tried with many loudspeakers yet. If the voice cuts itself off, use headphones or turn off "Cut in by speaking".
- With a model outside your computer, the written words go there, as in every chat. The sound never does.
- A question for permission is only answered on the screen, never by voice.
- Rare names may be pronounced wrong. The word lists hold about 180,000 words, and the app guesses the rest.

## What the memory can't promise yet
- The model decides what is worth keeping. Small ones overlook things now and then. Say "remember that" and it writes it down, or add it yourself.
- Knowing something isn't the same as judging it well. A small model that knew somebody can't eat walnuts called an almond cake completely safe. Don't trust it with an allergy or a medicine.
- What comes from a file, a page or another chat is only put forward, and you say yes or no. When the app isn't sure that you said something yourself, it asks too.
- Models outside your computer only get what you told one of them, unless you allow more. What they were told once can't be taken back from them.
- Forgetting takes an entry out of the memory. What you said in a chat still stands in that chat, until you delete it.
- Passwords, keys and card numbers are refused by the way they look. An unusual one can slip through.

## What files can't promise yet
- Only words, tables and pictures are read. Charts, drawings and comments inside Office files are left out, and a scan needs a model that sees.
- Small models misread small print in pictures. Check numbers that matter.
- Files the app makes have one plain layout. Your own templates don't work yet.
- PDF files and chart pictures need an installed Chrome, Edge or Brave.

## What the connections can't promise yet
- They were tested against stand-ins that behave like the documentation of each provider, and the model lists of OpenRouter and Ollama Cloud were read for real. No real account was used so far.
- Groups were tested against stand-ins too, with refusals written after the documentation of the providers. When a provider doesn't say when a limit ends, the app waits a minute, then longer each time, so it can come back later than needed.
- A group goes on with whoever is left, and that may be a weaker model than the one before. The line under an answer says who it was.
- Most providers don't tell a program what is left on an account or what a request cost. The app then counts what goes through it. The bill of the provider is what counts.
- The price lists in the app were read on 25 December 2026 and can get old. You can enter your own.
- The budget is checked before each request. One long answer can go past it a little.

## Start it from the code
You need Node 24 or newer.

```
npm install
npm start
```

While you work on the code, `npm run dev` opens the window and reloads it after each change. Test data goes to `.data` in this folder, never to the folder of an installed app.

## Check it
```
npm run typecheck
npm test
```

The tests use a small fake engine and fake providers, so they need no model, no graphics card, no key and no internet. The tests of the browser open an installed Chromium browser without a window, on a practice site inside the test. `APP_TEST_WINDOW=1 npm test` also uses a small practice window on the screen for a few seconds. Run the tests from this folder: the time limits are set here.

## Where it was tried
So far on one computer: a Windows 11 laptop with a 12 GB NVIDIA card and 32 GB of RAM. The Linux installers were started on Ubuntu 22.04 without a screen, and all tests run there too. The code for macOS, AMD, Intel and computers without a card is written and tested with sample data, but not yet on real machines.

## How it's built
Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). The rules for working on it are in [docs/WORKING-TOGETHER.md](docs/WORKING-TOGETHER.md).

## Licence
[Apache 2.0](LICENSE). The models and the engine are separate projects with their own licences. The store shows the licence of each one. What a search finds names its source and links to it. Maps: © OpenStreetMap contributors.
