import type { ReactNode } from 'react'

export function Section({ title, children, collapsible, actions }: { title: string; children: ReactNode; collapsible?: boolean; actions?: ReactNode }) {
  if (collapsible) {
    return (
      <details className="section">
        <summary>{title}</summary>
        <div className="section-body">{children}</div>
      </details>
    )
  }
  return (
    <section className="section">
      <div className="section-head">
        <h2>{title}</h2>
        {actions}
      </div>
      <div className="section-body">{children}</div>
    </section>
  )
}
