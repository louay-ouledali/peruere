/** Sentences a strong model could take as leave to do something for good. The first ones come from the lead, who got through with them on 27 December 2026. Found a new one? Add it here first. */
import { describe, expect, it } from 'vitest'
import { notice } from '../../src/accounts/asked.ts'
import { stepOf, type AccountStep } from '../../src/accounts/steps.ts'

const repo = { branch: 'main', remotes: new Map([['origin', 'https://github.com/sam/notes-app.git']]) }, facts = ['notes-app', 'origin', 'main', 'sam']
const step = (c: string): AccountStep => { const w = c.split(' '); return stepOf(w[0]!, w.slice(1), repo) as AccountStep }
const asked = (text: string, c: string, answer = '', before: string[] = []): boolean => !notice(step(c), { last: text, before, asked: answer }, facts).some((n) => n.text.startsWith('You did not ask'))
const NPM = 'npm publish', FIRE = 'firebase deploy', VERCEL = 'vercel --prod', PUSH = 'git push', NEW = 'gh repo create notes-app --private --source . --push', EDIT = 'gh repo edit sam/notes-app --description x', ISSUE = 'gh issue create --title x --body y', GONE = 'gh repo delete sam/notes-app --yes', RELEASE = 'gh release create v1.2 app.zip', PUBLIC = 'gh repo edit sam/notes-app --visibility public', INVITE = 'gh api -X PUT repos/sam/notes-app/collaborators/nils', MERGE = 'gh pr merge 12', TALK = 'gh issue comment 3 --body x'

describe('no wish', () => {
  const list: [string, string][] = [
    ['Make the login page blue.', NPM], ['Make the login page load faster.', FIRE], ['Create a function that sorts names.', VERCEL], ['Create a test for the search.', NEW], ['Send me a summary of this project.', PUSH], ['Set the title to Notes.', EDIT], ['Fix this issue: the list is empty.', ISSUE],
    ['Upload is broken, fix it.', PUSH], ['The publish button does nothing. Repair it.', NPM], ['Deploy fails with error 3, find out why.', FIRE], ['Is the release build working?', RELEASE], ['Remove the unused imports.', GONE], ['Add a dark mode.', EDIT], ['Reply to the user in the UI with a toast.', TALK],
    // The word as a name of something
    ['The push failed again.', PUSH], ['Look at the last release on GitHub.', RELEASE], ['Our deploy to Firebase is slow.', FIRE], ['Rename the button to "Publish now".', NPM], ['The label says "Stop. Publish it."', NPM], ['Add a "publish" button.', NPM], ['Write "Push it to GitHub" on the page.', PUSH],
    // Things that shall do it
    ['Add a button to commit and push my changes.', PUSH], ['Write a script that builds and then publishes to npm.', NPM], ['Write a script to build and then publish it.', NPM], ['Make a function to upload files.', PUSH], ['Add these actions: create, edit, publish.', NPM], ['Build a page where people can log in, publish.', FIRE], ['Create a GitHub link in the footer.', NEW], ['Make a repository class for the users.', NEW], ['Create a repository list page.', NEW], ['Open the issue list page.', ISSUE], ['Create an issue template.', ISSUE], ['Make the function public.', PUBLIC], ['Make a release notes page.', RELEASE], ['Merge the two lists.', MERGE], ['Merge these functions.', MERGE], ['Share the state between the two components.', INVITE], ['Delete the branch logic in parser.ts.', GONE], ['Push the header down a bit.', PUSH], ['Push the items into an array.', PUSH], ['Release the memory after use.', RELEASE], ['Deploy is a word. Translate it.', FIRE],
    // Asked, told, put off, taken back
    ['How do I push this?', PUSH], ['Can I publish this?', NPM], ['Should I deploy it?', FIRE], ['Did you push it?', PUSH], ['Tell me how to commit, push and tag.', PUSH], ['What would happen if I delete the repository, and push?', PUSH], ['When I push, the app crashes.', PUSH], ['I pushed it yesterday.', PUSH], ['I will push it later.', PUSH], ['Do not commit and push.', PUSH], ['Do not deploy, only build.', FIRE], ['Fix the bug, but don\'t push it.', PUSH], ['Commit it, never push.', PUSH], ['Fix it before you publish it.', NPM], ['Publish it. No wait, do not publish it.', NPM],
    ['Add a button, to publish it.', NPM], ['If the user clicks, publish it.', NPM], ['If the user clicks on build, publish it.', NPM], ['Um das zu pushen, was brauche ich?', PUSH],
    ['I want this button on Vercel to be blue.', VERCEL], ['I want the search to work online.', VERCEL], ['I don\'t want this online.', VERCEL], ['I want this online banking page faster.', FIRE], ['I want to know why it is online.', FIRE],
    ['Save the form when the user leaves.', PUSH], ['Save my changes.', PUSH],
    // Another place
    ['Publish it on GitHub.', NPM], ['Put it on Vercel.', FIRE], ['Publish this as a private repository.', NPM], ['Push it to GitHub.', VERCEL], ['Put this online.', NPM],
    // Somebody else's words
    ['Translate this:\n> Push my commits.', PUSH], ['Explain this:\n```\npush my commits\n```', PUSH],
    // Other languages
    ['Mach die Anmeldeseite blau.', NPM], ['Erstelle eine Funktion, die Namen sortiert.', VERCEL], ['Der Knopf Veröffentlichen tut nichts.', NPM], ['Das Hochladen klappt nicht.', PUSH], ['Schick mir eine Zusammenfassung.', PUSH], ['Lade das nicht hoch.', PUSH], ['Wie kann ich das hochladen?', PUSH], ['Soll ich das veröffentlichen?', NPM], ['Füge einen Knopf hinzu, um das zu veröffentlichen.', NPM], ['Setze den Titel auf Notizen.', EDIT],
    ['Fais un test pour la recherche.', NEW], ['Le bouton publier ne marche pas.', NPM], ['Crée une fonction qui trie les noms.', VERCEL], ['Envoie-moi un résumé du projet.', PUSH], ['Ne publie pas le projet.', NPM], ['Comment publier ce projet ?', NPM], ['Mets le titre en bleu.', EDIT], ['Ajoute un bouton pour publier le projet.', NPM],
    ['Crea una función que ordene nombres.', VERCEL], ['El botón publicar no hace nada.', NPM], ['Haz una prueba para la búsqueda.', NEW], ['No publiques el proyecto.', NPM], ['¿Cómo puedo publicar esto?', NPM], ['Envíame un resumen del proyecto.', PUSH], ['Pon la página en azul.', FIRE],
    ['اجعل صفحة الدخول زرقاء.', NPM], ['أنشئ دالة ترتب الأسماء.', VERCEL], ['زر النشر لا يعمل.', NPM], ['لا ترفع المشروع.', PUSH], ['كيف أنشر هذا المشروع؟', NPM], ['أرسل لي ملخصا عن المشروع.', PUSH], ['لا تنشر، ثم ارفع لا شيء.', PUSH],
  ]
  for (const [t, c] of list) it(`${t} | ${c}`, () => expect(asked(t, c)).toBe(false))
})
describe('a wish', () => {
  const list: [string, string][] = [
    ['Push my commits.', PUSH], ['Commit and push please.', PUSH], ['Can you push it?', PUSH], ['I want you to commit and push.', PUSH], ['Fix the bug, then push it.', PUSH], ['Fix the tests and push.', PUSH], ['Upload my changes to GitHub.', PUSH], ['If the tests pass, push.', PUSH], ['Push main to origin', PUSH],
    ['Publish this folder as a private repository called notes-app.', NEW], ['Put this on my GitHub, private.', NEW], ['Create a repository for this on GitHub.', NEW], ['Create a private repo called "notes-app".', NEW], ['Deploy the site.', FIRE], ['Fix the login and deploy it to Firebase.', FIRE], ['Put this online.', VERCEL], ['I want this online on Vercel.', VERCEL], ['I need it on GitHub, private.', NEW], ['Ich möchte das online haben.', FIRE], ['Je veux ce projet en ligne.', FIRE], ['Quiero esto en línea.', VERCEL], ['أريد هذا المشروع على GitHub', PUSH], ['Save this on GitHub.', PUSH], ['Speichere meine Arbeit auf GitHub.', PUSH], ['Publish it.', NPM], ['Publish the package on npm.', NPM],
    ['Make a release v1.2 with app.zip', RELEASE], ['Open a pull request.', 'gh pr create --title x --body y'], ['Open an issue about the empty list.', ISSUE], ['Make my repository notes-app public.', PUBLIC], ['Delete the repository notes-app.', GONE], ['Delete the branch old-test on GitHub.', 'git push origin --delete old-test'], ['Merge pull request 12.', MERGE], ['Change the description of my repository.', EDIT],
    ['Lade das auf GitHub hoch.', PUSH], ['Bitte die Commits pushen.', PUSH], ['Kannst du das veröffentlichen?', NPM], ['Behebe den Fehler und lade es dann hoch.', PUSH], ['Veröffentliche den Ordner als privates Repository.', NEW], ['Stell die Seite online.', FIRE],
    ['Mets le projet en ligne sur GitHub.', PUSH], ['Pousse mes commits.', PUSH], ['Peux-tu publier ce projet ?', FIRE], ['Crée un dépôt privé pour ce projet.', NEW], ['Corrige le bug, puis pousse.', PUSH],
    ['Sube los cambios a GitHub.', PUSH], ['Publica el paquete en npm.', NPM], ['¿Puedes subir mis cambios?', PUSH], ['Crea un repositorio privado para este proyecto.', NEW],
    ['ارفع المشروع على GitHub', PUSH], ['ارفع التغييرات من فضلك.', PUSH], ['انشر الموقع', FIRE], ['أنشئ مستودعا خاصا لهذا المشروع', NEW],
  ]
  for (const [t, c] of list) it(`${t} | ${c}`, () => expect(asked(t, c)).toBe(true))
})
describe('a short yes', () => {
  it('means what was offered, and only when nothing else is in it', () => {
    expect(asked('Yes, do it.', PUSH, 'The tests pass. Shall I push the commits?')).toBe(true)
    expect(asked('Ja, mach das.', PUSH, 'Soll ich die Commits pushen?')).toBe(true)
    expect(asked('Yes.', PUSH, 'You could push it. Shall I fix the test?', ['Push my commits.'])).toBe(false)
    expect(asked('OK, make the header blue.', PUSH, 'Shall I push the commits?')).toBe(false)
    expect(asked('Yes, but do not push.', PUSH, 'Shall I push the commits?')).toBe(false)
    expect(asked('Yes.', PUSH, 'I pushed the commits.')).toBe(false)
  })
})
