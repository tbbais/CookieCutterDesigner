import { useEffect, useState } from 'react'
import { useI18n } from '../i18n/I18nContext'

interface Props {
  shapeCount: number
  onCancel: () => void
  onReset: (deleteShapes: boolean) => void
}

export function ResetDialog({ shapeCount, onCancel, onReset }: Props) {
  const { t } = useI18n()
  const [deleteShapes, setDeleteShapes] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onCancel])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal modal-small" role="dialog" aria-modal="true" aria-label={t('confirm.resetAll')}>
        <h2>{t('confirm.resetAll')}</h2>
        {shapeCount > 0 && (
          <label className="check">
            <input type="checkbox" checked={deleteShapes} onChange={(e) => setDeleteShapes(e.target.checked)} />
            {t('reset.deleteShapes', { n: shapeCount })}
          </label>
        )}
        <div className="row modal-actions">
          <button type="button" onClick={onCancel} autoFocus>
            {t('reset.cancel')}
          </button>
          <button type="button" className="danger" onClick={() => onReset(shapeCount > 0 && deleteShapes)}>
            {t('reset.confirm')}
          </button>
        </div>
      </div>
    </div>
  )
}
