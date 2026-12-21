import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useLoader, useThree } from '@react-three/fiber'
import {
  AnimationMixer, LoopOnce, LoopRepeat, SkinnedMesh,
  type AnimationAction, type WebGLRenderer,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'

export type RobotAction =
  | 'idle' | 'alert' | 'walk' | 'run'
  | 'swipe' | 'jump' | 'punch' | 'roar' | 'die'

const loaders = new WeakMap<WebGLRenderer, GLTFLoader>()
const assetRoot = '/3d-models/skeleton-robot/'

function getRobotLoader(gl: WebGLRenderer) {
  let loader = loaders.get(gl)
  if (!loader) {
    const textures = new KTX2Loader()
      .setTranscoderPath(assetRoot + 'basis/')
      .setWorkerLimit(2)
      .detectSupport(gl)
    loader = new GLTFLoader().setKTX2Loader(textures).setMeshoptDecoder(MeshoptDecoder)
    loaders.set(gl, loader)
  }
  return loader
}

type Props = {
  lod?: 0 | 1 | 2
  action?: RobotAction
  speed?: number
  height?: number
  onFinished?: (action: RobotAction) => void
}

/** Mount in a group controlled by the game's movement system. */
export function SkeletonRobot({ lod = 1, action = 'idle', height = 1.9, speed = 1, onFinished }: Props) {
  const gl = useThree(state => state.gl)
  const model = useLoader(getRobotLoader(gl), assetRoot + 'Skeleton-Robot-LOD' + lod + '.glb')
  const actor = useMemo(() => {
    const root = clone(model.scene)
    root.traverse(obj => {
      if (obj instanceof SkinnedMesh) obj.frustumCulled = false
    })
    return { root, mixer: new AnimationMixer(root) }
  }, [model])
  const previous = useRef<AnimationAction | null>(null)
  const finished = useRef(onFinished)
  useEffect(() => { finished.current = onFinished }, [onFinished])
  useEffect(() => () => {
    previous.current = null
    actor.mixer.stopAllAction()
    actor.mixer.uncacheRoot(actor.root)
    actor.root.traverse(node => {
      if (node instanceof SkinnedMesh) node.skeleton.dispose()
    })
  }, [actor])

  useEffect(() => {
    const clip = model.animations.find(c => c.name === action)
    if (!clip) return
    const once = ['swipe', 'jump', 'punch', 'roar', 'die'].includes(action)
    const next = actor.mixer.clipAction(clip)
    next.reset().setLoop(once ? LoopOnce : LoopRepeat, once ? 1 : Infinity)
    next.clampWhenFinished = once
    next.play()
    if (previous.current && previous.current !== next) {
      next.crossFadeFrom(previous.current, 0.14, false)
    }
    previous.current = next
    const done = (event: { action: AnimationAction }) => {
      if (event.action === next) finished.current?.(action)
    }
    actor.mixer.addEventListener('finished', done)
    return () => actor.mixer.removeEventListener('finished', done)
  }, [action, actor, model])
  useFrame((_, dt) => { actor.mixer.update(dt * speed) })
  return <primitive object={actor.root} scale={height / 0.9983} dispose={null} />
}

