import { Component, type ReactNode } from 'react'
import { Button } from './basics.tsx'

interface Props {
  /** When this changes, it is tried again. */
  of?: unknown
  /** What stands there instead. */
  instead: ReactNode | ((again: () => void) => ReactNode)
  children: ReactNode
}
/** Keeps a fault in its place. Without it, one part that can't be drawn takes the whole window away. */
export class Safe extends Component<Props, { failed: boolean; of: unknown }> {
  override state = { failed: false, of: this.props.of }
  static getDerivedStateFromError(): { failed: boolean } { return { failed: true } }
  static getDerivedStateFromProps(props: Props, was: { of: unknown }): { failed: boolean; of: unknown } | null { return Object.is(props.of, was.of) ? null : { failed: false, of: props.of } }
  override render(): ReactNode {
    const { instead, children } = this.props
    return !this.state.failed ? children : typeof instead === 'function' ? instead(() => this.setState({ failed: false })) : instead
  }
}
/** For a whole page or side. */
export const broken = (again: () => void): ReactNode => (
  <div className="broken" role="alert">
    <h2>This part can’t be shown</h2>
    <p>Something in it went wrong. Your chats are safe, and the rest of the app goes on.</p>
    <div><Button small onClick={again}>Try again</Button><Button small look="quiet" onClick={() => location.reload()}>Load the window again</Button></div>
  </div>
)
