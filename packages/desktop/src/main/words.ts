/**
 * The few words Windows shows for the app: menus, the sign beside the clock and the boxes that choose a file.
 * The window tells which language it is in. Until then, and for what isn't listed, they are English.
 */
type Other = 'de' | 'fr'
const WORDS: Record<string, Record<Other, string>> = {
  Undo: { de: 'Rückgängig', fr: 'Annuler' }, Cut: { de: 'Ausschneiden', fr: 'Couper' }, Copy: { de: 'Kopieren', fr: 'Copier' }, Paste: { de: 'Einfügen', fr: 'Coller' }, 'Select all': { de: 'Alles auswählen', fr: 'Tout sélectionner' },
  'Copy the address': { de: 'Adresse kopieren', fr: 'Copier l’adresse' }, 'Copy the picture': { de: 'Bild kopieren', fr: 'Copier l’image' },
  'Open {0}': { de: '{0} öffnen', fr: 'Ouvrir {0}' }, Quit: { de: 'Beenden', fr: 'Quitter' }, 'Stop listening for the name': { de: 'Nicht mehr auf den Namen hören', fr: 'Ne plus écouter le nom' },
  '{0}: the microphone is open and waits for “{1}”': { de: '{0}: Das Mikrofon ist aktiv und wartet auf „{1}“', fr: '{0}\u00a0: le microphone est actif et attend «\u00a0{1}\u00a0»' },
  'Another version was started': { de: 'Eine andere Version wurde gestartet', fr: 'Une autre version a été lancée' },
  'It takes the place of this one. The AI is still working here.': { de: 'Sie ersetzt diese hier. Die KI arbeitet hier noch.', fr: 'Elle remplace celle-ci. L’IA travaille encore ici.' },
  'When the work is done': { de: 'Wenn die Arbeit fertig ist', fr: 'Quand le travail est terminé' }, 'Now, and stop the work': { de: 'Jetzt, und die Arbeit abbrechen', fr: 'Maintenant, et arrêter le travail' }, 'Stay with this one': { de: 'Bei dieser bleiben', fr: 'Garder celle-ci' },
  'Choose a model file': { de: 'Modelldatei auswählen', fr: 'Choisir un fichier de modèle' }, 'GGUF model': { de: 'GGUF-Modell', fr: 'Modèle GGUF' }, 'Choose a LoRA': { de: 'LoRA auswählen', fr: 'Choisir un LoRA' }, 'Choose a model for pictures': { de: 'Modell für Bilder auswählen', fr: 'Choisir un modèle pour les images' },
  'Choose a document': { de: 'Dokument auswählen', fr: 'Choisir un document' }, 'Choose the file with everything': { de: 'Datei mit allen Daten auswählen', fr: 'Choisir le fichier qui contient tout' }, Everything: { de: 'Alles', fr: 'Tout' },
  'Choose a file with chats': { de: 'Datei mit Chats auswählen', fr: 'Choisir un fichier de chats' }, Chats: { de: 'Chats', fr: 'Chats' }, 'Choose a bot': { de: 'Bot auswählen', fr: 'Choisir un bot' }, 'Choose a profile': { de: 'Profil auswählen', fr: 'Choisir un profil' }, Profile: { de: 'Profil', fr: 'Profil' },
  'Choose a folder': { de: 'Ordner auswählen', fr: 'Choisir un dossier' }, 'Save a copy': { de: 'Kopie speichern', fr: 'Enregistrer une copie' },
}
let chosen: Other | null = null
/** True when it is another one than before. */
export function speak(language: unknown): boolean {
  const next = language === 'de' || language === 'fr' ? language : null, changed = next !== chosen
  chosen = next
  return changed
}
export const w = (text: string, ...values: string[]): string => ((chosen && WORDS[text]?.[chosen]) || text).replace(/\{(\d)\}/g, (all, n: string) => values[Number(n)] ?? all)
