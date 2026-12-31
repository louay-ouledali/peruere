import { useSide } from './side.ts'
import { writeWords } from './words.ts'

/** Puts words into the message box, before what stands there already. Nothing is sent: the user reads it first and can add to it. */
export function putToChat(draft: string, words: string): void {
  writeWords(draft, (was) => (was.trim() ? `${words}\n\n${was}` : words))
  // Where only one of both has room, the box would stay out of sight behind the side.
  if (!document.querySelector('.composer textarea')?.checkVisibility()) useSide.setState({ open: false })
  // The words stand there first. Then the end of them is where to go on.
  setTimeout(() => { const field = document.querySelector<HTMLTextAreaElement>('.composer textarea'); field?.focus(); field?.setSelectionRange(field.value.length, field.value.length); if (field) field.scrollTop = field.scrollHeight }, 30)
}
