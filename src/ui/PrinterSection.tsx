import { useState } from 'react'
import { PRINTER_PROFILES, type PrinterProfile } from '../config/printers'
import { useI18n } from '../i18n/I18nContext'
import { NumberField } from './NumberField'
import { Section } from './Section'
import { CUSTOM_ID, PRINTER_LIMITS, resolvePrinter, type Settings } from './settings'

interface Props {
  settings: Settings
  onChange: (patch: Partial<Settings>) => void
}

export function PrinterSection({ settings, onChange }: Props) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const printer = resolvePrinter(settings)
  const isSaved = settings.savedPrinters.some((p) => p.id === settings.printerId)

  /** Editing any field works on the custom copy, so built-in and saved profiles stay intact. */
  const edit = (patch: Partial<PrinterProfile>) =>
    onChange({
      printerId: CUSTOM_ID,
      customPrinter: { ...printer, ...patch, id: CUSTOM_ID, name: 'Custom' },
    })

  const save = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    const profile: PrinterProfile = { ...printer, id: `user-${Date.now()}`, name: trimmed }
    onChange({ savedPrinters: [...settings.savedPrinters, profile], printerId: profile.id })
    setName('')
  }

  const remove = () =>
    onChange({
      savedPrinters: settings.savedPrinters.filter((p) => p.id !== settings.printerId),
      printerId: CUSTOM_ID,
      customPrinter: { ...printer, id: CUSTOM_ID, name: 'Custom' },
    })

  const L = PRINTER_LIMITS
  return (
    <Section title={t('printer.title')}>
      <div className="field">
        <label htmlFor="printer-select">{t('printer.profile')}</label>
        <select id="printer-select" value={settings.printerId} onChange={(e) => onChange({ printerId: e.target.value })}>
          <optgroup label={t('printer.builtin')}>
            {PRINTER_PROFILES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
          {settings.savedPrinters.length > 0 && (
            <optgroup label={t('printer.saved')}>
              {settings.savedPrinters.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          <option value={CUSTOM_ID}>{t('printer.custom')}</option>
        </select>
      </div>
      <div className="grid-2">
        <NumberField slider={false} label={t('printer.nozzle')} value={printer.nozzleDiameter} {...L.nozzleDiameter} onChange={(v) => edit({ nozzleDiameter: v })} />
        <NumberField slider={false} label={t('printer.lineWidth')} value={printer.lineWidth} {...L.lineWidth} onChange={(v) => edit({ lineWidth: v })} />
        <NumberField slider={false} label={t('printer.bedX')} value={printer.bedX} {...L.bed} onChange={(v) => edit({ bedX: v })} />
        <NumberField slider={false} label={t('printer.bedY')} value={printer.bedY} {...L.bed} onChange={(v) => edit({ bedY: v })} />
        <NumberField slider={false} label={t('printer.bedZ')} value={printer.bedZ} {...L.bed} onChange={(v) => edit({ bedZ: v })} />
      </div>
      <p className="muted">{t('printer.editNote')}</p>
      <div className="row">
        <input
          type="text"
          aria-label={t('printer.name')}
          placeholder={t('printer.name')}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <button type="button" onClick={save} disabled={!name.trim()}>
          {t('printer.save')}
        </button>
        {isSaved && (
          <button type="button" className="danger" onClick={remove}>
            {t('printer.delete')}
          </button>
        )}
      </div>
    </Section>
  )
}
