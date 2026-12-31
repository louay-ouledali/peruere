/** One exact command and when it helps. Words in capitals are for the model to fill in. */
interface Pattern { command: string; does: string; when: RegExp }
/** Where the commands of a program come from. Each was read there on 28 December 2026, none is from memory. */
interface Sheet { version: string; source: string; patterns: Pattern[] }
const p = (command: string, does: string, when: RegExp): Pattern => ({ command, does, when })

const REPO = /\brepo(sitor(y|ies))?s?\b|\bprojekt auf github|\bdépôt/i, PR = /\bprs?\b|pull[ -]?request/i, PUSH = /\bpush(e[ns]?|ed|ing)?\b|hochladen|\bpousse/i, DEPLOY = /\bdeploy|\bpublish|\bgo live\b|\bonline\b|veröffentlich|bereitstell|\bdéploy|\bpublier|mettre en ligne/i
const INSTALL = /\binstall|\bset ?up\b|einricht/i, UPDATE = /\bupdat|\bupgrad|aktualisier|mettre à jour|\boutdated\b|veraltet/i, LOGS = /\blogs?\b|protokoll|\bjournaux\b/i, LOGIN = /\b(log|sign)[ -]?(in|into)\b|anmeld|\bconnexion\b|\bconnecte/i
const NEW = /\bnew\b|\bcreate|\bstart(e[nd]?)?\b|\binit|\bneue?[snmr]?\b|\bcré(e|er)\b|\bnouve/i, PACKAGE = /\bpackages?\b|\bpakete?\b|\bdependenc|\babhängigkeit|\bpaquets?\b|\blibrar(y|ies)\b/i, CONTAINER = /\bcontainers?\b|\bconteneurs?\b/i, IMAGE = /\b(docker )?images?\b/i

export const SHEETS: Readonly<Record<string, Sheet>> = {
  git: { version: '2.56.1', source: 'its own short help, git COMMAND -h', patterns: [
    p('git push -u origin BRANCH', 'push a branch for the first time', PUSH), p('git switch -c BRANCH', 'begin a new branch', /\bbranch|\bzweig|\bbranche/i),
    p('git merge BRANCH', 'bring a branch into this one, and git merge --abort gives up', /\bmerg|zusammenführ|\bfusionn/i), p('git tag -a v1.2.3 -m "MESSAGE"', 'mark a version', /\btag(s|ged)?\b|\brelease/i),
    p('git push origin v1.2.3', 'push one tag', /\btag(s|ged)?\b/i), p('git restore --staged FILE', 'take a file out of the next commit', /\bunstage|\bstaged\b/i),
    p('git revert --no-edit COMMIT', 'undo a commit with a new one', /\brevert|\bundo\b|rückgängig|\bannule/i), p('git remote add origin URL', 'connect the folder with a repository', /\bremote\b|\borigin\b/i),
    p('git clone URL FOLDER', 'fetch a repository', /\bclon(e|en|er|ing)\b/i), p('git commit -m "MESSAGE"', 'keep what is staged', /\bcommit/i),
  ] },
  gh: { version: '2.108.0', source: 'https://cli.github.com/manual', patterns: [
    p('gh repo create NAME --private --source=. --remote=origin --push', 'make a repository of this folder and push it, with --public for everybody', new RegExp(`${REPO.source}|${PUSH.source}`, 'i')),
    p('gh pr create --title "TITLE" --body "TEXT"', 'open a pull request, or --fill to take the text from the commits', PR), p('gh pr list --state open', 'the pull requests', PR),
    p('gh release create v1.2.3 FILES --title "TITLE" --notes "TEXT"', 'make a release with files, or --generate-notes', /\breleas|\bversion veröffentlich/i),
    p('gh issue create --title "TITLE" --body "TEXT"', 'write an issue', /\bissues?\b|\bbug report/i), p('gh run list --limit 10', 'the last runs of GitHub Actions', /\bactions?\b|\bworkflow|\bci\b|\bbuild (fail|broke)/i),
    p('gh repo clone OWNER/NAME', 'fetch a repository', /\bclon(e|en|er|ing)\b/i), p('gh search repos "WORDS" --limit 10', 'find repositories', /\b(search|find|such|cherche).{0,30}(github|repo)/i),
    p('gh repo edit --visibility private --accept-visibility-change-consequences', 'change who can see a repository', /\bvisib|\bmake (it|the repo\w*) (private|public)|\bprivat stell/i),
  ] },
  docker: { version: 'Compose 5.8.1', source: 'https://docs.docker.com/reference/cli/docker', patterns: [
    p('docker build -t NAME .', 'build an image from the Dockerfile here', new RegExp(`${IMAGE.source}|\\bbuild|\\bdockerfile`, 'i')), p('docker run -d --name NAME -p 8080:80 IMAGE', 'start a container, port 8080 here goes to 80 inside', new RegExp(`${CONTAINER.source}|\\brun\\b|\\bstart`, 'i')),
    p('docker run --rm -it IMAGE COMMAND', 'try something once, it is gone after', CONTAINER), p('docker logs --tail 100 NAME', 'what a container printed last', LOGS),
    p('docker compose up --detach --build', 'start everything in the compose file', /\bcompose\b|\bservices\b/i), p('docker compose down', 'stop it again, only -v also deletes its data', /\bcompose\b|\bstop/i), p('docker compose logs --tail 100', 'what these services printed last', LOGS),
  ] },
  npm: { version: 'documentation of the main branch', source: 'https://github.com/npm/cli, docs/lib/content/commands', patterns: [
    p('npm install', 'fetch everything the project needs', INSTALL), p('npm install NAME', 'add a package, with -D only for development', PACKAGE), p('npm outdated', 'which packages have newer versions', UPDATE),
    p('npm init -y', 'begin a project', NEW), p('npm publish --dry-run', 'show what would be published, without doing it', DEPLOY), p('npm publish', 'publish the package', DEPLOY),
  ] },
  uv: { version: '0.14.0', source: 'https://docs.astral.sh/uv', patterns: [
    p('uv init NAME', 'begin a Python project', NEW), p('uv add NAME', 'add a package to the project', new RegExp(`${PACKAGE.source}|${INSTALL.source}`, 'i')), p('uv sync', 'fetch everything the project needs', INSTALL), p('uv run FILE.py', 'run a script with the packages of the project', /\brun\b|\bscript|ausführ|\bexécute/i),
    p('uv venv', 'make an environment of its own', /\bv?env(ironment)?\b|umgebung/i), p('uvx TOOL', 'run a Python tool once, without installing it', /\btools?\b/i),
  ] },
  python: { version: 'documentation of the main branch', source: 'https://docs.python.org/3/library/venv.html and https://pip.pypa.io/en/stable', patterns: [
    p('python -m venv .venv', 'make an environment of its own', new RegExp(`\\bv?env(ironment)?\\b|umgebung|${INSTALL.source}`, 'i')), p('python -m pip install NAME', 'install a package', new RegExp(`${PACKAGE.source}|${INSTALL.source}`, 'i')), p('python -m pip install -r requirements.txt', 'install everything the project names', new RegExp(`requirements|${INSTALL.source}`, 'i')),
  ] },
  ffmpeg: { version: 'documentation of the main branch', source: 'https://ffmpeg.org/ffmpeg.html', patterns: [
    p('ffmpeg -n -i IN.avi OUT.mp4', 'convert, the endings say into what, -n never writes over a file', /\bconvert|umwandel|konvertier/i), p('ffmpeg -n -i IN.mkv -c copy OUT.mp4', 'only change the container, fast and without loss', /\bconvert|umwandel|konvertier|\bmkv\b/i),
    p('ffmpeg -n -i IN.mp4 -vn OUT.mp3', 'take only the sound', /\baudio|\bsound|\bmp3\b|\bton(spur)?\b|\bmusi[ck]/i), p('ffmpeg -n -i IN.mp4 -an -c copy OUT.mp4', 'take the sound away', /\bmute|\bwithout sound|ohne ton|\bsilent/i),
    p('ffmpeg -n -ss 00:01:00 -to 00:02:30 -i IN.mp4 OUT.mp4', 'cut out a piece', /\bcut|\btrim|\bclip|schneid|\bcoupe/i), p('ffmpeg -n -i IN.mp4 -c:v libx264 -b:v 1500k -c:a copy OUT.mp4', 'make it smaller, with a lower number for less', /\bsmaller|\bcompress|\bshrink|kleiner|komprimier|\bréduire/i),
    p('ffmpeg -n -i VIDEO.mp4 -i SOUND.aac -map 0:0 -map 1:0 -c copy OUT.mp4', 'put a picture and a sound together', /\b(add|replace|combine).{0,30}(audio|sound|music)/i),
  ] },
  winget: { version: '1.30.320', source: 'https://learn.microsoft.com/windows/package-manager/winget', patterns: [
    p('winget show --id ID -e', 'the maker and the exact name, before anything is installed', INSTALL), p('winget install --id ID -e --source winget --accept-package-agreements --accept-source-agreements', 'install exactly this one', INSTALL), p('winget upgrade --id ID -e', 'bring one program up to date', UPDATE),
  ] },
  firebase: { version: '16.0.1', source: 'https://github.com/firebase/firebase-tools', patterns: [
    p('firebase login', 'sign in, in a terminal the user sees', LOGIN), p('firebase projects:list', 'the projects of the account', /\bprojects?\b|\bprojekte?\b/i), p('firebase init', 'set up this folder, it asks questions', new RegExp(`${NEW.source}|${INSTALL.source}`, 'i')), p('firebase emulators:start', 'try it on this computer', /\btest|\blocal|\bemulat|\btry\b/i), p('firebase deploy', 'publish what firebase.json names', DEPLOY),
  ] },
  vercel: { version: '69.10.0', source: 'https://vercel.com/docs/cli', patterns: [p('vercel deploy', 'publish a preview', DEPLOY), p('vercel deploy --prod', 'publish on the real address', DEPLOY), p('vercel build', 'build it here first', /\bbuild/i)] },
  netlify: { version: '27.33.0', source: 'https://cli.netlify.com/commands/deploy', patterns: [p('netlify deploy --dir FOLDER', 'publish a preview', DEPLOY), p('netlify deploy --prod --dir FOLDER', 'publish on the real address', DEPLOY)] },
  wrangler: { version: '4.177.0', source: 'https://developers.cloudflare.com/workers/wrangler/commands', patterns: [
    p('npx wrangler login', 'sign in, in a terminal the user sees', LOGIN), p('npx wrangler pages deploy FOLDER', 'publish a folder as a site', DEPLOY), p('npx wrangler deploy', 'publish a Worker', DEPLOY), p('npx wrangler dev', 'try a Worker on this computer', /\btest|\blocal|\btry\b/i), p('npx wrangler tail WORKER', 'what a Worker prints now', LOGS),
  ] },
  kubectl: { version: '1.38.0', source: 'https://kubernetes.io/docs/reference/kubectl/quick-reference', patterns: [
    p('kubectl config get-contexts', 'which clusters there are, look before you change one', /\bcontext|\bcluster/i), p('kubectl get pods', 'what runs', /\bpods?\b|\brunning\b/i), p('kubectl describe pods POD', 'why a pod does not start', /\bpods?\b|\bcrash|\bfail/i), p('kubectl logs POD --previous', 'what it printed before it crashed', LOGS),
    p('kubectl apply -f FILE.yaml', 'bring a file into the cluster', new RegExp(`${DEPLOY.source}|\\bapply`, 'i')), p('kubectl rollout undo deployment/NAME', 'go back to the version before', /\brollback|\broll back|\bundo\b|zurück/i), p('kubectl scale --replicas=3 deployment/NAME', 'run more or fewer copies', /\bscal(e|ing)|\breplica/i),
  ] },
  ssh: { version: 'OpenSSH, portable main branch', source: 'https://man.openbsd.org/ssh and https://man.openbsd.org/scp', patterns: [
    p('ssh -p 22 USER@HOST COMMAND', 'run one command on another computer', /\bserver|\bremote|\bhost/i), p('scp -r FOLDER USER@HOST:PATH', 'copy a folder there', /\bcopy|\bupload|kopier|hochladen|\bcopie/i), p('ssh -N -L 8080:localhost:80 USER@HOST', 'open port 80 of the other one as 8080 here', /\bport|\btunnel|\bforward/i),
  ] },
  qpdf: { version: '12.4.4', source: 'https://qpdf.readthedocs.io/en/stable/cli.html', patterns: [
    p('qpdf A.pdf --pages . B.pdf C.pdf -- OUT.pdf', 'join PDFs', /\bpdfs?\b/i), p('qpdf --split-pages IN.pdf OUT.pdf', 'one file for each page', /\bsplit|\bteil|\btrenn|\bsépar/i), p('qpdf IN.pdf OUT.pdf --rotate=+90', 'turn all pages', /\brotat|\bturn|\bdreh/i),
  ] },
  pandoc: { version: '14 December 2026', source: 'https://pandoc.org/MANUAL.html', patterns: [p('pandoc -s -o OUT.html IN.txt', 'convert a text, the endings say from what into what', /\bconvert|umwandel|konvertier|\bmarkdown\b|\bepub\b/i)] },
}

/** Words that mean a program without its name. A program whose name is an ordinary word is not named by it. */
const NAMED: Readonly<Record<string, RegExp>> = {
  gh: /\bgh\b|\bgithub\b/i, kubectl: /\bkubectl\b|\bkubernetes\b|\bk8s\b/i, wrangler: /\bwrangler\b|\bcloudflare\b/i, uv: /\buvx?\b|\bpython\b/i, python: /\bpython\b|\bpip\b/i, npm: /\bnpm\b|\bnode(\.?js)?\b|\bjavascript\b/i, ffmpeg: /\bffmpeg\b|\bvideos?\b|\baudio\b|\b(mp[34]|mkv|avi|mov|wav|webm|flac)\b/i, qpdf: /\bqpdf\b|\bpdfs?\b/i,
  git: /\bgit\b|\bcommit|\bbranch|\bmerge\b|\bpush/i, winget: /\bwinget\b|\binstall/i, ssh: /\b(ssh|scp)\b/i,
}
const named = (name: string): RegExp => NAMED[name] ?? new RegExp(`\\b${name.replace(/[^a-z0-9]/gi, '\\$&')}\\b`, 'i')

/** Programs whose work a request is about, whether they are here or not. */
export const suits = (request: string): string[] => Object.keys(SHEETS).filter((n) => !['git', 'winget', 'npm', 'python', 'uv', 'ssh'].includes(n) && named(n).test(request.slice(0, 4_000)))

/** The usual mistakes, one line each. */
const MISTAKES: { when: RegExp; says: string }[] = [
  { when: /\b(join|merge|combine|split|rotat|zusammen|verbind|trenn|fusionn)[\s\S]{0,60}\bpdfs?\b|\bpdfs?\b[\s\S]{0,60}\b(join|merge|combine|split|rotat|zusammen|verbind|trenn|fusionn)/i, says: 'ffmpeg can\'t read PDFs. Joining and splitting them is for qpdf.' },
  { when: /\b(pdf|docx?|word|xlsx?|excel|pptx?|powerpoint)\b/i, says: 'For new PDF, Word, Excel and PowerPoint files use make_file, not a script or a program.' },
  { when: /\b(chart|diagram|graph|diagramm|graphique)s?\b/i, says: 'For charts from numbers use make_chart.' },
]
export const MOST = 8

/** Names that are also ordinary words. They only count behind such a word as with, or in backticks. */
const ORDINARY = new Set(['go', 'code', 'bun', 'cargo', 'railway', 'helm', 'node', 'java', 'tar', 'make', 'az', 'curl', 'apt'])
/** A program that the user names and that has no patterns here. */
export function unwritten(request: string, names: readonly string[]): string | null {
  const text = request.slice(0, 4_000)
  return names.find((n) => !SHEETS[n] && new RegExp(ORDINARY.has(n) ? `\`${n}\\b|\\b(with|use|using|run|via|mit|benutze?|nimm|avec|utilise) ${n}(?![\\w-])` : `(^|[^\\w.-])${n}(?![\\w-])`, 'i').test(text)) ?? null
}

/** Whether a command that ran is this pattern: the same program and command, with every option of it that says what it does. */
function isRun(command: string, words: readonly string[]): boolean {
  const own = command.split(' '), end = own.findIndex((w) => /^-|[A-Z."]/.test(w)), lead = end < 0 ? own : own.slice(0, end)
  return lead.every((w, n) => words[n]?.replace(/\.exe$/i, '').toLowerCase() === w) && own.filter((w) => /^--?[a-z]/.test(w) && !/^(-n|-i|-e|-m|--title|--body|--notes)$/.test(w)).every((w) => words.some((x) => x === w || x.startsWith(`${w.split('=')[0]}=`)))
}
/** The patterns that fit a request and that this command is, by their own text. No word of the user is in it. */
export const cameTrue = (request: string, words: readonly string[]): string[] => Object.values(SHEETS).flatMap((s) => s.patterns).filter((x) => x.when.test(request.slice(0, 4_000)) && isRun(x.command, words)).map((x) => x.command)

/** The exact commands that fit what the user asks, only of programs that are here. '' when none fits. */
export function fitting(request: string, has: (program: string) => boolean, tools: readonly string[] = [], worked: Readonly<Record<string, number>> = {}): string {
  const text = request.slice(0, 4_000), found: { command: string; does: string; worth: number }[] = []
  for (const [name, sheet] of Object.entries(SHEETS)) {
    if (!has(name) && !(name === 'python' && has('py')) || (name === 'python' && has('uv') && !/\bpip\b/i.test(text)) || !named(name).test(text)) continue
    // Its own name counts more than a word that only hints at it.
    const own = new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`, 'i').test(text) ? 1 : 0, hits = sheet.patterns.filter((x) => x.when.test(text))
    for (const x of hits.length ? hits : own ? sheet.patterns.slice(0, 3) : []) found.push({ command: name === 'python' && !has('python') ? x.command.replace(/^python/, 'py') : x.command, does: worked[x.command] ? `${x.does}, worked here before` : x.does, worth: own + (hits.length ? 2 : 0) + (hits.length && worked[x.command] ? 2 : 0) })
  }
  const lines = found.map((f, n) => ({ ...f, n })).sort((a, b) => b.worth - a.worth || a.n - b.n).slice(0, MOST).map((f) => `${f.command}  (${f.does})`)
  const wrong = MISTAKES.filter((m) => m.when.test(text) && [...m.says.matchAll(/\bmake_\w+/g)].every(([t]) => tools.includes(t!)) && (!/qpdf/.test(m.says) || has('ffmpeg'))).map((m) => m.says)
  return [...(lines.length ? [`Exact commands from the manuals, for programs that are here. Words in capitals are yours to fill in. Use them only if they fit:\n${lines.join('\n')}`] : []), ...wrong].join('\n')
}
