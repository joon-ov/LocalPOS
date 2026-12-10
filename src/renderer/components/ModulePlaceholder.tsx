import type { ReactNode } from 'react'
import { Card } from './ui/Card'
import { Badge } from './ui/Badge'

export function ModulePlaceholder({
  title,
  milestone,
  description,
  icon,
  children,
}: {
  title: string
  milestone: string
  description: string
  icon?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-brand-900">{title}</h1>
        <p className="mt-1 text-sm text-ink-600">{description}</p>
      </div>

      <Card className="flex flex-col items-center gap-4 px-8 py-14 text-center">
        {icon ? (
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            {icon}
          </div>
        ) : null}
        <Badge tone="info">Scheduled for {milestone}</Badge>
        <p className="max-w-md text-sm text-ink-600">
          This screen is a placeholder in the M1 foundation build. The module will be implemented in a
          later milestone, one at a time, as specified.
        </p>
        {children}
      </Card>
    </div>
  )
}
