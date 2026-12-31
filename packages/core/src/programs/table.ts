/** Programs the app knows, in the order they are named to a model. `quiet` ones are only shown to the user, because every model tries them anyway. */
export interface Known { about: string; group: 'projects' | 'accounts' | 'containers' | 'media' | 'documents' | 'packages' | 'other'; quiet?: true }
const of = (group: Known['group'], list: Record<string, string>, quiet?: true): [string, Known][] => Object.entries(list).map(([name, about]) => [name, { about, group, ...(quiet ? { quiet } : {}) }])

export const PROGRAMS: ReadonlyMap<string, Known> = new Map([
  ...of('projects', { git: 'Versions of a project', gh: 'GitHub', glab: 'GitLab', node: 'JavaScript', npm: 'Packages for JavaScript', pnpm: 'Packages for JavaScript', yarn: 'Packages for JavaScript', bun: 'JavaScript', deno: 'JavaScript', python: 'Python', py: 'Python', uv: 'Packages for Python', pip: 'Packages for Python', cargo: 'Rust', go: 'Go', dotnet: '.NET', java: 'Java', mvn: 'Java projects', gradle: 'Java projects', php: 'PHP', composer: 'Packages for PHP', ruby: 'Ruby', make: 'Builds projects', cmake: 'Builds projects' }),
  ...of('containers', { docker: 'Containers', podman: 'Containers', kubectl: 'Kubernetes', helm: 'Packages for Kubernetes', terraform: 'Cloud setups' }),
  ...of('accounts', { firebase: 'Firebase', vercel: 'Vercel', netlify: 'Netlify', wrangler: 'Cloudflare', heroku: 'Heroku', flyctl: 'Fly.io', railway: 'Railway', supabase: 'Supabase', aws: 'Amazon Web Services', gcloud: 'Google Cloud', az: 'Microsoft Azure', rclone: 'Cloud storage' }),
  ...of('media', { ffmpeg: 'Converts sound and video', ffprobe: 'Facts about sound and video', magick: 'Changes pictures', 'yt-dlp': 'Saves videos', exiftool: 'Facts in pictures' }),
  ...of('documents', { pandoc: 'Converts documents', pdftotext: 'Text from PDF', qpdf: 'Joins and splits PDF', soffice: 'LibreOffice', tesseract: 'Text from pictures', pdflatex: 'LaTeX' }),
  ...of('packages', { winget: 'Installs programs', brew: 'Installs programs', apt: 'Installs programs', dnf: 'Installs programs', pacman: 'Installs programs', scoop: 'Installs programs', choco: 'Installs programs' }),
  ...of('other', { sqlite3: 'Databases', psql: 'PostgreSQL', '7z': 'Archives', jq: 'JSON' }),
  ...of('other', { rg: 'Searches text', curl: 'Fetches from the web', ssh: 'Other computers', wsl: 'Linux in Windows', code: 'Visual Studio Code', tar: 'Archives' }, true),
])
