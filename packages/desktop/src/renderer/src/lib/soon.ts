/** The answer when it is there in time, and `instead` otherwise. `keep` gets the answer whenever it comes. */
export function soon<T>(asked: Promise<T>, ms: number, instead: T, keep: (answer: T) => void): Promise<T> {
  return new Promise((done) => {
    const late = setTimeout(() => done(instead), ms)
    asked.then((answer) => { clearTimeout(late); keep(answer); done(answer) }, () => { clearTimeout(late); done(instead) })
  })
}
