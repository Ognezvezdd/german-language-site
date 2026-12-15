import type { LessonImportance } from '../types'

const levels: { value: LessonImportance; label: string }[] = [
  { value: 3, label: 'Высокая' },
  { value: 2, label: 'Обычная' },
  { value: 1, label: 'Низкая' },
]

export function WordImportance({ value, onChange, word }: {
  value?: LessonImportance
  onChange: (value: LessonImportance) => void
  word?: string
}) {
  return <label className="inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-muted">
    <span>Важность</span>
    <select
      value={value ?? ''}
      aria-label={word ? `Важность: ${word}` : 'Важность слова'}
      onChange={(event) => onChange(Number(event.target.value) as LessonImportance)}
      className="h-11 max-w-full rounded-xl border border-line bg-paper px-2.5 text-sm font-semibold text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      {!value && <option value="" disabled>Без оценки</option>}
      {levels.map((level) => <option key={level.value} value={level.value}>{level.value} · {level.label}</option>)}
    </select>
  </label>
}
