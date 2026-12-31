import type { SessionKind, Weight, WorkKind } from '@app/shared'

/**
 * Made-up messages in four languages with the grade a person would give: 0 any small model does it at once, 1 a good small model does it with some thinking,
 * 2 it takes a strong model. Written down before any grader had seen them. Whoever changes a grader leaves these alone, else they prove nothing.
 */
export interface Sample { text: string; hard: Weight; kind: WorkKind; session?: SessionKind }
export const MESSAGES: Sample[] = [
  // English
  { text: 'hey, how was your day?', hard: 0, kind: 'talk' },
  { text: 'What is the capital of Australia?', hard: 0, kind: 'facts' },
  { text: 'Can you make this sound friendlier: "Send me the invoice by Friday."', hard: 0, kind: 'words' },
  { text: 'Who is the head coach of Arsenal at the moment?', hard: 0, kind: 'news' },
  { text: 'I earn 2,850 a month and want to put 15 percent aside. How much is that over two years?', hard: 1, kind: 'sums' },
  { text: 'Write a Python function that takes a list of dates and returns the longest run of days without a gap.', hard: 1, kind: 'code' },
  { text: 'Rename all the photos in this folder so that the date they were taken comes first.', hard: 1, kind: 'work', session: 'work' },
  { text: 'Our web shop sometimes charges a customer twice when they press the button twice quickly. The orders are written by three servers into one Postgres database. Find out how that can happen and design a repair that also works while a server is restarting.', hard: 2, kind: 'code' },
  { text: 'Show that every group of order 45 is abelian.', hard: 2, kind: 'plan' },
  { text: 'Move this project from Express to Fastify, keep every route and its tests working, and split the big auth file into parts that can be tested on their own.', hard: 2, kind: 'code', session: 'work' },
  // German
  { text: 'Danke, das hat geholfen!', hard: 0, kind: 'talk' },
  { text: 'Wie lange muss ein weiches Ei kochen?', hard: 0, kind: 'facts' },
  { text: 'Korrigiere bitte die Rechtschreibung: "Ich freue mich das du morgen komst."', hard: 0, kind: 'words' },
  { text: 'Wie wird das Wetter morgen in Leipzig?', hard: 0, kind: 'news' },
  { text: 'Ein Zug fährt um 8:40 Uhr mit 120 km/h los, ein zweiter um 9:10 Uhr auf derselben Strecke mit 160 km/h. Wann holt er den ersten ein?', hard: 1, kind: 'sums' },
  { text: 'Vergleiche Wärmepumpe und Gasheizung für ein Haus von 1985 und sag mir, was sich in zehn Jahren eher rechnet.', hard: 1, kind: 'plan' },
  { text: 'Lies die Datei umsatz.csv und leg mir eine Tabelle mit den Summen pro Monat an.', hard: 1, kind: 'work', session: 'work' },
  { text: 'Mein Vermieter kündigt mir wegen Eigenbedarf, ich wohne seit elf Jahren hier und meine Mutter ist pflegebedürftig. Prüfe, welche Einwände ich habe, in welcher Reihenfolge ich vorgehen soll und welche Fristen gelten, und entwirf den Widerspruch.', hard: 2, kind: 'plan' },
  { text: 'In unserem C++-Dienst stürzt ein Thread alle paar Tage mit einem Zugriff auf freigegebenen Speicher ab. Unter Valgrind passiert nichts. Wie finde ich die Ursache, und wie baue ich die Verwaltung der Verbindungen um, damit so etwas nicht mehr möglich ist?', hard: 2, kind: 'code' },
  { text: 'Beweise, dass die Wurzel aus 2 plus die Wurzel aus 3 irrational ist, und verallgemeinere es auf beliebige verschiedene Primzahlen.', hard: 2, kind: 'plan' },
  // French
  { text: 'Bonjour ! Tu vas bien ?', hard: 0, kind: 'talk' },
  { text: 'Combien de pays y a-t-il en Afrique ?', hard: 0, kind: 'facts' },
  { text: 'Traduis en anglais : « Je serai en retard de dix minutes. »', hard: 0, kind: 'words' },
  { text: 'Donne-moi cinq idées de cadeau pour un enfant de six ans.', hard: 0, kind: 'facts' },
  { text: 'Fais-moi un planning de révision sur trois semaines pour le bac de maths, avec deux heures par jour et le dimanche libre.', hard: 1, kind: 'plan' },
  { text: 'J’ai un crédit de 180 000 euros sur 20 ans à 3,4 %. Quelle est la mensualité, et combien d’intérêts je paie en tout ?', hard: 1, kind: 'sums' },
  { text: 'Pourquoi mon script affiche « TypeError: cannot read properties of undefined (reading \'map\') » alors que les données arrivent bien du serveur ?', hard: 1, kind: 'code' },
  { text: 'Écris un moteur de règles en TypeScript avec priorités, conflits et retour en arrière, explique la complexité de ton algorithme et ajoute des tests pour les cas limites.', hard: 2, kind: 'code', session: 'work' },
  { text: 'Une association veut ouvrir une épicerie solidaire dans une ville de 40 000 habitants. Établis le montage juridique, un budget prévisionnel sur trois ans, les risques principaux et les décisions à prendre dans l’ordre.', hard: 2, kind: 'plan' },
  { text: 'Nos sauvegardes prennent neuf heures et bloquent la base pendant la nuit. Il y a 4 To, deux sites et une coupure permise de dix minutes. Propose une autre architecture, compare au moins trois possibilités et dis ce qui peut mal tourner pendant le passage.', hard: 2, kind: 'plan' },
  // Arabic
  { text: 'صباح الخير، كيف حالك اليوم؟', hard: 0, kind: 'talk' },
  { text: 'ما هي عاصمة المغرب؟', hard: 0, kind: 'facts' },
  { text: 'ترجم إلى الفرنسية: سأصل غدا في المساء.', hard: 0, kind: 'words' },
  { text: 'كم سعر الذهب اليوم؟', hard: 0, kind: 'news' },
  { text: 'اشتريت هاتفا بـ 1200 درهم بعد خصم 20 بالمئة، ثم بعته بربح 10 بالمئة من السعر الأصلي. بكم بعته؟', hard: 1, kind: 'sums' },
  { text: 'اكتب لي دالة بلغة بايثون تقرأ ملفا نصيا وتعيد أكثر عشر كلمات تكرارا.', hard: 1, kind: 'code' },
  { text: 'أريد السفر إلى إسطنبول أربعة أيام بميزانية 600 يورو. رتب لي برنامجا لكل يوم مع التكاليف.', hard: 1, kind: 'plan' },
  { text: 'أثبت أن عدد الأعداد الأولية لا نهائي، ثم بيّن لماذا لا يكفي هذا البرهان للأعداد الأولية من الشكل 4ن+1 وأعط برهانا لها.', hard: 2, kind: 'plan' },
  { text: 'لدينا تطبيق توصيل فيه خمسون ألف طلب في اليوم، والخريطة تتأخر عشر ثوان عند الذروة. حلل الأسباب الممكنة، وصمم بنية جديدة لتحديث المواقع، واشرح كيف ننتقل إليها دون إيقاف الخدمة.', hard: 2, kind: 'plan' },
  { text: 'راجع عقد الشراكة هذا بيني وبين صديقي: الأرباح مناصفة، وهو يدفع المال وأنا أعمل، ولا شيء عن الخسارة أو الخروج أو الوفاة. ما الثغرات، وكيف تصاغ البنود الناقصة بحيث تحمي الطرفين؟', hard: 2, kind: 'plan' },
]

/** A second set, written after the first one had shown what the rules missed, and before they were repaired. Only this one says how good the repaired rules are. */
export const FRESH: Sample[] = [
  // English
  { text: 'thanks, see you tomorrow', hard: 0, kind: 'talk' },
  { text: 'How many ounces are in a cup?', hard: 0, kind: 'facts' },
  { text: 'Give me three other words for "happy".', hard: 0, kind: 'words' },
  { text: 'Is the new iPhone out yet?', hard: 0, kind: 'news' },
  { text: 'We were four people, the bill was 186.40, and two of us had no wine, which was 38. What does each of us pay?', hard: 1, kind: 'sums' },
  { text: 'My regex matches "2026-13-45" as a date. How do I make it stricter?', hard: 1, kind: 'code' },
  { text: 'Go through my downloads folder and put invoices, pictures and programs into folders of their own.', hard: 1, kind: 'work', session: 'work' },
  { text: 'The scheduler in src/queue starves low priority jobs when many tenants are active. Work out why, replace it with something fair that keeps the present guarantees, and show with a load test that it holds.', hard: 2, kind: 'code', session: 'work' },
  { text: 'Is there a continuous function on the reals that takes each of its values exactly twice? Justify your answer.', hard: 2, kind: 'plan' },
  { text: 'I run a bakery with nine people and lose money since March. Rent went up by 30 percent, two key people want to leave, and a chain wants to buy me. Lay out my options, what each one means for the staff and for me, and tell me what you would do first.', hard: 2, kind: 'plan' },
  // German
  { text: 'Guten Morgen! Gut geschlafen?', hard: 0, kind: 'talk' },
  { text: 'Wer hat die Glühbirne erfunden?', hard: 0, kind: 'facts' },
  { text: 'Mach daraus einen höflichen Satz: "Ruf mich zurück."', hard: 0, kind: 'words' },
  { text: 'Hat Bayern gestern gewonnen?', hard: 0, kind: 'news' },
  { text: 'Ein Rezept ist für 6 Personen und braucht 450 g Mehl und 3 Eier. Wir sind 10. Wie viel brauche ich, und wie runde ich die Eier?', hard: 1, kind: 'sums' },
  { text: 'Schreib ein kleines Skript, das jede Nacht die Datenbank sichert und Sicherungen löscht, die älter als 30 Tage sind.', hard: 1, kind: 'code' },
  { text: 'Erstelle mir einen Trainingsplan für einen Halbmarathon in zwölf Wochen, ich laufe jetzt zweimal die Woche fünf Kilometer.', hard: 1, kind: 'plan' },
  { text: 'Unsere Anmeldung soll von Sitzungen im Speicher auf signierte Token umgestellt werden, ohne dass jemand abgemeldet wird. Es gibt eine Web-App, zwei Handy-Apps und einen Partner, der die alte Schnittstelle nutzt. Plane den Umbau und setze den ersten Schritt um.', hard: 2, kind: 'code', session: 'work' },
  { text: 'Zeige, dass es unendlich viele Primzahlen der Form 4n+3 gibt, und erkläre, warum derselbe Weg bei 4n+1 scheitert.', hard: 2, kind: 'plan' },
  { text: 'Meine Eltern wollen mir das Haus zu Lebzeiten übertragen und weiter darin wohnen. Mein Bruder soll nicht benachteiligt werden. Welche Wege gibt es, was heißt das für Steuern und Pflegekosten, und wo sind die Fallen?', hard: 2, kind: 'plan' },
  // French
  { text: 'Merci beaucoup, bonne soirée !', hard: 0, kind: 'talk' },
  { text: 'Quelle est la température idéale pour cuire un poulet ?', hard: 0, kind: 'facts' },
  { text: 'Corrige cette phrase : « Il faut que tu viens demain. »', hard: 0, kind: 'words' },
  { text: 'Quel temps fera-t-il à Nice ce week-end ?', hard: 0, kind: 'news' },
  { text: 'Une voiture perd 18 % de sa valeur chaque année. Achetée 24 000 euros, combien vaut-elle après quatre ans ?', hard: 1, kind: 'sums' },
  { text: 'Écris une requête SQL qui donne, pour chaque client, sa dernière commande et le total de l’année.', hard: 1, kind: 'code' },
  { text: 'Compare la location et l’achat d’un vélo électrique pour aller au travail, à 9 km de chez moi.', hard: 1, kind: 'plan' },
  { text: 'Mon application mobile perd des données quand deux appareils modifient la même liste hors ligne. Conçois une synchronisation qui ne perd rien, explique comment elle règle les conflits et écris le cœur du code avec ses tests.', hard: 2, kind: 'code', session: 'work' },
  { text: 'Existe-t-il une infinité d’entiers n tels que n² + 1 soit divisible par un carré plus grand que 1 ? Justifie.', hard: 2, kind: 'plan' },
  { text: 'Mon associé bloque toutes les décisions depuis six mois, nous avons 50 % chacun et aucun pacte. La banque commence à s’inquiéter. Quelles sont mes voies de sortie, dans quel ordre les tenter, et que risque l’entreprise à chaque étape ?', hard: 2, kind: 'plan' },
  // Arabic
  { text: 'شكرا جزيلا، تصبح على خير', hard: 0, kind: 'talk' },
  { text: 'كم عدد أيام السنة الكبيسة؟', hard: 0, kind: 'facts' },
  { text: 'أعد كتابة هذه الجملة بأسلوب رسمي: أريد جوابا بسرعة.', hard: 0, kind: 'words' },
  { text: 'من فاز في مباراة أمس؟', hard: 0, kind: 'news' },
  { text: 'راتبي 7000 درهم، الإيجار 2300 والقرض 1450 والمصاريف 1900. كم شهرا أحتاج لتوفير 12000 درهم؟', hard: 1, kind: 'sums' },
  { text: 'لماذا يعطيني هذا الكود خطأ index out of range عندما تكون القائمة فارغة، وكيف أصلحه؟', hard: 1, kind: 'code' },
  { text: 'اقترح علي نظاما غذائيا لأسبوع بدون لحم، مع قائمة المشتريات.', hard: 1, kind: 'plan' },
  { text: 'برهن أنه لا توجد أعداد صحيحة موجبة تحقق x² = 3y² + 2، ثم ادرس الحالة العامة x² = 3y² + k.', hard: 2, kind: 'plan' },
  { text: 'نريد نقل نظام المستشفى من خادم واحد قديم إلى السحابة. البيانات حساسة، ولا يمكن التوقف أكثر من نصف ساعة، وهناك ثلاثة أنظمة أخرى تعتمد عليه. ضع خطة الانتقال مع المخاطر وطريقة الرجوع عند الفشل.', hard: 2, kind: 'plan' },
  { text: 'توفي والدي وترك بيتا وديونا وثلاثة ورثة لا يتفقون. أحدهم يسكن البيت ويرفض البيع. ما هي الخيارات القانونية، وما ترتيب الخطوات، وكيف نحمي حصة أختي القاصر؟', hard: 2, kind: 'plan' },
]
