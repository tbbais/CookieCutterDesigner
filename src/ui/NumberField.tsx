import { useId, useState } from 'react'
import { useI18n } from '../i18n/I18nContext'

interface Props {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  /** Show a slider next to the number input. */
  slider?: boolean
  readOnly?: boolean
  hint?: string
  onChange?: (value: number) => void
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

export function NumberField({ label, value, min, max, step, unit = 'mm', slider = true, readOnly, hint, onChange }: Props) {
  const id = useId()
  const { fmt } = useI18n()
  // While typing, keep the raw text so partial input like "1." is not rewritten.
  const [draft, setDraft] = useState<string | null>(null)
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)) + 1)
  const shown = String(Math.round(value * 10 ** decimals) / 10 ** decimals)

  const commitDraft = () => {
    const n = parseFloat((draft ?? '').replace(',', '.'))
    if (Number.isFinite(n)) onChange?.(clamp(n, min, max))
    setDraft(null)
  }

  return (
    <div className={`field${readOnly ? ' field-readonly' : ''}`}>
      <label htmlFor={id}>
        {label}
        {hint && <span className="field-hint">{hint}</span>}
      </label>
      <div className="field-controls">
        {slider && (
          <input
            type="range"
            aria-label={label}
            min={min}
            max={max}
            step={step}
            value={clamp(value, min, max)}
            disabled={readOnly}
            onChange={(e) => onChange?.(parseFloat(e.target.value))}
          />
        )}
        <span className="number-wrap">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={min}
            max={max}
            step={step}
            value={draft ?? shown}
            readOnly={readOnly}
            title={readOnly ? fmt(value) : undefined}
            onChange={(e) => {
              setDraft(e.target.value)
              const n = parseFloat(e.target.value)
              if (Number.isFinite(n) && n >= min && n <= max) onChange?.(n)
            }}
            onBlur={() => draft !== null && commitDraft()}
          />
          <span className="unit">{unit}</span>
        </span>
      </div>
    </div>
  )
}
