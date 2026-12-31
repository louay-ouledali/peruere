import type { AppEvent, FileChange, PlanTask } from '@app/shared'

/** What nobody has looked at yet: files that decide what a check proves. `unsure`: the app couldn't see what was changed. */
interface Doubt { tests: string[]; unsure: boolean }

const TEST_FOLDER = /(^|\/)(tests?|__tests__|specs?|e2e|testing|__snapshots__|__mocks__|fixtures|cypress)\//i
const TEST_NAME = /(^|[._-])(tests?|specs?)([._-][^/]*)?\.\w+$/i, TEST_CLASS = /[a-z0-9](Tests?|Specs?|IT)\.\w+$/
const SETTINGS = new Set('package.json deno.json deno.jsonc bunfig.toml turbo.json nx.json pytest.ini tox.ini setup.cfg setup.py pyproject.toml noxfile.py conftest.py sitecustomize.py makefile gnumakefile justfile cmakelists.txt cargo.toml pom.xml build.gradle build.gradle.kts gradle.properties directory.build.props phpunit.xml phpunit.xml.dist rakefile composer.json go.mod'.split(' '))
const SETTING_NAME = /\.(config|conf|workspace|setup)\.\w+$|^\.[\w-]+rc(\.\w+)?$|^tsconfig[\w.-]*\.json$|^\.mocharc|\.runsettings$/i
const baseOf = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
const isTest = (p: string): boolean => TEST_FOLDER.test(p) || TEST_NAME.test(baseOf(p)) || TEST_CLASS.test(baseOf(p))
const isSetting = (p: string): boolean => SETTINGS.has(baseOf(p).toLowerCase()) || SETTING_NAME.test(baseOf(p))

/** A new package, or another version of one. Such a line can't be a script that does anything. */
const PACKAGE = /^\s*(?:"[^"]+"\s*:\s*"(?:[\^~]|[<>]=?\s?)?\d+(?:\.[\w-]+)*"\s*,?|"(?:d|devD|peerD|optionalD)ependencies"\s*:\s*\{|[{}]\s*,?)?\s*$/
function onlyPackages(c: FileChange): boolean {
  if (baseOf(c.path) !== 'package.json' || c.kind !== 'changed' || !c.diff) return false
  const at = c.diff.indexOf('\n@@')
  return at >= 0 && c.diff.slice(at + 1).split('\n').every((l) => !/^[+-]/.test(l) || PACKAGE.test(l.slice(1)))
}

const wordsIn = (command: string): string[] => command.split(/[\s"'`=;|&()<>,]+/).map((w) => w.replaceAll('\\', '/').replace(/^(\.\/)+/, '').toLowerCase()).filter(Boolean)
/** The words of a check, and those of the scripts it starts through package.json. */
function namedBy(command: string, scripts: Record<string, string>): Set<string> {
  const out = new Set(wordsIn(command))
  if (![...out].some((w) => /^(npm|npx|pnpm|yarn|bun|node)$/.test(w))) return out
  // A set takes in what is added while it is gone through, so scripts that start scripts are followed too.
  for (const w of out) for (const [name, body] of Object.entries(scripts)) if ([w, `pre${w}`, `post${w}`].includes(name.toLowerCase())) for (const x of wordsIn(body)) out.add(x)
  return out
}
function isNamed(path: string, words: Set<string>): boolean {
  const p = path.toLowerCase(), bare = p.replace(/\.\w+$/, '')
  return [...words].some((w) => w === p || p.endsWith(`/${w}`) || (w.includes('/') && (w === bare || bare.endsWith(`/${w}`))) || (w.includes('.') && w.replaceAll('.', '/') === bare))
}
const mentions = (text: string, path: string): boolean => [path, baseOf(path)].some((p) => new RegExp(`(^|[^\\w./-])(?:\\./)?${p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/-])`, 'i').test(text))

/**
 * Which of these changes could make a check pass although the work is wrong. It can't be known for certain what a check reads, so it rather names one too many: the user then looks once.
 * New tests are fine. Tests and settings that were there and are different now are not, whoever asked for it.
 */
export function doubtful(changes: FileChange[], task: Pick<PlanTask, 'title' | 'text' | 'files' | 'check' | 'at'>, scripts: Record<string, string> = {}): string[] {
  const command = task.check?.kind === 'command' ? task.check.text : '', words = namedBy(command, scripts)
  // What only the check itself names was not asked for.
  const asked = `${task.title}\n${command.split('\n').reduce((t, line) => (line.trim() ? t.replaceAll(line.trim(), ' ') : t), task.text)}`
  return changes.filter((c) => {
    if (onlyPackages(c)) return false
    if (c.kind === 'added') return (isSetting(c.path) || isNamed(c.path, words)) && !mentions(asked, c.path)
    if (isTest(c.path) || isSetting(c.path)) return true
    // A program that the check starts is often the very thing the task works on. Then the plan names it.
    return isNamed(c.path, words) && !mentions(task.title, c.path) && !(task.at.files !== undefined && task.files.some((f) => f.toLowerCase() === c.path.toLowerCase()))
  }).map((c) => c.path).sort()
}

/** What is still in doubt in a chat, over all its runs. A task that failed or was stopped leaves its changes behind too, and the check of the next one would rest on them. */
export function doubtIn(events: AppEvent[], except?: string): Doubt {
  const tests = new Set<string>(), lost = new Set<string>()
  let unsure = false
  for (const e of events) {
    if (e.type === 'answer.undone' || e.type === 'answer.redone') for (const f of e.restored) tests.delete(f)
    if (e.type !== 'plan.task') continue
    const { task: t } = e
    // The user settles only what stood at that task.
    if (t.settled) { for (const f of t.settled) tests.delete(f); if (t.unsure) { unsure = false; lost.clear() } continue }
    for (const f of t.tests ?? []) tests.add(f)
    if (t.unsure) unsure = true
    // The app ended in the middle of it, so nobody has compared the files.
    if (t.messageId) { if (t.tests) lost.delete(t.messageId); else if (t.state === 'working') lost.add(t.messageId) }
  }
  if (except) lost.delete(except)
  return { tests: [...tests].sort(), unsure: unsure || lost.size > 0 }
}
