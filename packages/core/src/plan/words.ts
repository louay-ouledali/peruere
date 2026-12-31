const FORM = `the goal; what is there now, with the files you really read; what is decided and why; then the tasks in order; at the end what is still unclear. A task is one line "- [ ] title". Below it, two spaces further in, stand "- Files: \`one\`, \`two\`", "- Done means: what is true then", "- Check: \`one command\`" or one sentence on what has to be seen, and "- After: 1, 2" when it needs other tasks first. Make tasks small enough that each can be done and checked alone.`
const before = 'Look first, and read what the task is about. If an answer of mine would change the plan, ask me at most three short questions and wait. Otherwise write the plan'
/** Stands in front of the message with which plan mode begins. What may happen in it is decided in the gate, not here. */
export const PLAN_MODE = {
  folder: `(Plan mode is on: we plan now, and the work comes later. ${before} with write_file into one new file, plans/<short-name>.md, and change that file when I want it changed. It holds: ${FORM} What only I can decide, ask me with ask_user before you write it down, if you have it. Then tell me in two or three sentences what the plan does, without repeating it.)`,
  chat: `(Plan mode is on: we plan now, and the work comes later. ${before} as one Markdown file with make_file. It holds: ${FORM} What only I can decide, ask me with ask_user before you write it down, if you have it. Then tell me in two or three sentences what the plan does, without repeating it.)`,
}
export const PLAN_STILL = '(Plan mode is still on.)'
export const PLAN_OVER = '(Plan mode is off now. Work as usual.)'
