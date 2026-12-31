import type { Half } from '@app/shared'

type Labelled = [Half, string]
const s = (...all: string[]): Labelled[] => all.map((t) => ['strong', t])
const l = (...all: string[]): Labelled[] => all.map((t) => ['light', t])

/** The rule in `choose.ts` was written with the first three lists in sight. Its first version looked for signs of a hard message. It got 1 of 49 wrong in UNSEEN, and all 20 hard ones in MESSY, so it was turned round. */
export const SEEN: Labelled[] = [
  ...l('Hi!', 'Thanks, that helped.', 'What is the capital of Australia?', 'Translate "good morning, how are you?" into Italian.', 'How many grams are in an ounce?', 'Give me a recipe for pancakes.', 'Make this sentence friendlier: Send me the file.', 'What does HTTP stand for?'),
  ...s('Why does my sourdough collapse after I shape it, although it rises well the first time?', 'Compare renting and buying a flat for a couple that may move in five years.', 'Write a cover letter for a data analyst position at a hospital.', 'Plan a two week trip through Japan with a budget of 3000 euros.', 'A train leaves at 9:10 at 80 km/h, a second one at 9:40 at 110 km/h. When does it catch up?', 'What is wrong here?\n```js\nfor (var i = 0; i < 3; i++) setTimeout(() => console.log(i))\n```'),
  ...l('Guten Morgen', 'Wie heißt die Hauptstadt von Kanada?', 'Übersetze ins Englische: Ich komme morgen später.', 'Wie lange kocht ein weiches Ei?', 'Nenn mir drei Synonyme für schnell.', 'Danke dir!'),
  ...s('Warum steigen die Zinsen, wenn die Inflation steigt?', 'Vergleiche eine Wärmepumpe mit einer Gasheizung für ein Haus von 1970.', 'Schreib einen Aufsatz über die Folgen der Industrialisierung.', 'Erstelle mir einen Trainingsplan für einen Halbmarathon in zwölf Wochen.'),
  ...l('Bonjour', 'Quelle heure est-il à Tokyo ?', 'Traduis en anglais : je suis en retard.', 'Corrige cette phrase : je suis aller au marché.', 'Qui a peint la Joconde ?'),
  ...s('Pourquoi le ciel est-il rouge le soir ? Explique en détail.', 'Compare les avantages d\'un CDI et du statut de freelance.', 'Rédige une lettre de motivation pour une alternance en data.', 'Prépare un plan de révision pour le bac sur deux mois.'),
  ...l('Hola, ¿qué tal?', '¿Cuántos habitantes tiene Madrid?', 'Traduce al inglés: tengo hambre.', 'Dame una receta de gazpacho.'),
  ...s('¿Por qué se cayó el Imperio romano? Analiza las causas.', 'Compara Python y Java para un principiante que quiere trabajar pronto.', 'Escribe un ensayo sobre el cambio climático.'),
]

/** Whole, tidy sentences. */
export const UNSEEN: Labelled[] = [
  // English
  ...l('ok great', 'Who wrote The Old Man and the Sea?', 'Convert 72 Fahrenheit to Celsius.', 'What is a good name for a grey cat?', 'Please fix the typos: Teh wether is nice todya and we are gonig to the beech with all of our freinds from schol.', 'When was the Eiffel Tower built?', 'Shorten this: We would like to inform you that the meeting which was planned for Monday has now been moved to Tuesday because the room is not available on Monday.'),
  ...s('My landlord wants to keep the deposit because of scratches on the floor after eight years. What are my chances?', 'Is 2^61 - 1 a prime number? Show how you know.', 'Prove that the square root of 3 is irrational.', 'I have two job offers, one pays more and one has better hours. Help me decide.', 'Design a database for a small library with members, books and loans.', 'Find the logical mistake: all birds lay eggs, a platypus lays eggs, so a platypus is a bird.'),
  // German
  ...l('Alles klar, danke', 'Wer war der erste Mensch auf dem Mond?', 'Was heißt "umbrella" auf Deutsch?', 'Wie schreibt man Rhythmus?', 'Fass das kurz zusammen: Der Verein hat gestern beschlossen, dass der Beitrag ab Januar um zwei Euro steigt, weil die Miete der Halle teurer wird.', 'Welche Farbe entsteht aus Blau und Gelb?'),
  ...s('Ein Rechteck hat 48 cm² Fläche und ist dreimal so lang wie breit. Wie groß ist der Umfang?', 'Soll ich meinen Kredit umschulden, wenn ich 4,1 % zahle und neue Angebote bei 3,2 % liegen?', 'Entwirf eine Gliederung für meine Bachelorarbeit über Mikroplastik in Flüssen.', 'Erkläre den Unterschied zwischen Relativitätstheorie und Quantenmechanik so, dass ich eine Prüfung bestehe.', 'Mein Programm stürzt mit "Segmentation fault" ab, sobald die Liste leer ist. Woran kann das liegen?', 'Prüfe, ob dieser Vertrag eine unfaire Klausel hat: Der Mieter zahlt alle Reparaturen, auch am Dach.'),
  // French
  ...l('Merci beaucoup !', 'Quelle est la capitale du Pérou ?', 'Comment dit-on "chien" en espagnol ?', 'Donne-moi une recette de crêpes.', 'Combien de jours y a-t-il en février 2028 ?', 'Mets cette phrase au passé : je mange une pomme.'),
  ...s('Si je place 200 euros par mois à 3 % pendant dix ans, combien aurai-je à la fin ?', 'Écris un discours de mariage drôle et émouvant pour ma sœur.', 'Mon chef refuse mes congés pour la troisième fois. Que puis-je faire selon le droit du travail ?', 'Analyse les causes de la Première Guerre mondiale.', 'Propose une stratégie pour lancer une petite marque de savons en ligne.', 'Quels sont les avantages et les inconvénients du nucléaire ?'),
  // Spanish
  ...l('Vale, gracias', '¿Quién escribió Don Quijote?', '¿Cómo se dice "ventana" en francés?', '¿Cuál es el río más largo de España?', 'Corrige: ayer yo ir al cine con mi hermano.', 'Dime un sinónimo de feliz.'),
  ...s('Tengo una máquina que hace 5 piezas en 5 minutos. ¿Cuánto tardan 100 máquinas en hacer 100 piezas?', '¿Me conviene comprar un coche eléctrico si hago 8000 km al año?', 'Diseña un plan de comidas para una semana con 40 euros para dos personas.', 'Explica paso a paso cómo resolver x² - 5x + 6 = 0.', 'Mi hijo de tres años no quiere dormir solo desde que nació su hermana. ¿Qué hago?', 'Escribe un cuento de dos páginas sobre un faro abandonado.'),
]

/** Written after the rule, the way people really type, and on purpose without looking for its words. */
export const MESSY: Labelled[] = [
  ...l('how do i boil rice', 'whats the plural of octopus', 'why thank you :)', 'is 7 pm in berlin 1 pm in new york?', 'tell me a joke', 'and in french?', 'what does "plan b" mean'),
  ...s('my cat stopped eating since yesterday and hides under the bed', 'the test passes on my machine but not on the build server, any idea', 'three switches downstairs, one bulb upstairs, you may go up only once. which switch is it', 'can a landlord come in without asking', 'i keep waking up at 3 and cant fall asleep again'),
  ...l('wie lang ist die donau', 'was gibts heute gutes zum kochen mit zucchini', 'mach das höflicher: gib mir endlich mein geld zurück', 'erzähl mir einen witz über lehrer', 'wann ist ostern 2027'),
  ...s('mein nachbar hat die hecke auf meinem grundstück geschnitten, darf der das', 'die waschmaschine pumpt nicht mehr ab und es riecht verbrannt', 'ich hab morgen ein vorstellungsgespräch bei einer bank und bin total nervös', 'gibt es unendlich viele primzahlzwillinge', 'was spricht dagegen, das ganze ersparte in einen etf zu stecken'),
  ...l('c\'est quoi le contraire de généreux', 'une idée de cadeau pour un collègue', 'il fait combien de km le tour de france 2026', 'mets ça en majuscules : bonjour à tous', 'raconte-moi une blague'),
  ...s('ma voiture fait un bruit bizarre quand je freine et le volant tremble', 'j\'ai reçu une mise en demeure pour une facture déjà payée', 'comment négocier mon salaire à l\'embauche', 'un nénuphar double chaque jour et couvre le lac en 48 jours, quel jour en couvre-t-il la moitié', 'aide-moi à structurer mon mémoire sur les réseaux sociaux'),
  ...l('cuantos huevos lleva una tortilla para cuatro', 'como se escribe ahí o hay', 'cuentame un chiste', 'que hora es en mexico', 'dime una frase bonita para una amiga'),
  ...s('mi jefe me ha pedido que firme una baja voluntaria', 'el ordenador se reinicia solo cuando juego', 'quiero montar una cafeteria pequeña, por donde empiezo', 'si todos los A son B y algunos B son C, ¿algunos A son C?', 'me duele el pecho cuando subo escaleras'),
]

/** Written after the rule was turned round. The first count was 11 of 45 wrong, 5 of them hard ones for the light half: that is the honest number. After it one thing was added to the rule, that a question about oneself is no fact question, so what it gets wrong now is a little too kind. */
export const LAST: Labelled[] = [
  ...l('how old is keanu reeves', 'yo', 'can you spell necessary for me', 'whats 15% of 80', 'need a rhyme for orange', 'capital of mongolia?'),
  ...s('my sister hasnt talked to me since the wedding', 'excel shows ##### instead of my numbers', 'where should i put my savings if i need them in two years', 'when i open the fridge the light in the kitchen flickers', 'thinking about learning to code at 45, too late?', 'which is heavier, a kilo of feathers on earth or a kilo of iron on the moon'),
  ...l('moin', 'wieviel uhr ist es in sydney', 'hauptstadt von norwegen', 'gib mir ein wort das auf mensch reimt', 'wie heißt der bundespräsident'),
  ...s('meine tochter wird in der schule gemobbt', 'router blinkt rot und nichts geht mehr', 'wo fange ich an wenn ich eine wohnung kaufen will', 'habe 2000 euro schulden und verliere vielleicht meinen job', 'welche versicherung brauche ich wirklich als student', 'alle rosen sind blumen, einige blumen welken schnell. welken einige rosen schnell?'),
  ...l('coucou', 'le numéro des pompiers en france', 'quelle est la recette du tiramisu', 'ça s\'écrit comment "accueil"', 'un synonyme de content'),
  ...s('mon propriétaire ne répare pas le chauffage depuis trois semaines', 'mon tableau excel met dix minutes à s\'ouvrir', 'quand est-ce que je dois commencer à épargner pour ma retraite', 'j\'hésite entre un master à lyon et un poste à paris', 'qui a raison si deux voitures arrivent en même temps à un carrefour sans panneau', 'trouver un sujet de thèse en informatique'),
  ...l('buenas', 'capital de noruega', 'cuantos años tiene shakira', 'receta de croquetas', 'como se llama el presidente de chile'),
  ...s('no me devuelven la fianza del piso', 'la impresora imprime rayas negras', 'cuando me conviene vender mis acciones', 'mi perro cojea de una pata desde ayer', 'cual es la mejor forma de aprender ingles rapido', 'quiero dejar de fumar y nunca lo consigo'),
]
