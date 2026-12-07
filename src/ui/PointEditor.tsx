import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { DetailLine, Vec2 } from '../geometry/types'
import { useI18n } from '../i18n/I18nContext'
import {
  MAX_DETAIL_LINES,
  MAX_DETAIL_POINTS,
  insertPointOnNearestEdge,
  isCustomShapeSimple,
  minPoints,
  movePoint,
  removePoint,
  resolveCustomShapeRaw,
  type CustomShape,
} from '../shapes/customShape'
import { fullToHalf, halfToFull } from '../shapes/mirror'
import { clampViewWidth, fitView, gridStep, pinchView, snapPoint, zoomAt, type View } from './editorView'
import { emptyHistory, pushHistory, redoHistory, undoHistory, type History } from './history'

interface EditState {
  points: Vec2[]
  mirror: boolean
  details: DetailLine[]
}

type Tool = 'outline' | 'details'

type Pt = { x: number; y: number }

type Drag =
  | { kind: 'point'; index: number; offset: Vec2; pushed: boolean }
  | { kind: 'dpoint'; line: number; index: number; offset: Vec2; pushed: boolean }
  | { kind: 'pan'; startX: number; startY: number; view: View }
  /** Detail tool background: a click adds a point, a drag pans. */
  | { kind: 'bg'; startX: number; startY: number; view: View; world: Vec2; moved: boolean }

interface Props {
  shape: CustomShape
  onChange: (shape: CustomShape) => void
}

const pathOf = (pts: readonly Vec2[], closed: boolean) =>
  pts.length === 0 ? '' : `M${pts.map((p) => `${p[0]} ${p[1]}`).join('L')}${closed ? 'Z' : ''}`

export function PointEditor({ shape, onChange }: Props) {
  const { t, fmt } = useI18n()
  const svgRef = useRef<SVGSVGElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [view, setView] = useState<View>({ cx: 0, cy: 0, w: 60 })
  const [selected, setSelected] = useState<number | null>(null)
  const [tool, setTool] = useState<Tool>('outline')
  const [selLine, setSelLine] = useState<number | null>(null)
  const [draft, setDraft] = useState<Vec2[] | null>(null)
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  const [snap, setSnap] = useState(true)
  const [history, setHistory] = useState<History<EditState>>(emptyHistory)
  const [message, setMessage] = useState<string | null>(null)
  const drag = useRef<Drag | null>(null)
  const pointers = useRef(new Map<number, Pt>())
  const pinch = useRef<{ view: View; m0: Vec2; d0: number } | null>(null)

  const shapeRef = useRef(shape)
  shapeRef.current = shape
  const state: EditState = { points: shape.points, mirror: shape.mirror, details: shape.details ?? [] }
  const cur = useRef(state)
  cur.current = state
  const viewRef = useRef(view)
  viewRef.current = view
  const draftRef = useRef(draft)
  draftRef.current = draft
  const snapRef = useRef(snap)
  snapRef.current = snap

  // Track the element size.
  useLayoutEffect(() => {
    const el = svgRef.current
    if (!el) return
    const update = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const ready = size.w > 0 && size.h > 0
  const fit = useCallback(() => {
    const s = svgRef.current
    if (!s || s.clientWidth === 0) return
    const outline = resolveCustomShapeRaw(shapeRef.current)
    setView(fitView(outline, s.clientWidth, s.clientHeight))
  }, [])
  useEffect(() => {
    if (ready) fit()
  }, [ready, shape.id, fit])

  const apply = useCallback(
    (next: EditState) => {
      cur.current = next
      const { details, ...rest } = next
      onChange({ ...shapeRef.current, ...rest, details: details.length > 0 ? details : undefined })
    },
    [onChange],
  )
  const change = useCallback(
    (next: EditState, record: boolean) => {
      if (record) {
        const before = cur.current // capture now: the updater runs later, after apply() changed cur
        setHistory((h) => pushHistory(h, before))
      }
      setMessage(null)
      apply(next)
    },
    [apply],
  )

  const undo = useCallback(() => {
    const r = undoHistory(history, cur.current)
    if (!r) return
    setHistory(r.history)
    setSelected(null)
    setSelLine(null)
    apply(r.state)
  }, [history, apply])
  const redo = useCallback(() => {
    const r = redoHistory(history, cur.current)
    if (!r) return
    setHistory(r.history)
    setSelected(null)
    setSelLine(null)
    apply(r.state)
  }, [history, apply])

  const removeAt = useCallback(
    (index: number) => {
      const { points, mirror } = cur.current
      const next = removePoint(points, index, mirror)
      if (!next) {
        setMessage(t('editor.minPoints', { min: minPoints(mirror) }))
        return
      }
      change({ ...cur.current, points: next }, true)
      setSelected(null)
    },
    [change, t],
  )

  const toggleMirror = () => {
    const { points, mirror } = cur.current
    change({ ...cur.current, ...(mirror ? { mirror: false, points: halfToFull(points) } : { mirror: true, points: fullToHalf(points) }) }, true)
    setSelected(null)
  }

  // Detail lines.
  const finishLine = useCallback(() => {
    const d = draftRef.current
    setDraft(null)
    setCursor(null)
    if (!d) return
    // A double-click adds the same point twice: drop consecutive duplicates.
    const pts = d.filter((p, i) => i === 0 || Math.hypot(p[0] - d[i - 1]![0], p[1] - d[i - 1]![1]) > 1e-6)
    if (pts.length < 2) return
    const details = [...cur.current.details, pts]
    change({ ...cur.current, details }, true)
    setSelLine(details.length - 1)
  }, [change])
  const deleteLine = useCallback(
    (index: number) => {
      const details = cur.current.details.filter((_, i) => i !== index)
      change({ ...cur.current, details }, true)
      setSelLine(null)
    },
    [change],
  )
  const addDraftPoint = (world: Vec2) => {
    const d = draftRef.current
    if (!d && cur.current.details.length >= MAX_DETAIL_LINES) {
      setMessage(t('editor.tooManyLines', { max: MAX_DETAIL_LINES }))
      return
    }
    if (d && d.length >= MAX_DETAIL_POINTS) {
      setMessage(t('editor.tooManyPoints', { max: MAX_DETAIL_POINTS }))
      return
    }
    setMessage(null)
    setSelLine(null)
    setDraft([...(d ?? []), snapRef.current ? snapPoint(world) : world])
  }
  const switchTool = (next: Tool) => {
    if (next === tool) return
    finishLine()
    setSelected(null)
    setSelLine(null)
    setTool(next)
  }

  // Keyboard: undo/redo anywhere, delete on the selected point. Ignored while typing in a field.
  const actions = useRef({ undo, redo, removeAt, selected, tool, selLine, finishLine, deleteLine })
  actions.current = { undo, redo, removeAt, selected, tool, selLine, finishLine, deleteLine }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      const a = actions.current
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        if (e.shiftKey) a.redo()
        else a.undo()
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        a.redo()
      } else if (a.tool === 'details' && draftRef.current && e.key === 'Enter' && el?.tagName !== 'BUTTON') {
        e.preventDefault()
        a.finishLine()
      } else if (a.tool === 'details' && draftRef.current && e.key === 'Escape') {
        e.preventDefault()
        setDraft(null)
        setCursor(null)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && a.tool === 'details' && !draftRef.current && a.selLine !== null) {
        e.preventDefault()
        a.deleteLine(a.selLine)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && a.tool === 'outline' && a.selected !== null) {
        e.preventDefault()
        a.removeAt(a.selected)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Wheel zoom needs a non-passive listener.
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const at = toWorld(e)
      if (!at) return
      // Trackpad pinch arrives as a wheel event with ctrlKey and small deltas.
      const factor = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))
      setView((v) => clampZoom(zoomAt(v, at, factor)))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  function toWorld(e: { clientX: number; clientY: number }): Vec2 | null {
    const svg = svgRef.current
    const ctm = svg?.getScreenCTM()
    if (!svg || !ctm) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
    return [p.x, -p.y]
  }

  const mmPerPx = size.w > 0 ? view.w / size.w : 0.1
  const viewH = size.w > 0 ? (view.w * size.h) / size.w : view.w

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.current.size >= 2) {
      // A second finger: stop any point drag (keeping its edits as one undo step) and start a pinch.
      if (drag.current) {
        drag.current = null
        for (const id of pointers.current.keys()) {
          if (svgRef.current?.hasPointerCapture(id)) svgRef.current.releasePointerCapture(id)
        }
      }
      if (!pinch.current && pointers.current.size === 2) {
        const rect = svgRef.current?.getBoundingClientRect()
        const [a, b] = [...pointers.current.values()] as [Pt, Pt]
        if (rect) {
          pinch.current = {
            view: viewRef.current,
            m0: [(a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top],
            d0: Math.hypot(a.x - b.x, a.y - b.y),
          }
        }
      }
      return
    }
    const target = e.target as Element
    const pointEl = target.closest('[data-point]')
    const edgeEl = target.closest('[data-edge]')
    const world = toWorld(e)
    if (!world) return
    svgRef.current?.focus({ preventScroll: true })
    const { points, mirror } = cur.current
    if (tool === 'details') {
      const dp = target.closest('[data-dpoint]')
      const dl = target.closest('[data-dline]')
      if (!draftRef.current && dp) {
        const [li, pi] = dp.getAttribute('data-dpoint')!.split(':').map(Number) as [number, number]
        const p = cur.current.details[li]![pi]!
        setSelLine(li)
        drag.current = { kind: 'dpoint', line: li, index: pi, offset: [p[0] - world[0], p[1] - world[1]], pushed: false }
      } else if (!draftRef.current && dl) {
        setSelLine(Number(dl.getAttribute('data-dline')))
        return
      } else {
        drag.current = { kind: 'bg', startX: e.clientX, startY: e.clientY, view: viewRef.current, world, moved: false }
      }
      svgRef.current?.setPointerCapture(e.pointerId)
      return
    }
    if (pointEl) {
      const index = Number(pointEl.getAttribute('data-point'))
      if (e.altKey) {
        removeAt(index)
        return
      }
      const p = points[index]!
      setSelected(index)
      drag.current = { kind: 'point', index, offset: [p[0] - world[0], p[1] - world[1]], pushed: false }
    } else if (edgeEl) {
      const at = snap ? snapPoint(world) : world
      const r = insertPointOnNearestEdge(points, at, mirror)
      change({ ...cur.current, points: r.points }, true)
      setSelected(r.index)
      drag.current = { kind: 'point', index: r.index, offset: [0, 0], pushed: true }
    } else {
      setSelected(null)
      drag.current = { kind: 'pan', startX: e.clientX, startY: e.clientY, view: viewRef.current }
    }
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pinch.current) {
      const rect = svgRef.current?.getBoundingClientRect()
      const [a, b] = [...pointers.current.values()]
      if (rect && a && b) {
        const m1: Vec2 = [(a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top]
        setView(pinchView(pinch.current.view, rect.width, rect.height, pinch.current.m0, m1, pinch.current.d0, Math.hypot(a.x - b.x, a.y - b.y)))
      }
      return
    }
    const d = drag.current
    if (!d) {
      if (tool === 'details' && draftRef.current) {
        const w = toWorld(e)
        setCursor(w ? (snapRef.current ? snapPoint(w) : w) : null)
      }
      return
    }
    if (d.kind === 'bg') {
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) < 4) return
      d.moved = true
    }
    if (d.kind === 'dpoint') {
      const w = toWorld(e)
      if (!w) return
      let to: Vec2 = [w[0] + d.offset[0], w[1] + d.offset[1]]
      if (snap) to = snapPoint(to)
      const cs = cur.current
      const old = cs.details[d.line]?.[d.index]
      if (!old || (old[0] === to[0] && old[1] === to[1])) return
      if (!d.pushed) {
        d.pushed = true
        const before = cs
        setHistory((h) => pushHistory(h, before))
        setMessage(null)
      }
      apply({ ...cs, details: cs.details.map((l, i) => (i === d.line ? l.map((p, j) => (j === d.index ? to : p)) : l)) })
      return
    }
    if (d.kind === 'pan' || d.kind === 'bg') {
      const k = d.view.w / (svgRef.current?.clientWidth || 1)
      setView({ ...d.view, cx: d.view.cx - (e.clientX - d.startX) * k, cy: d.view.cy + (e.clientY - d.startY) * k })
      return
    }
    const world = toWorld(e)
    if (!world) return
    let to: Vec2 = [world[0] + d.offset[0], world[1] + d.offset[1]]
    if (snap) to = snapPoint(to)
    const { points, mirror } = cur.current
    if (d.kind !== 'point') return
    const next = movePoint(points, d.index, to, mirror)
    const old = points[d.index]!
    const now = next[d.index]!
    if (old[0] === now[0] && old[1] === now[1]) return
    if (!d.pushed) {
      d.pushed = true
      const before = cur.current
      setHistory((h) => pushHistory(h, before))
      setMessage(null)
    }
    apply({ ...cur.current, points: next })
  }

  const endDrag = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    if (pinch.current) {
      if (pointers.current.size < 2) pinch.current = null
      if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId)
      return
    }
    const d = drag.current
    drag.current = null
    if (d?.kind === 'bg' && !d.moved && e.type === 'pointerup') addDraftPoint(d.world)
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId)
  }

  const onContextMenu = (e: React.MouseEvent<SVGSVGElement>) => {
    e.preventDefault()
    const pointEl = (e.target as Element).closest('[data-point]')
    if (pointEl) removeAt(Number(pointEl.getAttribute('data-point')))
  }

  const zoomBy = (factor: number) => setView((v) => clampZoom(zoomAt(v, [v.cx, v.cy], factor)))

  // Drawing data
  const simple = useMemo(() => isCustomShapeSimple(shape), [shape])
  const outline = useMemo(() => resolveCustomShapeRaw(shape), [shape])
  const sel = selected !== null && selected < shape.points.length ? selected : null
  const bbox = useMemo(() => {
    const xs = outline.map((p) => p[0])
    const ys = outline.map((p) => p[1])
    return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
  }, [outline])

  const step = gridStep(mmPerPx)
  const major = step * 5
  const x0 = view.cx - view.w / 2
  const x1 = view.cx + view.w / 2
  const y0 = view.cy - viewH / 2
  const y1 = view.cy + viewH / 2
  const grid = useMemo(() => {
    const minor: string[] = []
    const maj: string[] = []
    const labelsX: number[] = []
    const labelsY: number[] = []
    const add = (v: number, vertical: boolean) => {
      const isMajor = Math.abs(v / major - Math.round(v / major)) < 1e-6
      const d = vertical ? `M${v} ${y0}V${y1}` : `M${x0} ${v}H${x1}`
      ;(isMajor ? maj : minor).push(d)
      if (isMajor) (vertical ? labelsX : labelsY).push(v)
    }
    for (let v = Math.ceil(x0 / step) * step; v <= x1; v += step) add(Math.round(v / step) * step, true)
    for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) add(Math.round(v / step) * step, false)
    return { minor: minor.join(''), major: maj.join(''), labelsX, labelsY }
  }, [x0, x1, y0, y1, step, major])

  const editPath = pathOf(shape.points, !shape.mirror)
  const pr = 6.5 * mmPerPx
  const label = 10.5 * mmPerPx
  const selPoint = sel !== null ? shape.points[sel] : null
  const details = shape.details ?? []
  const detailsTool = tool === 'details'
  const selD = selLine !== null && selLine < details.length ? selLine : null
  const selLabel = detailsTool
    ? draft
      ? t('editor.drawing', { points: draft.length })
      : selD !== null
        ? t('editor.lineSelected', { n: selD + 1, points: details[selD]!.length })
        : t('editor.noLine')
    : selPoint
      ? t('editor.selected', { n: (sel ?? 0) + 1, x: fmt(selPoint[0], 2), y: fmt(selPoint[1], 2) })
      : t('editor.none')

  return (
    <div className="editor">
      <div className="editor-toolbar">
        <div className="segmented" role="radiogroup" aria-label={t('editor.modeOutline')}>
          {(['outline', 'details'] as Tool[]).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={tool === m} className={tool === m ? 'active' : ''} onClick={() => switchTool(m)}>
              {t(m === 'outline' ? 'editor.modeOutline' : 'editor.modeDetails')}
            </button>
          ))}
        </div>
        <button type="button" onClick={undo} disabled={history.past.length === 0}>
          {t('editor.undo')}
        </button>
        <button type="button" onClick={redo} disabled={history.future.length === 0}>
          {t('editor.redo')}
        </button>
        {!detailsTool && (
          <>
            <button type="button" onClick={() => sel !== null && removeAt(sel)} disabled={sel === null}>
              {t('editor.remove')}
            </button>
            <label className="check" title={t('editor.mirrorTitle')}>
              <input type="checkbox" checked={shape.mirror} onChange={toggleMirror} />
              {t('editor.mirror')}
            </label>
          </>
        )}
        {detailsTool && (
          <>
            {draft ? (
              <>
                <button type="button" onClick={finishLine} disabled={draft.length < 2}>
                  {t('editor.finishLine')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraft(null)
                    setCursor(null)
                  }}
                >
                  {t('editor.cancelLine')}
                </button>
              </>
            ) : (
              <button type="button" onClick={() => selD !== null && deleteLine(selD)} disabled={selD === null}>
                {t('editor.deleteLine')}
              </button>
            )}
          </>
        )}
        <label className="check">
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
          {t('editor.snap')}
        </label>
        <span className="spacer" />
        <button type="button" aria-label={t('editor.zoomOut')} onClick={() => zoomBy(1.25)}>
          -
        </button>
        <button type="button" aria-label={t('editor.zoomIn')} onClick={() => zoomBy(0.8)}>
          +
        </button>
        <button type="button" onClick={fit}>
          {t('editor.fit')}
        </button>
      </div>

      <div className="editor-canvas">
        <svg
          ref={svgRef}
          className={`editor-svg${detailsTool ? ' tool-details' : ''}`}
          tabIndex={0}
          onDoubleClick={() => detailsTool && finishLine()}
          viewBox={`${x0} ${-y1} ${view.w} ${viewH}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onContextMenu={onContextMenu}
        >
          <g transform="scale(1,-1)">
            <path d={grid.minor} className="ed-grid" />
            <path d={grid.major} className="ed-grid ed-grid-major" />
            <path d={`M0 ${y0}V${y1}`} className="ed-axis" />
            <path d={pathOf(outline, true)} className={`ed-fill${simple ? '' : ' ed-bad'}`} />
            {shape.mirror && <path d={pathOf(outline, true)} className="ed-ghost" />}
            <path d={editPath} className={`ed-line${simple ? '' : ' ed-bad'}`} />
            <path d={editPath} className="ed-hit" data-edge="" />
            {details.map((l, i) => (
              <path key={`dl${i}`} d={pathOf(l, false)} className={`ed-detail${i === selD ? ' ed-detail-sel' : ''}`} />
            ))}
            {detailsTool &&
              details.map((l, i) => (
                <path key={`dh${i}`} d={pathOf(l, false)} className="ed-hit ed-hit-detail" data-dline={i} />
              ))}
            {detailsTool &&
              details.map((l, i) =>
                l.map((p, j) => (
                  <circle key={`dp${i}-${j}`} data-dpoint={`${i}:${j}`} cx={p[0]} cy={p[1]} r={(i === selD ? 1 : 0.8) * pr} className={`ed-point ed-dpoint${i === selD ? ' ed-point-sel' : ''}`} />
                )),
              )}
            {draft && (
              <>
                <path d={pathOf(cursor ? [...draft, cursor] : draft, false)} className="ed-detail ed-detail-draft" />
                {draft.map((p, j) => (
                  <circle key={`dd${j}`} cx={p[0]} cy={p[1]} r={pr * 0.8} className="ed-point ed-dpoint ed-point-sel" pointerEvents="none" />
                ))}
              </>
            )}
            {!detailsTool && shape.points.map((p, i) => (
              <circle
                key={i}
                data-point={i}
                cx={p[0]}
                cy={p[1]}
                r={i === sel ? pr * 1.25 : pr}
                className={`ed-point${i === sel ? ' ed-point-sel' : ''}`}
              />
            ))}
          </g>
          <g className="ed-labels" fontSize={label}>
            {grid.labelsX.map((v) => (
              <text key={`x${v}`} x={v + 3 * mmPerPx} y={-y0 - 4 * mmPerPx}>
                {fmt(v, 1)}
              </text>
            ))}
            {grid.labelsY.map((v) => (
              <text key={`y${v}`} x={x0 + 4 * mmPerPx} y={-v - 3 * mmPerPx}>
                {fmt(v, 1)}
              </text>
            ))}
          </g>
        </svg>
        {!simple && <p className="callout callout-error editor-warning">{t('editor.selfIntersect')}</p>}
        {message && <p className="callout callout-warning editor-message">{message}</p>}
      </div>

      <div className="editor-status">
        <span>{selLabel}</span>
        <span className="muted">{t(detailsTool ? 'editor.hintDetails' : 'editor.hint')}</span>
        <span className="muted">
          {detailsTool
            ? t('editor.statusDetails', { lines: details.length })
            : t('editor.status', { points: shape.points.length, w: fmt(bbox.w, 1), h: fmt(bbox.h, 1) })}
        </span>
      </div>
    </div>
  )
}

const clampZoom = clampViewWidth
