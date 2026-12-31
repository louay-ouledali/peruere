/** Writes spoken words where the cursor is, in any program. Windows gets them as if they came from a keyboard, so nothing touches the clipboard. */
const SIZE = 40, UNICODE = 0x0004, UP = 0x0002
/** One press and one release for each unit of the text. Line breaks become blanks: in many programs Enter would send what stands there. */
export function pressesOf(text: string): Buffer {
  const plain = text.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\u0000-\u001f\u007f]/g, ' '), all = Buffer.alloc(plain.length * 2 * SIZE)
  for (let i = 0; i < plain.length; i++) for (const up of [0, 1]) {
    const at = (i * 2 + up) * SIZE
    all.writeUInt32LE(1, at); all.writeUInt16LE(plain.charCodeAt(i), at + 10); all.writeUInt32LE(UNICODE | (up ? UP : 0), at + 12)
  }
  return all
}
interface Hands { send: (count: number, presses: Buffer) => number; held: () => boolean; wait: (ms: number) => Promise<void> }
/** So many units go at once. More of them, and slow programs lose some. */
const AT_ONCE = 32
/** False when Windows didn't take all of it, so the caller can help in another way. */
export async function typeWith(text: string, h: Hands): Promise<boolean> {
  // The keys that called it may still be down, and with Ctrl held every letter would be a command.
  for (let i = 0; i < 40 && h.held(); i++) await h.wait(50)
  if (h.held()) return false
  const all = pressesOf(text)
  for (let at = 0; at < all.length; at += AT_ONCE * 2 * SIZE) {
    const part = all.subarray(at, at + AT_ONCE * 2 * SIZE)
    if (h.send(part.length / SIZE, part) !== part.length / SIZE) return false
    await h.wait(8)
  }
  return true
}
let hands: Hands | null = null
/** Only on Windows. Anywhere else nothing is typed. */
export async function typeText(text: string): Promise<boolean> {
  const h = await keyboard()
  return h ? typeWith(text, h) : false
}
async function keyboard(): Promise<Hands | null> {
  if (process.platform !== 'win32') return null
  if (!hands) {
    const { default: koffi } = await import('koffi'), user = koffi.load('user32.dll')
    const input = user.func('uint32 __stdcall SendInput(uint32 n, uint8* inputs, int32 size)'), key = user.func('int16 __stdcall GetAsyncKeyState(int32 key)')
    hands = { send: (n, b) => input(n, b, SIZE) as number, held: () => [0x10, 0x11, 0x12, 0x5b, 0x5c].some((k) => ((key(k) as number) & 0x8000) !== 0), wait: (ms) => new Promise((r) => { setTimeout(r, ms) }) }
  }
  return hands
}

/** Presses of Ctrl with a letter, as for copying and pasting. */
export function chordOf(letter: 'c' | 'v'): Buffer {
  const keys: [number, boolean][] = [[0x11, false], [letter.toUpperCase().charCodeAt(0), false], [letter.toUpperCase().charCodeAt(0), true], [0x11, true]], all = Buffer.alloc(keys.length * SIZE)
  for (const [i, [vk, up]] of keys.entries()) { all.writeUInt32LE(1, i * SIZE); all.writeUInt16LE(vk, i * SIZE + 8); all.writeUInt32LE(up ? UP : 0, i * SIZE + 12) }
  return all
}
async function chordWith(letter: 'c' | 'v', h: Hands): Promise<boolean> {
  for (let i = 0; i < 40 && h.held(); i++) await h.wait(50)
  if (h.held()) return false
  const all = chordOf(letter)
  return h.send(all.length / SIZE, all) === all.length / SIZE
}
/** Only on Windows. */
export async function chord(letter: 'c' | 'v'): Promise<boolean> {
  const h = await keyboard()
  return h ? chordWith(letter, h) : false
}
/** The window that is in front: which one, whose, and of which kind. null: there is none to be found. */
export async function frontWindow(): Promise<{ handle: string; pid: number; kind: string } | null> {
  if (process.platform !== 'win32') return null
  const { default: koffi } = await import('koffi')
  if (!look) {
    const user = koffi.load('user32.dll')
    look = {
      front: user.func('void* __stdcall GetForegroundWindow()'), kind: user.func('int __stdcall GetClassNameW(void* h, _Out_ uint16* name, int max)'),
      owner: user.func('uint32 __stdcall GetWindowThreadProcessId(void* h, _Out_ uint32* pid)'),
    }
  }
  const h = look.front() as unknown
  if (!h) return null
  const name = new Uint16Array(128), length = look.kind(h, name, name.length) as number, pid = [0]
  look.owner(h, pid)
  return { handle: String(koffi.address(h as never)), pid: pid[0]!, kind: String.fromCharCode(...name.subarray(0, length)) }
}
let look: Record<'front' | 'kind' | 'owner', (...a: unknown[]) => unknown> | null = null
