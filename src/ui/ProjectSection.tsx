import { useRef, useState } from 'react'
import { useI18n } from '../i18n/I18nContext'
import type { DictKey } from '../i18n/dictionaries'
import type { CustomShape } from '../shapes/customShape'
import { parseProject, serializeProject, type Project } from '../shapes/projectFile'
import { downloadBlob } from './download'
import { Section } from './Section'
import type { Settings } from './settings'

interface Props {
  settings: Settings
  customShapes: readonly CustomShape[]
  onImport: (project: Project) => void
}

export function ProjectSection({ settings, customShapes, onImport }: Props) {
  const { t, lang } = useI18n()
  const fileInput = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null)

  const exportProject = () => {
    downloadBlob(serializeProject(settings, customShapes), 'cookie-cutter-project.json', 'application/json')
  }

  const importFile = async (file: File) => {
    let text: string
    try {
      text = await file.text()
    } catch {
      setMessage({ kind: 'error', text: t('file.readError') })
      return
    }
    const result = parseProject(text, lang)
    if (!result.ok) {
      const text =
        result.error === 'invalidShape' && result.index !== undefined
          ? t('project.error.invalidShapeAt', { n: result.index + 1 })
          : t(`project.error.${result.error}` as DictKey)
      setMessage({ kind: 'error', text })
      return
    }
    if (!window.confirm(t('project.confirm'))) return
    onImport(result.project)
    setMessage({ kind: 'ok', text: t('project.imported', { count: result.project.customShapes.length }) })
  }

  return (
    <Section title={t('project.title')}>
      <p className="muted">{t('project.note')}</p>
      <div className="row">
        <button type="button" onClick={exportProject}>
          {t('project.export')}
        </button>
        <button type="button" onClick={() => fileInput.current?.click()}>
          {t('project.import')}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label={t('project.import')}
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) void importFile(file)
            e.target.value = ''
          }}
        />
      </div>
      {message && <p className={`callout ${message.kind === 'ok' ? 'callout-ok' : 'callout-error'}`}>{message.text}</p>}
    </Section>
  )
}
