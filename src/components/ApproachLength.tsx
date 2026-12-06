import type { ApproachSize } from '../types'
import { approachSizes } from '../lib/study'
import { Chip } from './ui'

export function ApproachLength({ value, onChange, disabled }: {
  value: ApproachSize
  onChange: (value: ApproachSize) => void
  disabled?: boolean
}) {
  return <div role="group" aria-label="Длина подхода" className="flex flex-wrap items-center gap-x-3 gap-y-2">
    <span className="text-sm font-medium text-muted">Карточек за подход</span>
    <div className="flex flex-wrap gap-1.5">
      {approachSizes.map((size) => <Chip key={size} type="button" active={value === size}
        aria-pressed={value === size} disabled={disabled} onClick={() => onChange(size)}
        className="min-h-11 min-w-11 disabled:opacity-45">{size}</Chip>)}
    </div>
  </div>
}
