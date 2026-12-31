import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify, type KeyObject } from 'node:crypto'
import { z } from 'zod'
import { BRAND, type TeamRole } from '@app/shared'

/**
 * Who somebody is in a team: a key made for this team on this computer. Whoever can push to the Git place can write there,
 * but can't sign for somebody else. The name of the team is made from the owner's key, so nobody can stand in for the owner either.
 */
/** Stands in front of everything that is signed or written for a team, and in the names at the Git place. */
export const SPACE = BRAND.id
const HEAD = Buffer.from('302a300506032b6570032100', 'hex')
const publicKey = (key: string): KeyObject => createPublicKey({ key: Buffer.concat([HEAD, Buffer.from(key, 'base64url')]), format: 'der', type: 'spki' })
const secretKey = (seed: string): KeyObject => createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(seed, 'base64url')]), format: 'der', type: 'pkcs8' })

export interface Keys { key: string; secret: string }
export function makeKeys(): Keys {
  const { publicKey: p, privateKey: s } = generateKeyPairSync('ed25519')
  return { key: p.export({ type: 'spki', format: 'der' }).subarray(12).toString('base64url'), secret: s.export({ type: 'pkcs8', format: 'der' }).subarray(16).toString('base64url') }
}
/** The first word says what is signed, so a signature for one thing can't pass for another. */
const said = (what: string, text: string): Buffer => Buffer.from(`${SPACE} ${what}\n${text}`)
export const signed = (secret: string, what: string, text: string): string => sign(null, said(what, text), secretKey(secret)).toString('base64url')
export function isSigned(key: string, what: string, text: string, signature: string): boolean {
  try { return verify(null, said(what, text), publicKey(key), Buffer.from(signature, 'base64url')) } catch { return false }
}
export const idOf = (key: string): string => createHash('sha256').update(`${SPACE} person ${key}`).digest('hex').slice(0, 32)
export const teamOf = (ownerKey: string): string => createHash('sha256').update(`${SPACE} team ${ownerKey}`).digest('hex').slice(0, 32)

export const KEY = z.string().regex(/^[\w-]{43}$/), SIGNATURE = z.string().regex(/^[\w-]{86}$/)
/** The owner lets the holder of a second key in, for a while. */
export const invitation = z.strictObject({ key: KEY, role: z.enum(['member', 'viewer']), until: z.iso.datetime(), by: SIGNATURE })
export type Invitation = z.infer<typeof invitation>
const words = (i: Omit<Invitation, 'by'>): string => `${i.key} ${i.role} ${i.until}`
export function invite(ownerSecret: string, role: 'member' | 'viewer', until: string): { invitation: Invitation; secret: string } {
  const { key, secret } = makeKeys(), i = { key, role, until }
  return { invitation: { ...i, by: signed(ownerSecret, 'invitation', words(i)) }, secret }
}
/** What a member shows to everybody: the invitation, and that they held its key. */
export const pass = z.strictObject({ invitation, by: SIGNATURE })
export type Pass = z.infer<typeof pass>
export const accept = (i: Invitation, secret: string, key: string): Pass => ({ invitation: i, by: signed(secret, 'join', key) })
/** The role a pass gives, or null when it isn't real. Whether it is still in time is for the caller. */
export function roleBy(ownerKey: string, p: Pass, key: string): TeamRole | null {
  const { by, ...i } = p.invitation
  return isSigned(ownerKey, 'invitation', words(i), by) && isSigned(i.key, 'join', key, p.by) ? i.role : null
}

const START = `${SPACE}-team:`
const link = z.strictObject({ v: z.literal(1), team: z.string().min(1).max(60), from: z.string().min(1).max(60), owner: KEY, invitation, secret: KEY })
export type Link = z.infer<typeof link>
export const writeLink = (l: Link): string => START + Buffer.from(JSON.stringify(l)).toString('base64url')
export function readLink(text: string): Link {
  const t = text.trim()
  try {
    if (!t.startsWith(START) || t.length > 4_000) throw new Error()
    const l = link.parse(JSON.parse(Buffer.from(t.slice(START.length), 'base64url').toString('utf8')))
    const { by, ...i } = l.invitation
    if (!isSigned(l.owner, 'invitation', words(i), by)) throw new Error()
    return l
  } catch { throw new Error('This is not a complete invitation. Copy the whole link again.') }
}
