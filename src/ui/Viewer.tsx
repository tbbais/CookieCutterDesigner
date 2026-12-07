import { useEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Grid, Line, OrbitControls } from '@react-three/drei'
import { Vector3 } from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import type { Mesh } from '../geometry/types'
import { useI18n } from '../i18n/I18nContext'
import { meshBounds, meshToGeometry, type MeshBounds } from './meshGeometry'

interface Props {
  mesh: Mesh | null
  bedX: number
  bedY: number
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
function CameraFramer({ bounds, frameKey }: { bounds: MeshBounds | null; frameKey: string }) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as OrbitControlsImpl | null
  const boundsRef = useRef(bounds)
  boundsRef.current = bounds
  const hasModel = bounds !== null

  useEffect(() => {
    const b = boundsRef.current
    if (!b || !controls) return
    const center = new Vector3((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, b.maxZ / 2)
    const size = Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ)
    const dir = new Vector3(0.45, -1, 0.85).normalize()
    camera.position.copy(center).addScaledVector(dir, size * 2.9)
    controls.target.copy(center)
    controls.update()
  }, [frameKey, controls, camera, hasModel])
  return null
}

function CutterModel({ mesh }: { mesh: Mesh }) {
  const geometry = useMemo(() => meshToGeometry(mesh), [mesh])
  useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial color="#e9a46a" roughness={0.55} metalness={0.05} flatShading />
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

export function Viewer({ mesh, bedX, bedY, frameKey, error, errorText }: Props) {
  const { t, fmt } = useI18n()
  const dark = useDarkMode()
  const bounds = useMemo(() => (mesh ? meshBounds(mesh) : null), [mesh])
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
      <Canvas camera={{ up: [0, 0, 1], position: [60, -90, 80], fov: 35, near: 1, far: 3000 }} dpr={[1, 2]}>
        <hemisphereLight args={[dark ? '#8aa0c8' : '#ffffff', dark ? '#202028' : '#b8b0a8', 1.1]} />
        <directionalLight position={[60, -80, 120]} intensity={2.2} />
        <directionalLight position={[-80, 60, 40]} intensity={0.8} />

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

        {mesh && bounds && (
          <>
            <CutterModel mesh={mesh} />
            <DimensionLines b={bounds} dark={dark} />
            <LabelProjector targets={targets} />
          </>
        )}
        <OrbitControls makeDefault enableDamping dampingFactor={0.1} maxPolarAngle={Math.PI * 0.495} />
        <CameraFramer bounds={bounds} frameKey={frameKey} />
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
        {t('viewer.printNote')}
        {bounds && ` ${t('viewer.height')} ${fmt(bounds.maxZ, 1)} mm.`}
      </div>
      {error && <div className="viewer-error">{errorText ?? t('viewer.error')}</div>}
    </div>
  )
}
