import { useCallback, useEffect, useMemo, useState } from 'react'
import { initGeometry } from './geometry/offset'
import { I18nContext, createI18n } from './i18n/I18nContext'
import { ResetDialog } from './ui/ResetDialog'
import { Designer, type StageView } from './ui/Designer'
import { type CustomShape } from './shapes/customShape'
import { loadCustomShapes, saveCustomShapes, type Project } from './shapes/projectFile'
import { defaultSettings, loadSettings, saveSettings, type Settings } from './ui/settings'

export default function App() {
  const [ready, setReady] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
  const [customShapes, setCustomShapes] = useState<CustomShape[]>(() => loadCustomShapes(safeStorage()))
  const [settings, setSettings] = useState<Settings>(() =>
    loadSettings(safeStorage(), navigator.language, customShapes.map((s) => s.id)),
  )
  const [initialView, setInitialView] = useState<StageView>('preview')
  const i18n = useMemo(() => createI18n(settings.lang), [settings.lang])

  useEffect(() => {
    initGeometry().then(
      () => {
        // ?view=edit or ?view=3d only picks the initial tab; nothing is created or saved.
        const view = new URLSearchParams(window.location.search).get('view')
        if (view === 'edit') setInitialView('edit')
        else if (view === '3d') setInitialView('preview')
        setReady(true)
      },
      () => setLoadFailed(true),
    )
  }, [])

  useEffect(() => saveSettings(safeStorage(), settings), [settings])
  useEffect(() => saveCustomShapes(safeStorage(), customShapes), [customShapes])
  useEffect(() => {
    document.documentElement.lang = settings.lang
    document.title = i18n.t('app.title')
  }, [settings.lang, i18n])

  const patch = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), [])
  const [resetOpen, setResetOpen] = useState(false)
  const openReset = useCallback(() => setResetOpen(true), [])
  const doReset = useCallback((deleteShapes: boolean) => {
    // Shapes are persisted from state, so clearing the state clears localStorage too.
    if (deleteShapes) setCustomShapes([])
    setSettings((s) => defaultSettings(s.lang))
    setResetOpen(false)
  }, [])

  const importProject = useCallback((project: Project) => {
    setCustomShapes(project.customShapes)
    setSettings(project.settings)
  }, [])

  return (
    <I18nContext.Provider value={i18n}>
      {loadFailed ? (
        <div className="splash error">{i18n.t('app.loadError')}</div>
      ) : !ready ? (
        <div className="splash">{i18n.t('app.loading')}</div>
      ) : (
        <Designer
          settings={settings}
          onChange={patch}
          onResetAll={openReset}
          customShapes={customShapes}
          setCustomShapes={setCustomShapes}
          onImportProject={importProject}
          initialView={initialView}
        />
      )}
      {resetOpen && (
        <ResetDialog shapeCount={customShapes.length} onCancel={() => setResetOpen(false)} onReset={doReset} />
      )}
    </I18nContext.Provider>
  )
}

function safeStorage(): Storage | undefined {
  try {
    return window.localStorage
  } catch {
    return undefined
  }
}
