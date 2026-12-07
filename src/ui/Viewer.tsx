import { useEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, Line, OrbitControls } from '@react-three/drei'
import { Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Mesh } from '../geometry/types'
import { useI18n } from '../i18n/I18nContext'
import { layoutParts } from './layout'
import { meshBounds, type MeshBounds } from './meshGeometry'
import { meshToGeometry } from './meshToGeometry'

export interface ViewerPart {
  id: string
  mesh: Mesh
  color: string
}

interface Props {
  parts: ViewerPart[]
  /** Short print notes, one line each (the height is appended by the viewer per part). */
  notes: string[]
  bedX: number
  bedY: number
  /** Camera elevation: higher looks more from above (flat parts such as the stamp read better from above). */
  tilt?: number
  /** Changing this re-frames the camera. */
  frameKey: string
  error: string | null
  /** Overrides the default error text. */
  errorText?: string
}

const darkQuery = '(prefers-color-scheme: dark)'
function useDarkMode(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(darkQuery)
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => window.matchMedia(darkQuery).matches,
  )
}

/** Moves the camera to look at the model whenever frameKey changes. */
function CameraFramer({ bounds, frameKey, tilt }: { bounds: MeshBounds | null; frameKey: string; tilt: number }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const hasModel = bounds !== null

  useEffect(() => {
    const b = boundsRef.current
    if (!b || !controls) return
    const center = new Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, b.maxZ / 2)
    const w = b.maxX - b.minX
    const d = b.maxY - b.minY
    const size = Math.max(w, d, b.maxZ)
    // Wide footprints (parts side by side) are framed on their width, which is closer than the diagonal-based default.
    const wide = w / Math.max(d, 1) > 1.5 ? 0.75 : 1
    const dir = new Vector3(0.45, -1, tilt).normalize()
    camera.position.copy(center).addScaledVector(dir, size * 2.9 * wide)
    controls.target.copy(center)
    controls.update()
  }, [frameKey, controls, camera, hasModel, tilt])
  return null
}

function PartModel({ mesh, color, offset }: { mesh: Mesh; color: string; offset: [number, number] }) {
  const geometry = useMemo(() => meshToGeometry(mesh), [mesh])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry} position={[offset[0], offset[1], 0]} name="part" castShadow receiveShadow>
      <meshStandardMaterial color={color} roughness={0.55} metalness={0.05} flatShading />
    </mesh>
  )
}

/** Positions DOM labels over the canvas by projecting 3D points (drei Html breaks under StrictMode). */
function LabelProjector({ targets }: { targets: { ref: RefObject<HTMLDivElement | null>; point: Vector3 }[] }) {
  const v = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size }) => {
    for (const { ref, point } of targets) {
      const el = ref.current
      if (!el) continue
      v.copy(point).project(camera)
      el.style.transform = `translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px) translate(-50%, -50%)`
    }
  })
  return null
}

const DIM_GAP = 5
const DIM_TICK = 1.5

function DimensionLines({ b, dark }: { b: MeshBounds; dark: boolean }) {
  const color = dark ? '#9ec5ff' : '#1d4ed8'
  const y = b.minY - DIM_GAP
  const x = b.maxX + DIM_GAP
  const t = DIM_TICK
  const line = (points: [number, number, number][]) => <Line points={points} color={color} lineWidth={1.5} />
  return (
    <group>
      {line([[b.minX, y, 0], [b.maxX, y, 0]])}
      {line([[b.minX, y - t, 0], [b.minX, y + t, 0]])}
      {line([[b.maxX, y - t, 0], [b.maxX, y + t, 0]])}
      {line([[x, b.minY, 0], [x, b.maxY, 0]])}
      {line([[x - t, b.minY, 0], [x + t, b.minY, 0]])}
      {line([[x - t, b.maxY, 0], [x + t, b.maxY, 0]])}
    </group>
  )
}

export function Viewer({ parts, notes, tilt = 0.85, bedX, bedY, frameKey, error, errorText }: Props) {
  const { t, fmt } = useI18n()
  const dark = useDarkMode()
  // Parts sit side by side, the whole footprint centered on the bed. Dimension lines follow the footprint.
  const layout = useMemo(() => (parts.length > 0 ? layoutParts(parts.map((p) => meshBounds(p.mesh))) : null), [parts])
  const bounds = layout?.total ?? null
  const fade = Math.max(bedX, bedY) * 1.2
  const widthLabel = useRef<HTMLDivElement>(null)
  const depthLabel = useRef<HTMLDivElement>(null)
  const targets = useMemo(
    () =>
      bounds
        ? [
            { ref: widthLabel, point: new Vector3((bounds.minX + bounds.maxX) / 2, bounds.minY - DIM_GAP - 3, 0) },
            { ref: depthLabel, point: new Vector3(bounds.maxX + DIM_GAP + 3, (bounds.minY + bounds.maxY) / 2, 0) },
          ]
        : [],
    [bounds],
  )

  return (
    <div className="viewer">
      <Canvas shadows="percentage" camera={{ up: [0, 0, 1], position: [60, -90, 80], fov: 35, near: 1, far: 3000 }} dpr={[1, 2]}>
        <hemisphereLight args={[dark ? '#8aa0c8' : '#ffffff', dark ? '#202028' : '#a8a098', 0.8]} />
        <directionalLight
          position={[70, -50, 55]}
          intensity={2.4}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-90}
          shadow-camera-right={90}
          shadow-camera-top={90}
          shadow-camera-bottom={-90}
          shadow-camera-near={10}
          shadow-camera-far={400}
          shadow-bias={-0.0004}
          shadow-normalBias={0.05}
        />
        <directionalLight position={[-80, 60, 40]} intensity={0.6} />

        <Grid
          args={[bedX, bedY]}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0, -0.05]}
          cellSize={10}
          sectionSize={50}
          cellThickness={0.6}
          sectionThickness={1.2}
          cellColor={dark ? '#3a4150' : '#c9ced8'}
          sectionColor={dark ? '#5a6478' : '#9aa3b5'}
          fadeDistance={fade}
          fadeStrength={1.5}
          side={2}
        />
        <Line
          points={[
            [-bedX / 2, -bedY / 2, 0],
            [bedX / 2, -bedY / 2, 0],
            [bedX / 2, bedY / 2, 0],
            [-bedX / 2, bedY / 2, 0],
            [-bedX / 2, -bedY / 2, 0],
          ]}
          color={dark ? '#5a6478' : '#8791a5'}
          lineWidth={1}
        />

        {layout && bounds && (
          <>
            {parts.map((p, i) => (
              <PartModel key={p.id} mesh={p.mesh} color={p.color} offset={layout.offsets[i]!} />
            ))}
            <DimensionLines b={bounds} dark={dark} />
            <LabelProjector targets={targets} />
          </>
        )}
        <OrbitControls makeDefault enableDamping dampingFactor={0.1} maxPolarAngle={Math.PI * 0.495} />
        <CameraFramer bounds={bounds} frameKey={frameKey} tilt={tilt} />
      </Canvas>
      {bounds && (
        <>
          <div ref={widthLabel} className="dim-label">
            {t('viewer.width')} {fmt(bounds.maxX - bounds.minX, 1)} mm
          </div>
          <div ref={depthLabel} className="dim-label">
            {t('viewer.depth')} {fmt(bounds.maxY - bounds.minY, 1)} mm
          </div>
        </>
      )}
      <div className="viewer-note">
        {notes.map((n, i) => (
          <div key={i}>{n}</div>
        ))}
        {bounds && <div>{`${t('viewer.height')} ${fmt(bounds.maxZ, 1)} mm.`}</div>}
      </div>
      {error && <div className="viewer-error">{errorText ?? t('viewer.error')}</div>}
    </div>
  )
}
