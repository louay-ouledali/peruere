/**
 * Mail providers whose servers are known from the address. Each was read on the provider's own pages on 29 December 2026.
 * `smtp` is there only where sending with TLS from the first byte (port 465) is documented. `no`: it can't be connected, said before a password is typed.
 * `app`: only an app password works. `page`: where that password is made, or where the provider says how to set up a mail program.
 */
export interface MailProvider { name: string; domains: readonly string[]; imap?: string; smtp?: string; app?: true; page: string; note?: string; no?: string }

const SWITCH = 'Switch on IMAP in the settings of your mailbox first.'
const TWO_STEP = 'With two step sign in you need an app password here.'
export const MAIL_PROVIDERS: readonly MailProvider[] = [
  { name: 'Gmail', domains: ['gmail.com', 'googlemail.com'], imap: 'imap.gmail.com', smtp: 'smtp.gmail.com', app: true, page: 'https://support.google.com/accounts/answer/185833', note: 'Google gives app passwords only with two step sign in switched on.' },
  { name: 'Outlook.com', domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'outlook.fr', 'hotmail.fr', 'outlook.de', 'hotmail.de', 'hotmail.co.uk', 'hotmail.it'], page: 'https://support.microsoft.com/en-us/office/pop-imap-and-smtp-settings-8361e398-8af4-4e97-b147-6c6c4ac95353', no: 'Outlook.com and Hotmail don\'t let a mail program sign in with a password, so they can\'t be connected this way. Choose Outlook Mail among the services instead.' },
  { name: 'Yahoo Mail', domains: ['yahoo.com', 'yahoo.fr', 'yahoo.de', 'yahoo.co.uk', 'yahoo.it', 'yahoo.es'], imap: 'imap.mail.yahoo.com', smtp: 'smtp.mail.yahoo.com', app: true, page: 'https://help.yahoo.com/kb/SLN15241.html' },
  { name: 'iCloud Mail', domains: ['icloud.com', 'me.com', 'mac.com'], imap: 'imap.mail.me.com', app: true, page: 'https://support.apple.com/en-us/102654', note: 'Reading works. Sending from here does not yet.' },
  { name: 'Fastmail', domains: ['fastmail.com', 'fastmail.fm'], imap: 'imap.fastmail.com', smtp: 'smtp.fastmail.com', app: true, page: 'https://www.fastmail.com/help/articles/360058752854', note: 'The Basic plan has no access for mail programs.' },
  { name: 'Zoho Mail', domains: ['zoho.com'], imap: 'imap.zoho.com', smtp: 'smtp.zoho.com', page: 'https://www.zoho.com/mail/help/imap-access.html', note: `${SWITCH} ${TWO_STEP} New free accounts have no IMAP.` },
  { name: 'GMX', domains: ['gmx.net', 'gmx.de', 'gmx.at', 'gmx.ch'], imap: 'imap.gmx.net', smtp: 'mail.gmx.net', page: 'https://hilfe.gmx.net/sicherheit/2fa/anwendungsspezifisches-passwort.html', note: `${SWITCH} ${TWO_STEP}` },
  { name: 'GMX', domains: ['gmx.com'], imap: 'imap.gmx.com', smtp: 'mail.gmx.com', page: 'https://support.gmx.com/pop-imap/imap/server.html', note: `${SWITCH} ${TWO_STEP}` },
  { name: 'WEB.DE', domains: ['web.de'], imap: 'imap.web.de', smtp: 'smtp.web.de', page: 'https://hilfe.web.de/sicherheit/2fa/anwendungsspezifisches-passwort.html', note: `${SWITCH} ${TWO_STEP}` },
  { name: 'La Poste', domains: ['laposte.net'], imap: 'imap.laposte.net', page: 'https://aide.laposte.net/kb/guide/fr/comment-parametrer-un-logiciel-de-messagerie-pour-envoyer-et-recevoir-mes-courriers-electroniques-hezo9Creu6', note: 'Reading works. Sending from here does not yet.' },
  { name: 'Proton Mail', domains: ['proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me'], page: 'https://proton.me/support/imap-smtp-and-pop3-setup', no: 'Proton Mail opens to mail programs only through its own Bridge, which can\'t be connected here.' },
  { name: 'Tuta', domains: ['tuta.com', 'tutanota.com', 'tutanota.de', 'tutamail.com', 'tuta.io', 'keemail.me'], page: 'https://tuta.com/blog/desktop-clients-tutanota', no: 'Tuta offers no access for mail programs, so it can\'t be connected here.' },
  { name: 'Libero Mail', domains: ['libero.it'], imap: 'imapmail.libero.it', smtp: 'smtp.libero.it', page: 'https://aiuto.libero.it/articolo/mail/configurare-libero-mail-con-client-di-posta-imap-e-smtp/' },
  { name: 'Virgilio Mail', domains: ['virgilio.it'], imap: 'in.virgilio.it', smtp: 'out.virgilio.it', page: 'https://aiuto.virgilio.it/articolo/mail/configurare-virgilio-mail-con-client-di-posta-imap-e-smtp/' },
  { name: 'Seznam', domains: ['seznam.cz', 'email.cz'], imap: 'imap.seznam.cz', smtp: 'smtp.seznam.cz', page: 'https://o-seznam.cz/napoveda/ucet/dvoufazove-overeni/postovni-programy/', note: TWO_STEP },
  { name: 'WP Poczta', domains: ['wp.pl'], imap: 'imap.wp.pl', smtp: 'smtp.wp.pl', page: 'https://pomoc.wp.pl/jak-skonfigurowac-program-pocztowy', note: `${SWITCH} ${TWO_STEP}` },
  { name: 'o2', domains: ['o2.pl'], imap: 'poczta.o2.pl', smtp: 'poczta.o2.pl', page: 'https://pomoc.o2.pl/jak-skonfigurowac-program-pocztowy', note: `${SWITCH} ${TWO_STEP}` },
  { name: 'Onet Poczta', domains: ['onet.pl', 'poczta.onet.pl'], imap: 'imap.poczta.onet.pl', smtp: 'smtp.poczta.onet.pl', page: 'https://pomoc.poczta.onet.pl/programy-pocztowe/adresy-serwerow-potrzebne-do-konfiguracji/x0e6sqz', note: SWITCH },
  { name: 'Yandex Mail', domains: ['yandex.com', 'yandex.ru', 'ya.ru'], imap: 'imap.yandex.com', smtp: 'smtp.yandex.com', app: true, page: 'https://id.yandex.com/security/app-passwords' },
  { name: 'mailbox.org', domains: ['mailbox.org'], imap: 'imap.mailbox.org', smtp: 'smtp.mailbox.org', page: 'https://kb.mailbox.org/de/privat/sicherheit-und-privatsphaere/applikationspasswoerter-fuer-externe-programme/', note: TWO_STEP },
  { name: 'mail.com', domains: ['mail.com'], imap: 'imap.mail.com', smtp: 'smtp.mail.com', page: 'https://support.mail.com/security/2fa/application-specific-passwords.html', note: 'Only the Premium plan has access for mail programs.' },
  { name: 'Runbox', domains: ['runbox.com'], imap: 'mail.runbox.com', smtp: 'mail.runbox.com', page: 'https://help.runbox.com/account-security/', note: TWO_STEP },
  { name: 'Bluewin', domains: ['bluewin.ch'], imap: 'imaps.bluewin.ch', smtp: 'smtpauths.bluewin.ch', page: 'https://www.swisscom.ch/en/residential/help/e-mail/setup.html', note: 'Use the password of the mailbox, not the one of your Swisscom account.' },
  { name: 'freenet', domains: ['freenet.de'], imap: 'mx.freenet.de', smtp: 'mx.freenet.de', page: 'https://kundenservice.freenet.de/faq/e-mail-client-mail/einstellungen-serverdaten-fuer-alle-e-mail-programme/' },
  { name: 'SAPO Mail', domains: ['sapo.pt'], imap: 'imap.sapo.pt', smtp: 'smtp.sapo.pt', page: 'https://ajuda.sapo.pt/configurar-programa-de-email/', note: 'Only the Premium plan has access for mail programs.' },
]

export function mailProvider(address: string): MailProvider | undefined {
  const domain = /@([^@\s]+)$/.exec(address.trim().toLowerCase())?.[1]
  return domain ? MAIL_PROVIDERS.find((p) => p.domains.includes(domain)) : undefined
}

/** The line at the top of a letter that names the mail it answers, and what stands behind a right one. It is never shown and never copied. */
export const ANSWERS_LINE = /^\W*answers\W*:(?<is>.*)$/i, ANSWERS_WHICH = /^[\s*`]*(google-mail|outlook-mail|mail)\s+([\w+/=:-]{1,1100})[\s*`]*$/
/** Words of an answer or of a letter, without those lines. */
export const unmarked = (text: string): string => text.split('\n').filter((l) => { const is = ANSWERS_LINE.exec(l.replace(/\r$/, ''))?.groups?.['is']; return is === undefined || !ANSWERS_WHICH.test(is) }).join('\n')
