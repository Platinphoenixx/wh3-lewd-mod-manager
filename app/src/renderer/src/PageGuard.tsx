import { Component, Fragment, type ReactNode } from 'react'
import { noteError, reportBug } from './bugs'
import { t } from './i18n'

/**
 * Keeps an error on one page from blanking the whole window: the tabs stay usable and the page says what broke
 * (a catalog entry the page did not expect, say). Remounted with each tab, so switching tabs starts fresh.
 */
export class PageGuard extends Component<{ children: ReactNode; onReset: () => void }, { error: Error | null; round: number }> {
  state = { error: null as Error | null, round: 0 }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    noteError(`Page broke: ${error.message} | ${(error.stack ?? '').split('\n').slice(1, 4).map((l) => l.trim()).join(' | ')}`)
  }

  render() {
    const { error } = this.state
    // A new round remounts the page, so it starts from its first screen instead of the one that broke.
    if (!error) return <Fragment key={this.state.round}>{this.props.children}</Fragment>
    return (
      <section className="page-error">
        <h2>{t('This page ran into a problem')}</h2>
        <p className="muted">{t('The other tabs still work. Please report it: the text below goes with the report.')}</p>
        <pre className="small">{error.message}</pre>
        <button className="primary" onClick={reportBug}>{t('Report a bug')}</button>{' '}
        <button onClick={() => { this.setState({ error: null, round: this.state.round + 1 }); this.props.onReset() }}>{t('Back to the start')}</button>
      </section>
    )
  }
}
