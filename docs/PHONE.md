# The phone

## What works now: the home network

The core opens a second door for phones, next to the one for the window. It is off until the user turns it on under Phone.

- **Where it listens.** One private IPv4 address the user picked, never all of them, never a public one. Machines outside that network are dropped before the first word. When the computer has another address, the door shuts, and opens again at home. A café that hands out the very same address is not told apart: there the keys still protect.
- **Encryption.** TLS 1.3 with a certificate the app makes for this one address. The private key is kept the way provider keys are (Windows: DPAPI).
- **Coming in.** A code of 8 characters (40 bits) works once, for 5 minutes and 5 tries in total. The app scans it together with the key of the computer. Then the user says yes on the computer, next to a number the phone shows too. Without that yes nobody gets in.
- **Who it is.** Each phone has two keys of its own, see below. The computer keeps only the public halves. A phone unused for 90 days is forgotten. Removing one cuts its lines and deletes what it sent and nobody read.
- **No pages.** The door answers a pairing code and lines from phones that show their key. Whatever a browser sends is refused, because it names the page it comes from. Until December 2026 there was a page for the phone's browser, with a cookie and a short list of requests. It couldn't tell the computer from a stranger in the Wi-Fi and had no finger, so it went when the app came. Phones paired that way are forgotten.
- **What a phone may ask** is in `phone/allowed.ts`. Its messages go through the same function as those of the window, so the same gate judges what follows. A new session without a finger copies kind, folder and level from the newest one of that place, decided by the core.
- **Files.** Pictures and documents go both ways in pieces of 256 KB, up to 100 MB, with a SHA-256 for the whole. After a break the phone asks how much is there and goes on from that place. A phone can send, read and save files of chats. It can't write into folders of the computer or open anything there. "Send to phone" on the computer lays a file ready, and the phone shows it until it is saved or turned down.
- **Messages that wait.** The phone keeps a message until the computer confirms it. The computer knows each id, so a repeat after a bad connection does nothing. If the session is busy the message waits in the database. After a stop or an error it is held until the user says "Send now", because someone stopped that session for a reason.

## The app on Android: the core's side

Decided on 25 December 2026: the phone gets a real app for Android. There is no iPhone version.

- **One door, two carriers.** The screens talk through one small link: send, listen, state. The app at home and a relay later carry the same requests (`server/talk.ts`).
- **Two keys, made on the phone.** The phone key says which phone it is. The owner key works only after a fingerprint, or the screen lock where there is none. Both are P-256, which Android can keep in its chip. The core stores only the public halves, and refuses one key used for both.
- **Pairing.** The scanned code carries the address, the one-time code, and the SHA-256 of the computer's public key. The app talks to that key and no other, so nobody in the Wi-Fi can step in. That key stays when the address or the certificate changes. The phone signs the code with both keys. The yes on the computer stays.
- **Coming back.** The core sends a fresh number, the phone signs it with the phone key. Before that the line answers nothing. The app has no page, so a request that carries the name of a page is refused.
- **Two classes** (`phone/allowed.ts`). Without a finger: reading, writing, stopping, no, once for a change in the session's folder, new chat, model, effort, window. With a finger: once for anything risky, such as a command, permission levels, "allow always", settings, connections, folders, terminals, downloads, removing. A request nobody put in a class needs the finger. Letting phones in works only at the computer.
- **What the finger signs.** The computer's key, a number that is good for one request and one minute on this line, the name of the request, and its exact input. The core runs what was signed, not what stands next to it. Five wrong signatures cut the line.
- **Two longer yeses.** One finger opens a terminal, takes up one that runs already, or opens the list of folders, and what follows on the same line belongs to it. Typing would not work otherwise.
- **Provider keys** go in and never come back.

## The app on Android: the phone's side

- **The page has no network.** The screens are files inside the APK. Every request of the page is answered by Kotlin from those files, everything else gets a 403, and the content rules forbid it again. Only our own page, at its own address in the main frame, reaches the bridge.
- **The line is native.** It trusts exactly the key from the scanned code, whatever the certificate says. Another computer at that address is refused, and the app says so and offers to scan again. A new code from the same computer only moves the address.
- **The finger's question is written by Kotlin,** from the request itself, not by the page. A signature is made for that request and nothing else.
- **What is kept.** Copies of the 15 newest chats, words not sent yet, and files that wait, each encrypted with a key in the Keystore. Nothing goes into Android's backup. Unpairing removes everything.
- **The lock.** After 5 minutes away the finger is asked for before anything shows. The time can be changed, or the lock turned off, with the finger.
- **Ringing** is off at first. Turned on, a service of the kind `connectedDevice` keeps the line and shows a lasting notice, as Android wants it. No server of Google or ours is involved.
- **No trackers, no Google services.** Libraries: androidx, OkHttp, ZXing core.

## What isn't protected or doesn't work yet

- **From outside.** It works only in the home network.
- **An unlocked phone.** Whoever holds it can read chats, write, and allow one change in the folder of a session. Whoever knows its screen lock can do everything the owner can.
- **A crowd on the Wi-Fi.** Someone inside the network can use up the 60 connections or the 5 tries. They get nothing, but the owner has to try again.

## From outside: the design

Nothing of this is built. It needs decisions of the owner and a review.

### The parts

```
phone ── https/wss ──> relay (a name, a real certificate) <── wss ── core service
          sealed messages, the relay sees only who talks to whom, when, and how much
```

1. **No open port at home.** The core calls the relay and keeps the line open. Turning phones off closes it.
2. **The relay is small and dumb.** It passes sealed packets between two mailboxes with random names, and keeps packets for an absent computer for up to 7 days. No accounts, no chats, no keys. It is open source and can run on the user's own server.
3. **Sealed from end to end.** At pairing, computer and phone each make a key pair, and the QR code carries the computer's public key and a one-time secret. A Noise handshake (`KK` after pairing, `XXpsk0` for the pairing itself) gives fresh keys per connection. Messages for an absent computer are sealed to its public key. Each carries a number, so none can be repeated, reordered or left out unnoticed.
4. **The yes on the computer stays,** with the same number on both screens. The number is then made from the handshake, so it also shows a machine in the middle.
5. **The app is signed.** Its screens come with it and are never loaded from anywhere, so a relay can't change them.
6. **Ringing.** For now the app rings by itself while it runs. Over a relay the text is only "A question is waiting", because the details come over the sealed line.
7. **Risky answers ask for the finger,** as they do at home. The computer checks the signature over the exact request, not the phone's word.

### What to use

| Way | For it | Against it |
| --- | --- | --- |
| Tailscale on both devices | Works today without a relay of ours. A real certificate and a name | A third party's account and program on both devices. The machine's name appears in public certificate logs. The app would have to accept that network and name |
| Happy's relay | Exists, seals from end to end, has apps | Its server and protocol are made for its own agent, so most of the work remains. Its licence has to be read in the official repository first |
| A relay of our own | Fits what is here: same requests, same list | A server, a domain, their cost and care. A security review before anyone else uses it |

Advice: keep the door as it is, add the relay as a second way to carry the same requests (`server/talk.ts` doesn't care what is underneath), and try Tailscale first if the owner wants it from outside soon.

### Needed from the owner before building

- A domain and a place for the relay, or a yes to Tailscale.
- A yes for one audited package for the encryption on both sides. Encryption is not something to write by hand here.
- A security review by someone who didn't write it.

Checked on 25 December 2026: [Happy](https://github.com/slopus/happy), [certificates from Tailscale](https://tailscale.com/kb/1153/enabling-https/).
