/**
 * The kinds of places the tool `search` knows. Kinds and no names of companies: behind `papers` stand several. The list is the same in every session, and a
 * place that can't be asked right now says so in its answer. Measured on 27 December 2026 with 36 of them: Gemma chose right 37 times of 40, Muse 19 of 20.
 */
export const PLACES = {
  web: 'anything, the whole web', github: 'code, repositories, issues', huggingface: 'AI models and datasets', stackoverflow: 'programming questions with answers', npm: 'JavaScript packages', pypi: 'Python packages', crates: 'Rust packages', docker: 'container images',
  microsoft_docs: 'Windows, Azure, .NET, PowerShell docs', aws_docs: 'Amazon cloud docs', mdn: 'HTML, CSS and browser docs', wikipedia: 'people, history, general facts', wikidata: 'exact numbers and dates about things', dictionary: 'meaning of a word', books: 'books and authors', gutenberg: 'free classic books to read',
  papers: 'scientific papers', medicine: 'medical studies', news: 'today\'s news', hackernews: 'what programmers discuss', videos: 'YouTube and other videos', podcasts: 'podcasts', music: 'songs, albums, artists', radio: 'live radio stations', films: 'films and series', pictures: 'free photos', art: 'museum works',
  recipes: 'recipes', food: 'what is in a product, nutrition', places: 'shops, sights, addresses', weather: 'weather now and forecast', money: 'exchange rates', country_numbers: 'statistics such as population or economy', companies: 'company filings', jobs: 'open positions', games: 'game prices', software_ends: 'until when a version is supported', holidays: 'public holidays', earthquakes: 'recent earthquakes', space: 'rocket launches',
} as const
export type Where = keyof typeof PLACES
export const WHERE = Object.keys(PLACES) as [Where, ...Where[]]
/** Goes to the words of a question when the web has to help out for such a place. */
export const HINTS: Partial<Record<Where, string>> = {
  huggingface: 'Hugging Face', stackoverflow: 'Stack Overflow', npm: 'npm package', pypi: 'Python package', crates: 'Rust crate', docker: 'Docker image', microsoft_docs: 'Microsoft Learn', aws_docs: 'AWS documentation', mdn: 'MDN', dictionary: 'meaning', books: 'book', gutenberg: 'Project Gutenberg', papers: 'paper', medicine: 'study', hackernews: 'Hacker News', videos: 'video', podcasts: 'podcast', music: 'music', radio: 'radio', films: 'film', art: 'museum', food: 'nutrition', companies: 'company', jobs: 'jobs', games: 'game price', software_ends: 'end of support', holidays: 'public holidays', earthquakes: 'earthquake', space: 'rocket launch', country_numbers: 'statistics', github: 'GitHub',
}
/** What a small model may write instead. What nobody knows is looked for on the whole web. */
const ALSO: Record<string, Where> = {
  anything: 'web', internet: 'web', google: 'web', repositories: 'github', repos: 'github', code: 'github', models: 'huggingface', stack_overflow: 'stackoverflow', python: 'pypi', javascript: 'npm', rust: 'crates', dockerhub: 'docker', microsoft: 'microsoft_docs', aws: 'aws_docs', wiki: 'wikipedia', book: 'books', paper: 'papers', arxiv: 'papers', science: 'papers', studies: 'medicine', health: 'medicine', hacker_news: 'hackernews', video: 'videos', youtube: 'videos', podcast: 'podcasts', song: 'music', songs: 'music', film: 'films', movies: 'films', movie: 'films', series: 'films', tv: 'films', picture: 'pictures', images: 'pictures', image: 'pictures', photos: 'pictures', recipe: 'recipes', place: 'places', maps: 'places', map: 'places', restaurants: 'places', currency: 'money', exchange_rates: 'money', statistics: 'country_numbers', job: 'jobs', game: 'games', holiday: 'holidays', earthquake: 'earthquakes', launches: 'space',
}
export function whereOf(v: unknown): Where {
  const w = (typeof v === 'string' ? v : '').trim().toLowerCase().replace(/^(?:www\.)?([\w-]+)\.(?:com|org|io|co|net)$/, '$1').replace(/[\s-]+/g, '_')
  return Object.hasOwn(PLACES, w) ? w as Where : Object.hasOwn(ALSO, w) ? ALSO[w]! : 'web'
}
