import { CalendarLink } from './calendar.ts'
import type { Ends } from './door.ts'
import { Forgejo } from './forgejo.ts'
import { GitLab } from './gitlab.ts'
import { Joplin } from './joplin.ts'
import { Miniflux } from './miniflux.ts'
import { Ntfy } from './ntfy.ts'
import { Zotero } from './zotero.ts'
import { HomeAssistant } from './homeassistant.ts'
import { Linear } from './linear.ts'
import { Nextcloud } from './nextcloud.ts'
import { Vikunja } from './vikunja.ts'
import { Paperless } from './paperless.ts'
import { Matrix } from './matrix.ts'
import { CalDav } from './caldav.ts'
import { Wallabag } from './wallabag.ts'
import { MailLine } from './mail.ts'
import type { Line } from './line.ts'

/** The line of each service that is used with a key and speaks plain HTTPS. */
export const LINES: Record<string, (e: Ends) => Line> = {
  'calendar-link': (e) => new CalendarLink(e),
  'home-assistant': (e) => new HomeAssistant(e),
  gitlab: (e) => new GitLab(e),
  nextcloud: (e) => new Nextcloud(e),
  mail: (e) => new MailLine(e),
  vikunja: (e) => new Vikunja(e),
  paperless: (e) => new Paperless(e),
  matrix: (e) => new Matrix(e),
  caldav: (e) => new CalDav(e),
  wallabag: (e) => new Wallabag(e),
  linear: (e) => new Linear(e),
  zotero: (e) => new Zotero(e),
  forgejo: (e) => new Forgejo(e),
  miniflux: (e) => new Miniflux(e),
  ntfy: (e) => new Ntfy(e),
  joplin: (e) => new Joplin(e),
}
