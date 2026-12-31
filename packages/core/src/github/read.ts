import { best } from '../web/passages.ts'
import { Refused } from '../web/net.ts'
import { Missing, NoLogin, WHERE, type Api } from './api.ts'
import { spotOf, type Spot } from './names.ts'

/** What one look brought: text for the model, and the pages at github.com it comes from. */
export interface Seen { text: string; pages: { address: string; title: string }[] }
export interface Room { max: number; signal?: AbortSignal }
interface Repo { full_name: string; name: string; description: string | null; language: string | null; stargazers_count: number; forks_count: number; open_issues_count: number; pushed_at: string | null; license: { spdx_id?: string; name?: string } | null; default_branch: string; topics?: string[]; homepage: string | null; archived: boolean; fork: boolean; private: boolean; html_url: string; size: number; permissions?: { push?: boolean } }
interface Person { login: string; name: string | null; type: string; bio: string | null; description?: string | null; company: string | null; location: string | null; blog: string | null; public_repos: number; followers: number; created_at: string; html_url: string }
interface Issue { number: number; title: string; state: string; user: { login: string } | null; created_at: string; comments: number; body: string | null; labels: { name: string }[]; pull_request?: unknown; html_url: string }
interface Release { tag_name: string; name: string | null; published_at: string | null; prerelease: boolean; body: string | null; assets: { name: string; size: number }[] }

const SITE = 'https://github.com', PAGE = 100, PAGES = 15
const day = (t: string | null | undefined): string => t?.slice(0, 10) ?? ''
const flat = (t: string | null | undefined, most = 200): string => { const s = (t ?? '').replace(/\s+/g, ' ').trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s }
const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
const licence = (r: Repo): string => (r.license ? (r.license.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : r.license.name ?? '') : '')
const size = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
const query = (q: Record<string, string | number>): string => new URLSearchParams(Object.entries(q).map(([k, v]): [string, string] => [k, String(v)])).toString()
const line = (r: Repo, name = r.full_name): string => `- ${name}: ${[r.language, `${count(r.stargazers_count, 'star')}`, r.pushed_at && `last change ${day(r.pushed_at)}`, licence(r) ? `licence ${licence(r)}` : 'no licence named', r.private && 'private', r.fork && 'a copy of another', r.archived && 'archived'].filter(Boolean).join(', ')}${r.description ? `. ${flat(r.description)}` : ''}`
/** README files hold much that only a browser shows. */
export function words(markdown: string): string {
  return markdown.replace(/<!--[\s\S]*?-->/g, '').replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/<(?:img|source|br|hr)\b[^>]*>/gi, '').replace(/<\/?(?:p|div|a|picture|center|h\d|table|tr|td|th|tbody|thead|sub|sup|details|summary|b|i|strong|em|span|ul|li|ol|kbd)\b[^>]*>/gi, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
}
/** As much of a long list as fits, and all names of the rest. When not even the names fit, they come in parts, and it says so. */
function list(lines: string[], names: string[], room: number, part = 1): string {
  const all = names.join(', ').length
  let used = all + 40, n = 0
  while (n < lines.length && (used += lines[n]!.length + 1 - (names[n]?.length ?? 0) - 2) <= room) n++
  if (all + 40 <= room) { const rest = names.slice(n); return `${lines.slice(0, n).join('\n')}${rest.length ? `${n ? `\nAnd ${rest.length} more, only by name` : 'Only the names fit'}: ${rest.join(', ')}` : ''}` }
  const parts: string[][] = [[]]
  let long = 0
  for (const x of names) { if (long + x.length + 2 > room - 120) { parts.push([]); long = 0 } parts.at(-1)!.push(x); long += x.length + 2 }
  const at = Math.min(Math.max(1, part), parts.length)
  return `Only the names fit, in ${parts.length} parts. This is part ${at}${at < parts.length ? `, read the next with part ${at + 1}` : ''}: ${parts[at - 1]!.join(', ')}`
}

/** Whether something is asked that GitHub can't sort by. */
const GROWTH = /\b(?:trending|fastest|rising|most stars? (?:this|in|today|last)|(?:stars?|popular|growth|growing)\b[^.?!]{0,30}\b(?:this|last) (?:week|month|year))\b/i
const NO_GROWTH = 'GitHub can\'t sort by how many stars a project won in some days, so nothing here says that. What it can do: projects created since a day, sorted by their stars, such as “created:>2026-12-01 sort:stars”. Say it that way to the user, and never guess who grew the most.'
export class Reader {
  #api: Api
  constructor(api: Api) { this.#api = api }

  /** An address of github.com. */
  async at(s: Spot, find: string | undefined, part: number, r: Room): Promise<Seen> {
    if (!s.name) return this.person(s.owner, r, part)
    if (s.part === 'issue') return this.issue(s.owner, s.name, s.number!, r)
    if (s.part === 'issues') return this.issues(s.owner, s.name, find, r)
    if (s.part === 'releases') return this.releases(s.owner, s.name, r)
    if (s.part === 'blob' || s.path || s.part === 'tree') return this.file(s.owner, s.name, s.path ?? '', s.ref, find, part, r)
    return this.repository(s.owner, s.name, r)
  }

  async find(what: string, r: Room): Promise<Seen> {
    const q = flat(what, 200), one = /^[\w-]+$/.test(q)
    const [repos, people] = await Promise.all([
      this.#api.json<{ total_count: number; items: Repo[] }>(`/search/repositories?${query({ q, per_page: 20 })}`, r),
      one || /\s/.test(q) ? this.#api.json<{ total_count: number; items: { login: string; type: string }[] }>(`/search/users?${query({ q, per_page: 10 })}`, r).catch((e: unknown) => { if (e instanceof Refused) return null; throw e }) : null,
    ])
    const { items } = repos, who = people?.items ?? []
    const text = [
      items.length ? `${count(repos.total_count, 'repository', 'repositories')} found${repos.total_count > items.length ? `, the ${items.length} that fit best` : ''}:\n${list(items.map((x) => line(x)), items.map((x) => x.full_name), r.max - 600)}` : `No repository found for “${q}”. Try fewer or other words.`,
      repos.total_count < 3 && /\s/.test(q) ? 'GitHub finds only what has all these words in its name or description. Fewer words find more.' : '',
      who.length ? `${count(people!.total_count, 'person or group', 'people and groups')} found${people!.total_count > who.length ? `, the first ${who.length}` : ''}: ${who.map((p) => p.login).join(', ')}` : '',
      GROWTH.test(what) ? NO_GROWTH : '',
    ].filter(Boolean).join('\n\n')
    return { text, pages: items.slice(0, 6).map((x) => page(x.full_name, x.description)) }
  }
  async person(name: string, r: Room, part = 1): Promise<Seen> {
    const p = await this.#api.json<Person>(`/users/${name}`, r), all: Repo[] = [], pages = Math.min(PAGES, Math.ceil(p.public_repos / PAGE))
    // Four at a time: GitHub doesn't like many questions at once.
    for (let i = 1; i <= pages; i += 4) all.push(...(await Promise.all(Array.from({ length: Math.min(4, pages - i + 1) }, (_, n) => this.#api.json<Repo[]>(`/users/${name}/repos?${query({ per_page: PAGE, sort: 'pushed', page: i + n })}`, r)))).flat())
    const top = all.length > 30 ? `\nMost stars: ${all.toSorted((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 5).map((x) => `${x.name} (${x.stargazers_count.toLocaleString('en-US')})`).join(', ')}` : ''
    const about = [`${p.login}${p.name ? ` (${flat(p.name)})` : ''}, ${p.type === 'Organization' ? 'a group' : 'a person'} at GitHub since ${day(p.created_at)}`, flat(p.bio ?? p.description), [p.company && `Works at: ${flat(p.company)}`, p.location && `Place: ${flat(p.location)}`, p.blog && `Website: ${flat(p.blog)}`].filter(Boolean).join('. '), count(p.followers, 'follower')].filter(Boolean).join('\n')
    const got = all.length === p.public_repos ? '' : ` These are ${all.length} of them.`
    return { text: `${about}\n\n${count(p.public_repos, 'public repository', 'public repositories')}, the last changed first.${got}${top}\n${list(all.map((x) => line(x, x.name)), all.map((x) => x.name), r.max - about.length - top.length - 200, part)}`, pages: [page(p.login, p.name)] }
  }
  async #repo(owner: string, name: string, r: Room): Promise<Repo> { return this.#api.json<Repo>(`/repos/${owner}/${name}`, r) }
  async repository(owner: string, name: string, r: Room): Promise<Seen> {
    const x = await this.#repo(owner, name, r), at = `/repos/${owner}/${name}`, soft = async <T>(path: string): Promise<T | null> => { try { return await this.#api.json<T>(path, r) } catch (e) { if (e instanceof Refused) return null; throw e } }
    const [langs, tree, commits, releases, readme] = await Promise.all([
      soft<Record<string, number>>(`${at}/languages`), soft<{ tree: { path: string; type: string }[]; truncated: boolean }>(`${at}/git/trees/${encodeURIComponent(x.default_branch)}?recursive=1`),
      soft<{ sha: string; commit: { message: string; author: { name: string; date: string } | null } }[]>(`${at}/commits?per_page=8`), soft<Release[]>(`${at}/releases?per_page=5`), this.#readme(owner, name, x, r),
    ])
    const sum = Object.values(langs ?? {}).reduce((a, b) => a + b, 0), share = Object.entries(langs ?? {}).slice(0, 8).map(([l, n]) => `${l} ${Math.max(1, Math.round((n / sum) * 100))}%`).join(', ')
    const head = [
      line(x).slice(2), x.topics?.length ? `Topics: ${x.topics.join(', ')}` : '', x.homepage ? `Website: ${flat(x.homepage)}` : '',
      `Main branch: ${x.default_branch}. ${count(x.forks_count, 'copy', 'copies')}, ${count(x.open_issues_count, 'open issue or pull request', 'open issues and pull requests')}.`, share ? `Languages: ${share}` : '',
      commits?.length ? `Last commits:\n${commits.map((c) => `- ${day(c.commit.author?.date)} ${c.sha.slice(0, 7)} ${flat(c.commit.message.split('\n')[0], 120)} (${flat(c.commit.author?.name, 40)})`).join('\n')}` : '',
      releases ? (releases.length ? `Last releases: ${releases.map((y) => `${y.tag_name} (${day(y.published_at)}${y.prerelease ? ', a trial' : ''})`).join(', ')}` : 'No releases.') : '',
    ].filter(Boolean).join('\n')
    const files = tree ? shape(tree.tree, tree.truncated, Math.max(600, Math.floor(r.max * 0.25))) : 'The list of files could not be had.', left = Math.max(800, r.max - head.length - files.length - 200)
    const about = readme === null ? 'There is no README.' : `README:\n${readme.length > left ? `${readme.slice(0, left)}\n[The README goes on. Read it whole with do "file".]` : readme}`
    return { text: `${head}\n\n${files}\n\n${about}`, pages: [page(x.full_name, x.description)] }
  }
  async #readme(owner: string, name: string, x: Repo, r: Room): Promise<string | null> {
    // The usual names cost no question.
    const raw = x.private ? null : await this.#api.raw(owner, name, x.default_branch, 'README.md', r.signal).catch((e: unknown) => { if (e instanceof Refused) return null; throw e })
    if (raw) return words(raw.toString('utf8'))
    try { return words((await this.#api.get(`/repos/${owner}/${name}/readme`, { ...r, accept: 'application/vnd.github.raw+json' })).toString('utf8')) } catch (e) { if (e instanceof Refused) return null; throw e }
  }
  /** A file, or what lies in a folder. */
  async file(owner: string, name: string, path: string, ref: string | undefined, find: string | undefined, part: number, r: Room): Promise<Seen> {
    const p = path.replaceAll('\\', '/').replace(/^\.?\/+|\/+$/g, ''), at = p.split('/').map(encodeURIComponent).join('/')
    if (p.split('/').some((x) => x === '..' || x === '.')) throw new Refused('This is no path in a repository.')
    let data = p ? await this.#api.raw(owner, name, ref ?? 'HEAD', p, r.signal) : null
    const where = `${SITE}/${owner}/${name}/${data ? 'blob' : 'tree'}/${encodeURIComponent(ref ?? 'HEAD')}${at && `/${at}`}`
    if (!data) {
      const got = await this.#api.json<{ type: string; content?: string; size: number } | { name: string; type: string; size: number }[]>(`/repos/${owner}/${name}/contents/${at}${ref ? `?${query({ ref })}` : ''}`, r)
      if (Array.isArray(got)) {
        const sorted = got.toSorted((a, b) => Number(b.type === 'dir') - Number(a.type === 'dir') || a.name.localeCompare(b.name)), names = sorted.map((x) => (x.type === 'dir' ? `${x.name}/` : x.name))
        return { text: `${p || 'The top folder'} of ${owner}/${name} holds ${count(got.length, 'thing')}:\n${list(sorted.map((x, i) => `- ${names[i]}${x.type === 'dir' ? '' : ` (${size(x.size)})`}`), names, r.max - 200)}`, pages: [{ address: where, title: `${owner}/${name}${p && `/${p}`}` }] }
      }
      data = got.content ? Buffer.from(got.content, 'base64') : await this.#api.get(`/repos/${owner}/${name}/contents/${at}${ref ? `?${query({ ref })}` : ''}`, { ...r, accept: 'application/vnd.github.raw+json' })
    }
    const pages = [{ address: where.replace('/tree/', '/blob/'), title: `${owner}/${name}/${p}` }]
    if (data.subarray(0, 8_000).includes(0)) return { text: `${p} is ${size(data.length)} and no text. It can be had with do "download".`, pages }
    const text = data.toString('utf8'), room = Math.max(800, r.max - 300)
    if (find) return { text: `The places in ${p} that fit “${flat(find)}” best:\n${best(text.split(/\n{2,}/), find, room).join('\n…\n')}`, pages }
    const of = Math.max(1, Math.ceil(text.length / room)), n = Math.min(Math.max(1, part), of)
    return { text: `${p}, ${count(text.split('\n').length, 'line')}${of > 1 ? `, part ${n} of ${of}` : ''}:\n${text.slice((n - 1) * room, n * room)}`, pages }
  }
  async issues(owner: string, name: string, find: string | undefined, r: Room): Promise<Seen> {
    const show = (i: Issue): string => `- #${i.number} ${flat(i.title, 160)} (${i.pull_request ? 'pull request' : 'issue'}, ${i.state}, ${day(i.created_at)}, by ${i.user?.login ?? 'somebody'}, ${count(i.comments, 'answer')}${i.labels.length ? `, ${i.labels.map((l) => l.name).join(', ')}` : ''})`, pages = [{ address: `${SITE}/${owner}/${name}/issues`, title: `Issues of ${owner}/${name}` }]
    if (find) {
      const s = await this.#api.json<{ total_count: number; items: Issue[] }>(`/search/issues?${query({ q: `${flat(find)} repo:${owner}/${name}`, per_page: 30 })}`, r)
      return { text: `${count(s.total_count, 'issue or pull request', 'issues and pull requests')} in ${owner}/${name} for “${flat(find)}”${s.total_count > s.items.length ? `, the ${s.items.length} that fit best` : ''}:\n${list(s.items.map(show), s.items.map((i) => `#${i.number}`), r.max - 200)}`, pages }
    }
    const [x, some] = await Promise.all([this.#repo(owner, name, r), this.#api.json<Issue[]>(`/repos/${owner}/${name}/issues?${query({ state: 'open', per_page: PAGE })}`, r)])
    const all = [...some]
    for (let i = 2; i <= 3 && all.length < x.open_issues_count && some.length === PAGE; i++) all.push(...await this.#api.json<Issue[]>(`/repos/${owner}/${name}/issues?${query({ state: 'open', per_page: PAGE, page: i })}`, r))
    const total = Math.max(x.open_issues_count, all.length)
    return { text: total ? `${count(total, 'open issue or pull request', 'open issues and pull requests')} in ${owner}/${name}${all.length < total ? `, the newest ${all.length}` : ''}:\n${list(all.map(show), all.map((i) => `#${i.number}`), r.max - 200)}` : `${owner}/${name} has no open issues or pull requests.`, pages }
  }
  async issue(owner: string, name: string, number: number, r: Room): Promise<Seen> {
    const at = `/repos/${owner}/${name}/issues/${number}`, i = await this.#api.json<Issue>(at, r), said = i.comments ? await this.#api.json<{ user: { login: string } | null; created_at: string; body: string | null }[]>(`${at}/comments?per_page=${PAGE}`, r) : []
    const text = [`${i.pull_request ? 'Pull request' : 'Issue'} #${number} of ${owner}/${name}: ${flat(i.title)}`, `${i.state}, ${day(i.created_at)}, by ${i.user?.login ?? 'somebody'}, ${count(i.comments, 'answer')}${i.comments > said.length ? (said.length ? `, the first ${said.length}` : ', but GitHub gave none of them') : ''}`, words(i.body ?? '') || '(No text.)', ...said.map((c) => `${c.user?.login ?? 'Somebody'}, ${day(c.created_at)}:\n${words(c.body ?? '')}`)].join('\n\n')
    return { text: text.length > r.max ? `${text.slice(0, r.max - 80)}\n[It goes on.]` : text, pages: [{ address: `${SITE}/${owner}/${name}/issues/${number}`, title: flat(i.title) }] }
  }
  async releases(owner: string, name: string, r: Room): Promise<Seen> {
    const all = await this.#api.json<Release[]>(`/repos/${owner}/${name}/releases?per_page=${PAGE}`, r), shown = all.map((y) => `- ${y.tag_name}${y.name && y.name !== y.tag_name ? `, ${flat(y.name)}` : ''}, ${day(y.published_at)}${y.prerelease ? ', a trial' : ''}${y.assets.length ? `. Files: ${y.assets.map((a) => `${a.name} (${size(a.size)})`).join(', ')}` : ''}${y.body ? `\n  ${flat(words(y.body), 500)}` : ''}`)
    return { text: all.length ? `${all.length === PAGE ? 'The newest 100 releases' : count(all.length, 'release')} of ${owner}/${name}:\n${list(shown, all.map((y) => y.tag_name), r.max - 200)}` : `${owner}/${name} has no releases.`, pages: [{ address: `${SITE}/${owner}/${name}/releases`, title: `Releases of ${owner}/${name}` }] }
  }
  async branches(owner: string, name: string, r: Room): Promise<Seen> {
    const x = await this.#repo(owner, name, r), all: { name: string; protected: boolean }[] = []
    let whole = false
    for (let i = 1; i <= PAGES; i++) { const some = await this.#api.json<typeof all>(`/repos/${owner}/${name}/branches?${query({ per_page: PAGE, page: i })}`, r); all.push(...some); if (some.length < PAGE) { whole = true; break } }
    return { text: `${whole ? count(all.length, 'branch', 'branches') : `More than ${all.length} branches`} in ${owner}/${name}, the main one is ${x.default_branch}: ${all.map((b) => `${b.name}${b.protected ? ' (protected)' : ''}`).join(', ')}`, pages: [{ address: `${SITE}/${owner}/${name}/branches`, title: `Branches of ${owner}/${name}` }] }
  }
  async settings(owner: string, name: string, r: Room): Promise<Seen> {
    const x = await this.#repo(owner, name, r)
    return { text: `${x.full_name}\nVisible: ${x.private ? 'private' : 'public'}\nAbout: ${flat(x.description) || 'nothing'}\nWebsite: ${flat(x.homepage) || 'none'}\nTopics: ${x.topics?.join(', ') || 'none'}\nMain branch: ${x.default_branch}\nArchived: ${x.archived ? 'yes' : 'no'}`, pages: [page(x.full_name, x.description)] }
  }
  async code(what: string, where: Spot | null, r: Room): Promise<Seen> {
    if (!await this.#api.signedIn()) throw new NoLogin(`GitHub searches in code only with a login. Tell the user that they can sign in under ${WHERE}.`)
    const q = [flat(what), where && (where.name ? `repo:${where.owner}/${where.name}` : `user:${where.owner}`)].filter(Boolean).join(' ')
    const s = JSON.parse((await this.#api.get(`/search/code?${query({ q, per_page: 30 })}`, { ...r, accept: 'application/vnd.github.text-match+json' })).toString('utf8')) as { total_count: number; items: { path: string; html_url: string; repository: { full_name: string }; text_matches?: { fragment: string }[] }[] }
    return { text: s.items.length ? `${count(s.total_count, 'file')} found${s.total_count > s.items.length ? `, the first ${s.items.length}` : ''}:\n${list(s.items.map((i) => `- ${i.repository.full_name}: ${i.path}\n${(i.text_matches ?? []).slice(0, 2).map((m) => m.fragment.trim().slice(0, 400)).join('\n…\n')}`), s.items.map((i) => `${i.repository.full_name}: ${i.path}`), r.max - 200)}` : `No code found for “${flat(what)}”.`, pages: s.items.slice(0, 4).map((i) => ({ address: i.html_url, title: `${i.repository.full_name}/${i.path}` })) }
  }
  /** What a question to the web is about, when it is about GitHub. null: search the web. */
  async asked(question: string, r: Room): Promise<Seen | null> {
    const m = /\bgithub\.com\/[^\s<>"'`)]+/i.exec(question)
    if (!m && !/\bgit\s?hub\b/i.test(question)) return null
    const named = /(?<![\w./-])([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})(?![\w/-])/i.exec(question.replace(m?.[0] ?? '', ''))
    const rest = question.replace(/\b(git\s?hub(\.com)?|repo(sitor(y|ies))?s?|profile|account|user|the|on|at|of|by|from|in|auf|bei|von|sur|de|en|sobre)\b/gi, ' ').replace(/[^\p{L}\p{N}.+#_-]+/gu, ' ').trim()
    try {
      if (m) { const s = spotOf(m[0].replace(/[.,;:!?]+$/, '')); return s ? await this.at(s, undefined, 1, r) : null }
      if (named) return await this.repository(named[1]!, named[2]!.replace(/[.]+$/, ''), r)
      return rest && /\brepo(s|sitory|sitories|sitorium)?\b|\bprofil\w*\b|\bprojects?\b|\bprojekte?\b|\bprojets?\b|\bproyectos?\b|\bopen.?source\b/i.test(question) ? await this.find(rest, r) : null
    } catch (e) { if (e instanceof Refused && !(e instanceof Missing)) return null; if (e instanceof Missing) return rest ? this.find(rest, r).catch(() => null) : null; throw e }
  }
}
const page = (name: string, about: string | null): { address: string; title: string } => ({ address: `${SITE}/${name}`, title: about ? `${name}: ${flat(about, 100)}` : name })
/** The files of a project: all of them when they fit, else the folders with their counts. */
function shape(tree: { path: string; type: string }[], cut: boolean, room: number): string {
  const files = tree.filter((t) => t.type === 'blob').map((t) => t.path), head = `${cut ? 'More than ' : ''}${count(files.length, 'file')}`
  if (files.join('\n').length <= room) return `${head}:\n${files.join('\n')}`
  const top = new Map<string, number>()
  for (const f of files) { const i = f.indexOf('/'), k = i < 0 ? f : `${f.slice(0, i)}/`; top.set(k, (top.get(k) ?? 0) + 1) }
  const all = [...top].map(([k, n]) => (k.endsWith('/') ? `${k} (${n})` : k))
  let text = '', n = 0
  for (const a of all) { if (text.length + a.length + 2 > room) break; text += `${text && ', '}${a}`; n++ }
  return `${head}. In the top folder: ${text}${n < all.length ? ` and ${all.length - n} more` : ''}`
}
