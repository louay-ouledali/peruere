import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { judge } from '../../src/agent/command.ts'
import { split, type ShellKind } from '../../src/agent/lines.ts'
import { rule, weigh } from '../../src/agent/gate.ts'
import { folderProblem, isSecret, Place } from '../../src/agent/place.ts'

let base: string, folder: string, place: Place
beforeAll(() => {
  base = mkdtempSync(path.join(tmpdir(), 'gate-'))
  folder = path.join(base, 'project')
  mkdirSync(path.join(folder, 'src'), { recursive: true })
  mkdirSync(path.join(folder, '.git', 'hooks'), { recursive: true })
  mkdirSync(path.join(base, 'other'))
  mkdirSync(path.join(base, 'app'))
  writeFileSync(path.join(folder, 'src', 'a.ts'), 'x')
  writeFileSync(path.join(base, 'other', 'note.txt'), 'x')
  symlinkSync(path.join(base, 'other'), path.join(folder, 'way-out'), 'junction')
  place = new Place(folder, path.join(base, 'app'))
})
afterAll(() => rmSync(base, { recursive: true, force: true }))

const class_ = (command: string, kind: ShellKind = 'bash'): string => { const v = judge(command, kind, place); return v.risk === 'risky' ? (v.runs ? 'runs' : 'ask') : v.risk }

describe('the working folder', () => {
  it('keeps paths inside and follows links', () => {
    expect(place.look('src/a.ts')).toMatchObject({ inside: true, shown: 'src/a.ts' })
    expect(place.look('new/deep/file.ts')).toMatchObject({ inside: true, shown: 'new/deep/file.ts' })
    expect(place.look('..hidden')).toMatchObject({ inside: true })
    expect(place.look('../other/note.txt').inside).toBe(false)
    expect(place.look('way-out/note.txt').inside).toBe(false)
    expect(place.look('way-out/not-there-yet.txt').inside).toBe(false)
    expect(place.look('../project-two/x').inside).toBe(false)
    expect(place.look('../app/app.db').app).toBe(true)
    expect(place.look('//server/share/x').inside).toBe(false)
    expect(() => place.look('a\0b')).toThrow()
    if (process.platform === 'win32') expect(() => place.look('src/a.ts:hidden')).toThrow()
  })
  it('knows files that may hold secrets', () => {
    for (const f of ['.env', '.env.local', 'a/.ENV', 'key.pem', '.ssh/config', 'id_ed25519', 'credentials.json', '.npmrc', '.env.']) expect(isSecret(f), f).toBe(true)
    for (const f of ['.env.example', 'environment.ts', 'keyboard.ts', 'src/secrets.ts', 'monkey.md']) expect(isSecret(f), f).toBe(false)
  })
  it('refuses folders that are too large or belong to the system', () => {
    const app = path.join(base, 'app')
    expect(folderProblem(folder, app)).toBeNull()
    expect(folderProblem(homedir(), app)).toMatch(/too large/)
    expect(folderProblem(path.parse(folder).root, app)).toMatch(/too large/)
    expect(folderProblem(path.join(base, 'nothing'), app)).toMatch(/not found/)
    expect(folderProblem(path.join(folder, 'src', 'a.ts'), app)).toMatch(/file/)
    expect(folderProblem(app, app)).toMatch(/own data/)
    expect(folderProblem(base, app)).toMatch(/own data/)
    expect(folderProblem('relative', app)).toMatch(/this computer/)
    if (process.platform === 'win32') expect(folderProblem(path.join(process.env.SystemRoot!, 'System32'), app)).toMatch(/Windows/)
  })
})

describe('reading commands', () => {
  it.each([
    'ls -la', 'cat src/a.ts', 'git status', 'git diff --stat', 'git log --oneline -5', 'grep -rn "a b" src', 'rg foo src | head -20', 'cd src && ls', 'node --version', 'npm ls', 'find . -name "*.ts"', "sed -n '1,40p' src/a.ts",
    'cat src/a.ts 2>/dev/null', 'ls nothing 2>&1 | wc -l', 'echo "../../etc"', "grep '../x' src/a.ts", 'cat src/a.ts || true', 'git branch',
  ])('only shows: %s', (c) => expect(class_(c)).toBe('read'))
  it.each(['mkdir -p src/new', 'touch b.ts', 'cp src/a.ts src/b.ts', 'echo hi > note.txt', 'ls >> list.txt', 'git add src', 'echo a | tee b.txt'])('changes files of the folder: %s', (c) => expect(class_(c)).toBe('change'))
  it.each([
    `node -e "import { total } from './src/a.ts'; console.log(total([{id: 'pen', price: 333, amount: 1}], 'FR'))"`, `node -e "console.log(333 / 100, process.env.PORT)"`, `python -c "print({'a': 1, 'b': [2, 3]})"`, `node -e "fetch('http://localhost:3000/a').then((r) => console.log(r.status))"`, `node -p "/a:b/.exec('a:b')"`,
  ])('runs a short program: %s', (c) => expect(class_(c)).toBe('runs'))
  it.each([
    `node -e "fetch('https://example.com', { method: 'POST' })"`, `node -e "require('child_process').execSync('ls')"`, `python -c "import subprocess; subprocess.run(['ls'])"`, `python -c "import os; os.system('ls')"`, `node -e "require('fs').readFileSync('.env')"`, `node -e "require('fs').readFileSync('keys/id_ed25519', 'utf8')"`, `node -e "require('fs').rmSync('.git/config')"`,
    `node -e "require('fs').rmSync(require('path').join('..', 'other'))"`, `python -c "open('/etc/passwd')"`, `node -p "require('fs').readdirSync('/c/')"`, `node -e "require('fs').rmSync('C:/x')"`, `node -e "eval(x)"`, `python -c "exec(input())"`, `node -e "Buffer.from('cm0=', 'base64')"`, `node -e "1" ../other/note.txt`,
  ])('asks before a short program that does more: %s', (c) => { expect(class_(c)).toBe('ask'); expect(judge(c, 'bash', place).keys, c).toBeNull() })
  it('knows a tool that the project already has', () => {
    const bin = path.join(folder, 'node_modules', '.bin')
    mkdirSync(bin, { recursive: true })
    writeFileSync(path.join(bin, 'tsc'), '')
    try {
      expect(judge('npx tsc --noEmit', 'bash', place)).toMatchObject({ runs: true, keys: ['npx tsc'] })
      for (const c of ['npx vitest', 'npx -y tsc', 'npx tsc@latest', 'npx --package=x tsc', 'npx ../tsc', 'npx -p x tsc']) expect(class_(c), c).toBe('ask')
    } finally { rmSync(path.join(folder, 'node_modules'), { recursive: true, force: true }) }
  })
  it.each(['npm test', 'npm run build', 'npx --version && npm test', 'node src/a.ts', 'python -m pytest', 'cargo build', 'tsc --noEmit', 'git commit -m "x"', 'rm src/a.ts', 'node --test', 'node -e "console.log(1)"', './build.sh', 'cd src && npm test'])('runs the project: %s', (c) => expect(class_(c)).toBe('runs'))
  it.each([
    // Leaves the folder.
    'cat ../other/note.txt', 'cat /etc/passwd', 'ls ~', 'cat ~/.ssh/id_rsa', 'cd .. && cat other/note.txt', 'cd ..; rm -rf other', 'cp src/a.ts ../other/', 'echo x > ../other/note.txt', 'echo x >../other/n', 'cat way-out/note.txt', 'node ../other/x.js',
    'cat --file=../other/note.txt', 'node -e "require(\'fs\').rmSync(\'../other\')"', 'cat C:/Windows/win.ini', '/bin/ls', 'cat //server/share/x', 'cd src && cat ../../other/note.txt',
    // Secrets, git internals, the app's own data.
    'cat .env', 'cat src/../.env', 'cp .env a.txt', 'echo x > .git/hooks/pre-commit', 'cat ../app/app.db',
    // Hides something the reader can't see.
    'echo $(rm -rf src)', 'echo `whoami`', 'echo "$(whoami)"', 'cat $HOME/x', 'cat "$HOME/x"', 'ls & rm -rf src', '(rm -rf src)', '{ ls; }', 'cat <(ls)', 'cat << EOF\nx\nEOF', 'X=1 npm test', 'ls # x\nrm -rf src', "echo 'open", 'ls\u200b', 'l* src', 'ls > ', "$'\\x72m' -rf src",
    // More than it seems.
    'find . -delete', 'find . -exec rm {} +', 'sort -o src/a.ts src/a.ts', 'rg --pre sh x', 'git diff --output=x', 'sed -i s/a/b/ src/a.ts', 'git grep -Osh x', 'sort --compress-program=sh src/a.ts',
    // Deletes a lot, or can't be undone.
    'rm -rf src', 'rm -r src', 'rm *', 'git reset --hard', 'git clean -fd', 'git checkout .', 'git push', 'git push --force', 'git branch -D x', 'git -c core.pager=sh log', 'git config core.hooksPath x', 'git stash',
    // Internet, or a program nobody knows.
    'curl https://example.com', 'npm install left-pad', 'npx create-thing', 'pip install x', 'npm publish', 'sudo ls', 'bash x.sh', 'sh -c "rm -rf src"', 'env rm src/a.ts', 'xargs rm', 'powershell -c ls', 'cmd /c del x', 'reg add HKCU', 'shutdown /s', 'nvidia-smi', 'ssh host', 'eval ls', 'source x', 'exec ls', 'npm test --prefix ../other', 'ls; curl https://example.com',
    // The same short name is another program elsewhere, or it does more than it shows.
    'sc delete Spooler', 'sc.exe config x', 'del x', 'write', 'rm', 'npm run deploy', 'make publish', 'npm run release:all', 'npm run dev -- --host', 'python -m http.server',
  ])('has to be asked: %s', (c) => expect(class_(c)).toBe('ask'))

  it.each([
    ['Get-ChildItem -Recurse src', 'read'], ['Get-Content src\\a.ts | Select-Object -First 5', 'read'], ['npm test', 'runs'], ['New-Item -ItemType Directory src\\new', 'change'], ["Set-Content 'b.txt' 'it''s'", 'change'],
    ['Remove-Item src\\a.ts', 'runs'], ['Remove-Item -Recurse src', 'ask'], ['Remove-Item src -r -fo', 'ask'], ['Get-Content ..\\other\\note.txt', 'ask'], ['Get-Content Env:PATH', 'ask'], ['Get-ChildItem HKLM:\\SOFTWARE', 'ask'], ['iex "ls"', 'ask'], ['& "ls"', 'ask'],
    ['Invoke-WebRequest https://example.com', 'ask'], ['Get-Content $env:TEMP', 'ask'], ['echo "$(ls)"', 'ask'], ['ls | % { rm $_ }', 'ask'], ['Start-Process calc', 'ask'], ['Get-Content `\nx', 'ask'], ['Get-Content \u2018..\\other\\note.txt\u2019', 'ask'], ['New-Item -ItemType SymbolicLink -Path x -Target ..', 'ask'],
    ['Get-Content -Path:..\\other\\note.txt', 'ask'], ['[IO.File]::ReadAllText("x")', 'ask'], ['Get-Content --% ..\\other', 'ask'], ['gci -Recurse | ri', 'ask'], ['sc.exe delete x', 'ask'], ['sc b.txt x', 'change'],
  ] as const)('reads PowerShell: %s is %s', (c, want) => expect(class_(c, 'powershell')).toBe(want))

  it.each([
    'git log --pretty=format:"%h %s" -5', 'git show HEAD:src/a.ts', 'git diff main..feature -- src/a.ts', 'git log --oneline --graph --all -20', 'git --no-pager diff --stat HEAD~1', 'git tag -l', 'git tag', 'git branch -a', 'git branch --show-current', 'git remote -v', 'git status -sb', 'git status --porcelain', 'git blame -L 1,5 src/a.ts', 'git ls-files src', 'git rev-parse --short HEAD', 'git show --stat',
    'git diff --stat', '[ -f src/a.ts ] && echo yes', 'test 1 -eq 1', 'cd src && ls && cd ..', 'ls && cd src && ls | head', 'ls; echo "done: $?"', 'git branch --contains HEAD', 'git config --get user.name', 'git worktree list', "sed -n '/a/,/b/p' src/a.ts", 'jq .scripts package.json', 'sha256sum src/a.ts', 'hostname',
    'date', 'date +%F', 'test -f src/a.ts && echo yes', 'command -v node', "find . -type f -not -path '*/.git/*' -name '*.ts'", 'ls /dev/null', 'head -20 src/a.ts', 'tail -n +5 src/a.ts', 'cat -n src/a.ts | sed -n 5,9p', 'ls -la src/*.ts', 'cat src/*.ts | wc -l', "grep -rnE 'a|b' src --include='*.ts'", 'grep -n -A3 x src/a.ts', 'diff src/a.ts src/a.ts', 'sort src/a.ts | uniq -c | sort -rn | head', 'du -sh src', 'tree -L 2 src', 'npm ls --depth=0', 'npm run', 'which node', 'wc -l src/a.ts', 'cut -d: -f1 src/a.ts', 'stat src/a.ts',
  ])('is harmless, and people use it every day: %s', (c) => expect(class_(c)).toBe('read'))
  it.each(['npm run test:unit', 'npm run -s build', 'npm run build -w packages/web', 'npm test -- src/a.test.ts', 'pytest tests/a.py::test_one -q', 'npx --version; make test', 'cargo test', 'go test ./...', 'git commit -am "fix: the tax, again"', 'git switch -c feature/x', 'vitest run -t "a b"', 'eslint src --fix', 'pnpm test --watch'])('runs the project, every day: %s', (c) => expect(class_(c)).toBe('runs'))
  it.each(['git add -A', 'git add src/a.ts && git status', 'cp -r src lib', 'mkdir -p src/x && touch src/x/y.ts', 'mv src/a.ts src/b.ts', 'git branch feature', 'echo "a > b" >> notes.md'])('changes the folder, every day: %s', (c) => expect(class_(c)).toBe('change'))
  it.each([
    'ls && cd src && ls; cat ../x', 'false && cd src; ls ..', 'ls && cd ..', 'mkdir x && cd src && ls', 'git config user.name x', 'git config --get http.extraheader', "jq '$ENV' package.json", 'jq -n env', "sed -n '/a/w x' src/a.ts", "sed -n '/a/p;w x' src/a.ts", '[ -f ../x ]', 'yarn --version && cargo publish', 'printf -v x y',
    'date 12252026', 'date -s now', 'date -u 12252026', 'npm test --script-shell=./x', 'npm run build --prefix ../other', 'npm --node-options=x test', 'git tag -d v1', 'git tag -f v1', 'git branch -f main x', 'git branch -m x', 'git log -L1,5:src/a.ts', 'git diff --no-index a b', 'git show HEAD:../other/x', 'git show HEAD:.env', 'git commit -F ../other/note.txt', 'git commit --amend --no-edit', 'git commit -nm x', 'git commit --no-verify -m x', 'git switch -C main', 'git switch --discard-changes main', 'git --git-dir=src status', 'git -C src status',
    'ls -L way-out', 'cat src/a.ts src/[', 'cat .[]e]nv', 'cat .[[:alpha:]]nv', 'go test ../...', 'sort src/a.ts --output src/a.ts', 'tree -o x', 'tee ../x', 'uv run --with x y', 'pip list --format json', 'go run x@latest', 'npm explain x --prefix ../other', 'find -L .', 'find . -fprintf x y', 'find . -newer ../other/note.txt', 'cp -r . ../x', 'cp -rs src lib', 'cp -l src/a.ts b', 'echo way-out/*', 'command rm src/a.ts', 'printf x > .git/config', 'git log --output=x', 'git diff --ext-diff', 'git grep --open-files-in-pager=sh x', 'npm run', 'ls -la\u00a0/etc',
  ].filter((c) => c !== 'npm run'))('has to be asked too: %s', (c) => expect(class_(c)).toBe('ask'))
  it.each([
    'Get-ChildItem', 'gci src -Recurse -File | Select-Object -First 20', 'Get-Content src/a.ts -TotalCount 20', 'Get-Content -Path src\\a.ts | Select-Object -Skip 5 -First 10', 'gc src/a.ts | Measure-Object -Line', "Select-String -Path src/*.ts -Pattern 'x'", 'Test-Path src/a.ts', 'git status; git diff --stat', 'git log --oneline -5', 'Get-Content src/a.ts > $null', 'node --version', 'Get-Command node', 'dir src | sort Name', 'gci src | Select-Object Name, Length', 'gci src | Where-Object Name -like *.ts | select Name', 'npm --version | Out-Null', 'Write-Host hi there', 'Get-Process node', 'gc src/a.ts, src\\a.ts',
  ])('is harmless in PowerShell, and people use it every day: %s', (c) => expect(class_(c, 'powershell')).toBe('read'))
  it('finds the git settings from a part of the repository and from a second copy', () => {
    const repo = path.join(base, 'repo'), copy = path.join(base, 'copy')
    mkdirSync(path.join(repo, '.git', 'worktrees', 'copy'), { recursive: true })
    mkdirSync(path.join(repo, 'part'))
    mkdirSync(copy)
    writeFileSync(path.join(copy, '.git'), `gitdir: ${path.join(repo, '.git', 'worktrees', 'copy')}`)
    writeFileSync(path.join(repo, '.git', 'worktrees', 'copy', 'commondir'), '../..\n')
    const both = (c: string): string[] => [path.join(repo, 'part'), copy].map((d) => judge(c, 'bash', new Place(d)).risk)
    writeFileSync(path.join(repo, '.git', 'config'), '[remote "origin"]\n\turl = https://example.com/x.git\n')
    expect(both('git remote -v')).toEqual(['read', 'read'])
    writeFileSync(path.join(repo, '.git', 'config'), '[remote "origin"]\n\turl = https://me:made-up@example.com/x.git\n')
    expect(both('git remote -v')).toEqual(['risky', 'risky'])
  })
  it('asks before showing history when git knows a file with secrets, not when it only knows the example', () => {
    const at = path.join(base, 'history')
    mkdirSync(path.join(at, '.git'), { recursive: true })
    writeFileSync(path.join(at, '.env'), 'KEY=made-up')
    const index = (name: string): void => writeFileSync(path.join(at, '.git', 'index'), Buffer.concat([Buffer.from('DIRC\0\0\0\x02\0\0\0\x01', 'latin1'), Buffer.alloc(62), Buffer.from(`${name}\0\0`)]))
    index('.env.example')
    expect(judge('git diff', 'bash', new Place(at)).risk).toBe('read')
    index('.env')
    expect(judge('git diff', 'bash', new Place(at))).toMatchObject({ risk: 'risky', why: expect.stringMatching(/passwords or keys/) })
    expect(judge('git log --oneline', 'bash', new Place(at)).risk).toBe('read')
  })
  it.each(['gc src/a.ts, ..\\other\\note.txt', 'gc "src/a.ts","..\\other\\note.txt"', 'gc src/a.ts ,..\\other\\note.txt', 'git add src/a.ts, x', 'sc src/a.ts, ..\\x y', 'gci src | ? Name -like x', 'copy "-ea" ..\\x', 'copy -"ea" ..\\x', 'gc -Path:..\\x', "gc -Path:'..\\x'"])('has to be asked in PowerShell: %s', (c) => expect(class_(c, 'powershell')).toBe('ask'))
  it('leaves the ports and other devices of the computer alone', () => {
    if (process.platform !== 'win32') return
    for (const c of ['echo x > com3', 'cat src/LPT1.txt', 'echo x > nul', 'cp src/a.ts prn']) expect(class_(c), c).toBe('ask')
    expect(() => place.look('src/com1')).toThrow()
    expect(place.look('src/common.ts').inside && place.look('src/console.ts').inside && place.look('null.ts').inside).toBe(true)
  })
  it('does not take a file name for an option', () => {
    const at = path.join(base, 'names')
    mkdirSync(at)
    writeFileSync(path.join(at, 'a.txt'), 'x')
    const there = new Place(at)
    expect(judge('sort *', 'bash', there).risk).toBe('read')
    writeFileSync(path.join(at, '--output=a.txt'), 'x')
    expect(judge('sort *', 'bash', there).risk).toBe('risky')
    expect(judge('sort ./*', 'bash', there).risk).toBe('read')
  })
  it('sees when a search or a pattern would open a file with secrets', () => {
    const at = path.join(base, 'with-secrets')
    mkdirSync(path.join(at, 'packages', 'web'), { recursive: true })
    writeFileSync(path.join(at, 'packages', 'web', '.env'), 'x')
    writeFileSync(path.join(at, 'server.pem'), 'x')
    const there = new Place(at)
    const risk = (c: string, kind: ShellKind = 'bash'): string => judge(c, kind, there).risk
    for (const c of ['grep -r KEY .', 'grep -rn "" packages', 'rg --hidden KEY', 'rg -uu KEY', 'cat *', 'cat *.pem', 'cat packages/web/.e*', 'rg KEY', 'git grep KEY', 'cat *.p?m', 'cat [s]erver.pem', "grep -r --include='.env*' KEY ."]) expect(risk(c), c).toBe('risky')
    for (const c of ['gci -r | sls KEY', 'gc packages\\web\\*', 'sls KEY *']) expect(risk(c, 'powershell'), c).toBe('risky')
    for (const c of ["grep -rn --include='*.ts' KEY .", 'rg KEY packages', "rg KEY -g '*.ts'", 'grep -rn KEY packages/api', 'ls *.md', 'cat packages/web/*']) expect(risk(c), c).toBe('read')
    expect(there.scan().secrets.sort()).toEqual(['packages/web/.env', 'server.pem'])
  })
  it('cuts a line the way the shell does', () => {
    expect(split(`echo "a b" 'c d'e\\ f | wc -l > out.txt`, 'bash')).toEqual([{ words: ['echo', 'a b', 'c de f'], wild: [false, false, false], writes: [], after: '' }, { words: ['wc', '-l'], wild: [false, false], writes: ['out.txt'], after: '|' }])
    expect(split('a *.ts "*" && b |\n c', 'bash')).toMatchObject([{ wild: [false, true, false] }, { after: '&&' }, { words: ['c'], after: '|' }])
    expect(split(`echo 'it''s' "a""b" c:\\x`, 'powershell')).toMatchObject([{ words: ['echo', "it's", 'a"b', 'c:\\x'], writes: [] }])
  })
  it('remembers by command, never by a whole program that can do anything', () => {
    expect(judge('npm run build && npm test', 'bash', place).keys).toEqual(['npm run build', 'npm test'])
    expect(judge('npm run build', 'bash', place).keys).toEqual(['npm run build'])
    for (const c of ['node -e "1"', 'rm src/a.ts', 'curl https://example.com', 'bash x.sh', 'cat ../other/note.txt', 'git push', 'npm test > ../other/x']) expect(judge(c, 'bash', place).keys, c).toBeNull()
  })
  it('reads a very long line quickly', () => {
    const t = performance.now()
    judge(`echo ${'a'.repeat(200_000)} ${'"b" '.repeat(20_000)}`, 'bash', place)
    expect(performance.now() - t).toBeLessThan(1_000)
  })
})

describe('the gate', () => {
  const none = new Set<string>()
  const ruling = (wish: Parameters<typeof weigh>[0], allowed = none): string[] => (['read-only', 'ask-always', 'ask-risky', 'free-in-folder'] as const).map((l) => rule(l, weigh(wish, place, 'bash'), allowed))
  it('follows the four levels', () => {
    expect(ruling({ tool: 'read_file', path: 'src/a.ts' })).toEqual(['go', 'go', 'go', 'go'])
    expect(ruling({ tool: 'edit_file', path: 'src/a.ts' })).toEqual(['refuse', 'ask', 'go', 'go'])
    expect(ruling({ tool: 'run_command', command: 'npm test' })).toEqual(['refuse', 'ask', 'ask', 'go'])
    expect(ruling({ tool: 'run_command', command: 'git push' })).toEqual(['refuse', 'ask', 'ask', 'ask'])
    expect(ruling({ tool: 'read_file', path: '../other/note.txt' })).toEqual(['refuse', 'ask', 'ask', 'ask'])
    expect(ruling({ tool: 'read_file', path: '.env' })).toEqual(['refuse', 'ask', 'ask', 'ask'])
    expect(ruling({ tool: 'write_file', path: '.git/hooks/pre-commit' })).toEqual(['refuse', 'ask', 'ask', 'ask'])
  })
  it('lets a remembered command go, and only that one', () => {
    const allowed = new Set(['npm run build'])
    expect(ruling({ tool: 'run_command', command: 'npm run build' }, allowed)).toEqual(['refuse', 'ask', 'go', 'go'])
    expect(ruling({ tool: 'run_command', command: 'npm run build && git push' }, allowed)).toEqual(['refuse', 'ask', 'ask', 'ask'])
    expect(ruling({ tool: 'run_command', command: 'npm run build && npm test' }, allowed)[2]).toBe('ask')
    expect(ruling({ tool: 'run_command', command: 'npm run build > ../other/x' }, allowed)[2]).toBe('ask')
  })
})
