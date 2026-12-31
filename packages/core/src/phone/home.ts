import { networkInterfaces } from 'node:os'
import type { HomeAddress } from '@app/shared'

export interface Home extends HomeAddress { netmask: string }

/** Connections that lead to machines inside this computer, not to a phone. */
const INSIDE = /vethernet|virtual|vmware|vbox|docker|wsl|hyper-v|loopback|^(veth|br-|virbr)/i
const number = (ip: string): number => ip.split('.').reduce((n, p) => n * 256 + Number(p), 0)
const isHome = (ip: string): boolean => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip)

/** Addresses in home networks only. One that the internet can reach is never offered. */
export function homes(all = networkInterfaces()): Home[] {
  return Object.entries(all).flatMap(([name, list]) => (list ?? []).filter((a) => a.family === 'IPv4' && !a.internal && isHome(a.address)).map((a) => ({ address: a.address, name, netmask: a.netmask })))
    .sort((a, b) => Number(INSIDE.test(a.name)) - Number(INSIDE.test(b.name)))
}
/** The other side is in the same network, not somewhere behind the router. */
export function near(home: { address: string; netmask: string }, other: string | undefined): boolean {
  const ip = (other ?? '').replace(/^::ffff:/i, '')
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false
  const size = 2 ** 32 - number(home.netmask)
  return Math.floor(number(ip) / size) === Math.floor(number(home.address) / size)
}
