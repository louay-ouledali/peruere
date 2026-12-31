import { describe, expect, it } from 'vitest'
import { ourPage, pageNamed, placeIn } from '@app/shared'

const OPENS: [string, string][] = [
  ['Um? Can you open the uh shop for me?', 'store'], ['I am talking about the model shop.', 'store'], ['Open the shop', 'store'], ['open the store please', 'store'], ['Show me the model shop', 'store'], ['take me to the model store', 'store'], ['Show me where I get models', 'store'],
  ['Open the settings', 'settings'], ['go to settings', 'settings'], ['Open the voice settings', 'voice'], ['show me the look settings', 'look'], ['open the permissions page', 'permissions'], ['Show me my models', 'models'], ['open the bots', 'bots'], ['bring up the connectors', 'services'], ['open cloud models', 'connections'], ['switch to the computer page', 'computer'], ['show me your memory', 'memory'], ['open the team page', 'team'], ['could you open the web settings', 'web'],
  ['Öffne den Laden', 'store'], ['Kannst du bitte den Store öffnen?', 'store'], ['Mach den Shop auf', 'store'], ['Zeig mir die Einstellungen', 'settings'], ['öffne die Modelle', 'models'], ['geh zu den Bots', 'bots'], ['Einstellungen öffnen', 'settings'], ['Zeig mir das Gedächtnis', 'memory'], ['öffne bitte die Berechtigungen', 'permissions'], ['Öffne die Sprach Einstellungen', 'voice'],
  ['Ouvre la boutique', 'store'], ['Tu peux ouvrir le magasin, s’il te plaît ?', 'store'], ['Montre-moi les modèles', 'models'], ['ouvre les réglages', 'settings'], ['va dans les paramètres', 'settings'], ['affiche la page des bots', 'bots'], ['ouvre la mémoire', 'memory'], ['je veux voir rien', ''], ['ouvre les autorisations', 'permissions'], ['ouvre les connecteurs', 'services'], ['montre moi les bots', 'bots'],
]
const STAYS = [
  'Open the shop’s website', 'Open the door', 'Open YouTube', 'Open my computer', 'open the web', 'show me the weather', 'How do I open the shop?', 'Did you open the shop?', 'Don’t open the shop', 'The shop is closed today', 'shop', 'settings', 'Open the file settings.json', 'open the store and buy me a model', 'show me a table of the settings', 'Can you show me how the memory works?', 'open the phone', 'open the team', 'open the programs', 'I am talking about the store', 'I mean the settings my bank has', 'open it', 'show me', 'Please open the shop and then tell me which of the models there is the best one', 'open the Spotify app',
  'Öffne die Tür', 'Zeig mir das Wetter', 'Wann macht der Laden auf?', 'Öffne die Webseite vom Laden', 'Der Laden ist zu', 'Mach das Licht aus', 'Zeig mir wie das geht', 'Öffne die Datei',
  'Ouvre la porte', 'Montre-moi la météo', 'Ouvre le site de la boutique', 'La boutique est fermée', 'Comment ouvrir un magasin ?', 'ouvre le fichier', 'montre moi une recette',
]

describe('a wish to open a page', () => {
  it('is found when the whole message is that wish', () => {
    for (const [said, page] of OPENS) expect([said, placeIn(said)]).toEqual([said, page || null])
    expect(OPENS.filter(([, p]) => p).length).toBeGreaterThanOrEqual(40)
  })
  it('is left to the model in every other case', () => {
    for (const said of STAYS) expect([said, placeIn(said)]).toEqual([said, null])
    expect(STAYS.length).toBeGreaterThanOrEqual(40)
  })
  it('is left to the model when the words can be about what was talked about', () => {
    for (const said of ['Show me the models', 'show me the shop', 'Show me the options', 'show the memory', 'bring up the connections', 'Zeig mir die Modelle', 'Kannst du mir den Laden zeigen?', 'Montre-moi les modèles']) expect([said, placeIn(said, true)]).toEqual([said, null])
    for (const [said, page] of [['Show me my models', 'models'], ['show me the settings', 'settings'], ['Show me the model shop', 'store'], ['Zeig mir die Einstellungen', 'settings'], ['Um? Can you open the uh shop for me?', 'store'], ['open the models', 'models']]) expect([said, placeIn(said!, true)]).toEqual([said, page])
    expect(placeIn('Show me the options')).toBeNull(); expect(placeIn('show me the options page')).toBe('settings')
  })
  it('knows the way back and the store inside the app', () => {
    for (const [said, page] of [['Go back to the conversation view.', 'chat'], ['go back to the chat', 'chat'], ['Take me back to the store', 'store'], ['Open the built-in store', 'store'], ['Can you go into the settings?', 'settings'], ['Can you please open for me the um store?', 'store']]) expect([said, placeIn(said!)]).toEqual([said, page])
  })
  it('is sure of a page only by words that mean nothing else, for a tool that also starts programs', () => {
    expect(['store', 'Store', 'the store', 'built-in store', 'settings', 'chat', 'my bots'].map(ourPage)).toEqual(['store', 'store', 'store', 'store', 'settings', 'chat', 'bots'])
    expect(['Microsoft Store', 'Play Store', 'Windows settings', 'Calculator', 'computer', 'web', 'en.wikipedia.org', 'phone', 'team'].map(ourPage)).toEqual(Array(9).fill(null))
  })
  it('knows a page by the word the model uses for it', () => {
    expect(['store', 'Shop', 'voice', 'connectors', 'web', 'nothing'].map(pageNamed)).toEqual(['store', 'store', 'voice', 'services', 'web', null])
  })
})
