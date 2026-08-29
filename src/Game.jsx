import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Sky, Line } from '@react-three/drei'
import { EffectComposer, Bloom, Vignette, SMAA } from '@react-three/postprocessing'
import * as THREE from 'three'
import { initAudio, startWind, stopWind, sShoot, sEmpty, sReload, sKill, sHurt } from './audio.js'

const SAND = '#d9b878'
const STONE = '#c69a5a'

const WEAPONS = {
  pistol:  { name: 'مسدس',  mag: 12, fireRate: 220, auto: false, pellets: 1, spread: 0.004, recoil: 0.03,  reload: 1000 },
  rifle:   { name: 'رشاش',  mag: 30, fireRate: 95,  auto: true,  pellets: 1, spread: 0.02,  recoil: 0.016, reload: 1400 },
  shotgun: { name: 'شوزن',  mag: 6,  fireRate: 650, auto: false, pellets: 8, spread: 0.055, recoil: 0.09,  reload: 1600 },
  sniper:  { name: 'قنّاص', mag: 5,  fireRate: 850, auto: false, pellets: 1, spread: 0.0,   recoil: 0.06,  reload: 1700 },
}
const PK_COLOR = { pistol: '#cfd2d6', rifle: '#e08a2a', shotgun: '#c0563a', sniper: '#6a8cff' }
const newPickups = () => [
  { id: 1, kind: 'rifle', pos: [6, 0, 2] },
  { id: 2, kind: 'shotgun', pos: [-6, 0, 1] },
  { id: 3, kind: 'sniper', pos: [1, 0, -5] },
  { id: 4, kind: 'health', pos: [5, 0, -4] },
  { id: 5, kind: 'health', pos: [-8, 0, 6] },
  { id: 6, kind: 'rifle', pos: [18, 0, -12] },
  { id: 7, kind: 'shotgun', pos: [-16, 0, -10] },
  { id: 8, kind: 'sniper', pos: [12, 0, 14] },
  { id: 9, kind: 'health', pos: [-14, 0, 16] },
  { id: 10, kind: 'pistol', pos: [-2, 0, 13] },
  { id: 11, kind: 'health', pos: [22, 0, 4] },
  { id: 12, kind: 'rifle', pos: [-22, 0, -2] },
]

// building footprints the player can't walk into (world XZ axis-aligned boxes)
const PLAYER_R = 0.6
const COLLIDERS = [
  { minX: -9, maxX: 9, minZ: -44, maxZ: -36 },    // Sahwa tower
  { minX: -32, maxX: -4, minZ: -31, maxZ: -18 },  // Gulf College (left)
  { minX: 6, maxX: 18, minZ: -32, maxZ: -19 },    // Rihal (right)
  { minX: 8, maxX: 20, minZ: -66, maxZ: -54 },    // Mosque
  { minX: 21, maxX: 86, minZ: -61, maxZ: -49 },   // Corniche row
  { minX: -74, maxX: -54, minZ: -70, maxZ: -50 }, // Riyam hill
]
function blocked(x, z) {
  for (const b of COLLIDERS) {
    if (x > b.minX - PLAYER_R && x < b.maxX + PLAYER_R && z > b.minZ - PLAYER_R && z < b.maxZ + PLAYER_R) return true
  }
  return false
}

function useGameRefs() {
  return useMemo(() => ({
    keys: {},
    yaw: { v: Math.PI }, pitch: { v: 0 }, // start facing the tower/buildings (-Z)
    playerPos: new THREE.Vector3(0, 0, 8),
    enemies: new Map(),
    locked: { v: false },
    over: { v: false },
    recoil: { v: 0, kick: 0 },
    muzzleT: 0,
    ammo: { v: WEAPONS.pistol.mag, reloading: false },
    firing: { v: false, consumed: false },
    weaponId: 'pistol', weapon: WEAPONS.pistol, nearest: null,
    moveAxis: { x: 0, y: 0 }, mobile: false,
  }), [])
}

let FX_ID = 1
let ENEMY_ID = 1

// held weapon geometry, swapped by kind (reused for ground pickups too)
function HeldWeapon({ kind }) {
  const M = (c) => <meshStandardMaterial color={c} metalness={0.6} roughness={0.4} />
  if (kind === 'rifle') return (
    <group>
      <mesh>{M('#20242a')}<boxGeometry args={[0.08, 0.14, 0.5]} /></mesh>
      <mesh position={[0, 0.05, 0.5]}>{M('#15181c')}<boxGeometry args={[0.05, 0.05, 0.6]} /></mesh>
      <mesh position={[0, -0.13, 0.02]} rotation={[0.2, 0, 0]}>{M('#2a2f36')}<boxGeometry args={[0.06, 0.22, 0.12]} /></mesh>
      <mesh position={[0, 0.12, 0.02]}>{M('#15181c')}<boxGeometry args={[0.03, 0.05, 0.22]} /></mesh>
      <mesh position={[0, -0.02, -0.22]}>{M('#20242a')}<boxGeometry args={[0.06, 0.1, 0.22]} /></mesh>
    </group>
  )
  if (kind === 'shotgun') return (
    <group>
      <mesh>{M('#4a3420')}<boxGeometry args={[0.1, 0.14, 0.55]} /></mesh>
      <mesh position={[0, 0.04, 0.55]} rotation={[Math.PI / 2, 0, 0]}>{M('#20242a')}<cylinderGeometry args={[0.045, 0.045, 0.55, 10]} /></mesh>
      <mesh position={[0, -0.06, 0.4]}>{M('#2a2f36')}<boxGeometry args={[0.07, 0.06, 0.28]} /></mesh>
      <mesh position={[0, -0.02, -0.2]}>{M('#4a3420')}<boxGeometry args={[0.07, 0.13, 0.2]} /></mesh>
    </group>
  )
  if (kind === 'sniper') return (
    <group>
      <mesh>{M('#1c2a1c')}<boxGeometry args={[0.07, 0.12, 0.7]} /></mesh>
      <mesh position={[0, 0.05, 0.65]}>{M('#12160f')}<boxGeometry args={[0.04, 0.04, 0.75]} /></mesh>
      <mesh position={[0, 0.15, 0.05]} rotation={[Math.PI / 2, 0, 0]}>{M('#0a0a0a')}<cylinderGeometry args={[0.05, 0.05, 0.24, 10]} /></mesh>
      <mesh position={[0, -0.04, -0.28]}>{M('#1c2a1c')}<boxGeometry args={[0.06, 0.14, 0.24]} /></mesh>
    </group>
  )
  return (
    <group>
      <mesh>{M('#1c1c1c')}<boxGeometry args={[0.09, 0.16, 0.16]} /></mesh>
      <mesh position={[0, 0.06, 0.22]}>{M('#2b2b2b')}<boxGeometry args={[0.07, 0.07, 0.34]} /></mesh>
    </group>
  )
}

// ================================ Player (Omani outfit) ============================
function Player({ g, weaponId }) {
  const group = useRef(), body = useRef(), gun = useRef(), muzzle = useRef(), light = useRef()
  const { camera } = useThree()
  const look = useMemo(() => new THREE.Vector3(), [])
  const phase = useRef(0)

  useFrame((_, dt) => {
    dt = Math.min(dt, 0.05)
    const { keys, yaw, pitch, playerPos, recoil } = g
    const speed = (keys['shift'] ? 9 : 5) * dt

    const fx = Math.sin(yaw.v), fz = Math.cos(yaw.v)
    let mx = 0, mz = 0
    if (g.mobile) {
      const a = g.moveAxis
      mx = fx * a.y - fz * a.x
      mz = fz * a.y + fx * a.x
    } else {
      if (keys['w']) { mx += fx; mz += fz }
      if (keys['s']) { mx -= fx; mz -= fz }
      if (keys['d']) { mx -= fz; mz += fx }
      if (keys['a']) { mx += fz; mz -= fx }
    }
    const len = Math.hypot(mx, mz)
    const moving = len > 0.02
    if (moving) {
      const m = Math.min(1, len)
      const dx = (mx / len) * speed * m, dz = (mz / len) * speed * m
      if (!blocked(playerPos.x + dx, playerPos.z)) playerPos.x += dx
      if (!blocked(playerPos.x, playerPos.z + dz)) playerPos.z += dz
    }

    const B = 95
    playerPos.x = THREE.MathUtils.clamp(playerPos.x, -B, B)
    playerPos.z = THREE.MathUtils.clamp(playerPos.z, -B, B)

    if (group.current) { group.current.position.copy(playerPos); group.current.rotation.y = yaw.v }

    // walk bob / idle breathing
    phase.current += dt * (moving ? (keys['shift'] ? 15 : 11) : 3)
    if (body.current) body.current.position.y = moving ? Math.abs(Math.sin(phase.current)) * 0.08 : Math.sin(phase.current) * 0.02

    // recoil decay + gun kick
    recoil.v = THREE.MathUtils.damp(recoil.v, 0, 10, dt)
    recoil.kick = THREE.MathUtils.damp(recoil.kick, 0, 12, dt)
    if (gun.current) { gun.current.position.z = -recoil.kick; gun.current.rotation.x = -recoil.kick * 1.5 }

    // muzzle flash
    const on = g.muzzleT > performance.now()
    if (muzzle.current) muzzle.current.visible = on
    if (light.current) light.current.intensity = on ? 6 : 0

    // third-person over-the-shoulder camera; recoil kicks the view up
    const pE = THREE.MathUtils.clamp(pitch.v + recoil.v, -0.9, 0.95)
    const cp = Math.cos(pE)
    look.set(fx * cp, Math.sin(pE), fz * cp)
    const right = new THREE.Vector3(fz, 0, -fx)
    const anchor = new THREE.Vector3(playerPos.x, playerPos.y + 1.8, playerPos.z).addScaledVector(right, 0.8)
    camera.position.copy(anchor).addScaledVector(look, -5.8).add(new THREE.Vector3(0, 1.0, 0))
    camera.lookAt(anchor.clone().addScaledVector(look, 14))
  })

  return (
    <group ref={group}>
      <group ref={body}>
        {/* ===== dishdasha (Omani robe) ===== */}
        <mesh position={[0, 0.78, 0]} castShadow><cylinderGeometry args={[0.3, 0.44, 1.45, 24]} /><meshStandardMaterial color="#f7f5ef" roughness={0.8} /></mesh>
        <mesh position={[0, 0.12, 0]} castShadow><cylinderGeometry args={[0.44, 0.56, 0.28, 24]} /><meshStandardMaterial color="#efece2" roughness={0.85} /></mesh>
        <mesh position={[0, 1.46, 0]} castShadow><sphereGeometry args={[0.3, 20, 16, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#f7f5ef" roughness={0.8} /></mesh>
        {/* gold collar (furakha) */}
        <mesh position={[0, 1.55, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.12, 0.03, 10, 20]} /><meshStandardMaterial color="#caa24a" metalness={0.6} roughness={0.35} /></mesh>
        {/* chest embroidery */}
        <mesh position={[0, 1.2, 0.29]}><boxGeometry args={[0.04, 0.5, 0.02]} /><meshStandardMaterial color="#caa24a" metalness={0.5} roughness={0.4} /></mesh>
        {/* feet peeking under the robe */}
        <mesh position={[0.12, 0.03, 0.15]}><boxGeometry args={[0.14, 0.06, 0.26]} /><meshStandardMaterial color="#6b4a2b" /></mesh>
        <mesh position={[-0.12, 0.03, 0.15]}><boxGeometry args={[0.14, 0.06, 0.26]} /><meshStandardMaterial color="#6b4a2b" /></mesh>

        {/* ===== wide khanjar belt with silver studs ===== */}
        <mesh position={[0, 0.98, 0]}><cylinderGeometry args={[0.36, 0.36, 0.2, 24]} /><meshStandardMaterial color="#7a2e2e" roughness={0.6} /></mesh>
        {[-0.5, -0.25, 0, 0.25, 0.5].map((a, i) => (
          <mesh key={i} position={[Math.sin(a) * 0.36, 0.98, Math.cos(a) * 0.36]}><boxGeometry args={[0.05, 0.09, 0.02]} /><meshStandardMaterial color="#dcdce0" metalness={0.9} roughness={0.25} /></mesh>
        ))}

        {/* ===== khanjar (curved silver dagger) ===== */}
        <group position={[0, 0.98, 0.36]} rotation={[0.3, 0, 0]}>
          <mesh position={[0, 0.16, 0]}><boxGeometry args={[0.2, 0.05, 0.06]} /><meshStandardMaterial color="#e6e6ea" metalness={0.9} roughness={0.2} /></mesh>
          <mesh position={[0, 0.06, 0]}><boxGeometry args={[0.07, 0.16, 0.06]} /><meshStandardMaterial color="#dcdce0" metalness={0.9} roughness={0.25} /></mesh>
          <mesh position={[0, -0.08, 0]}><boxGeometry args={[0.11, 0.2, 0.05]} /><meshStandardMaterial color="#c9c9cf" metalness={0.95} roughness={0.2} /></mesh>
          <mesh position={[0.05, -0.22, 0]} rotation={[0, 0, -0.7]}><boxGeometry args={[0.1, 0.16, 0.05]} /><meshStandardMaterial color="#c9c9cf" metalness={0.95} roughness={0.2} /></mesh>
          <mesh position={[0.16, -0.28, 0]} rotation={[0, 0, -1.3]}><boxGeometry args={[0.08, 0.12, 0.05]} /><meshStandardMaterial color="#d6d6da" metalness={0.95} roughness={0.2} /></mesh>
        </group>

        {/* ===== neck + head ===== */}
        <mesh position={[0, 1.6, 0]}><cylinderGeometry args={[0.09, 0.11, 0.14, 12]} /><meshStandardMaterial color="#bd8f62" roughness={0.7} /></mesh>
        <mesh position={[0, 1.82, 0]} castShadow><sphereGeometry args={[0.21, 24, 24]} /><meshStandardMaterial color="#cd9a6b" roughness={0.6} /></mesh>
        <mesh position={[0.2, 1.82, 0]}><sphereGeometry args={[0.05, 8, 8]} /><meshStandardMaterial color="#c2905f" /></mesh>
        <mesh position={[-0.2, 1.82, 0]}><sphereGeometry args={[0.05, 8, 8]} /><meshStandardMaterial color="#c2905f" /></mesh>
        {/* nose */}
        <mesh position={[0, 1.8, 0.2]} rotation={[Math.PI / 2, 0, 0]}><coneGeometry args={[0.045, 0.12, 8]} /><meshStandardMaterial color="#c2905f" /></mesh>
        {/* eyes */}
        <mesh position={[0.08, 1.88, 0.18]}><sphereGeometry args={[0.035, 10, 10]} /><meshStandardMaterial color="#ffffff" /></mesh>
        <mesh position={[-0.08, 1.88, 0.18]}><sphereGeometry args={[0.035, 10, 10]} /><meshStandardMaterial color="#ffffff" /></mesh>
        <mesh position={[0.085, 1.88, 0.205]}><sphereGeometry args={[0.018, 8, 8]} /><meshBasicMaterial color="#2a1a0e" /></mesh>
        <mesh position={[-0.085, 1.88, 0.205]}><sphereGeometry args={[0.018, 8, 8]} /><meshBasicMaterial color="#2a1a0e" /></mesh>
        {/* eyebrows */}
        <mesh position={[0.085, 1.93, 0.19]}><boxGeometry args={[0.07, 0.015, 0.02]} /><meshStandardMaterial color="#241a12" /></mesh>
        <mesh position={[-0.085, 1.93, 0.19]}><boxGeometry args={[0.07, 0.015, 0.02]} /><meshStandardMaterial color="#241a12" /></mesh>
        {/* beard + mustache */}
        <mesh position={[0, 1.7, 0.1]} scale={[1.05, 0.9, 0.85]}><sphereGeometry args={[0.18, 16, 16]} /><meshStandardMaterial color="#2a1f16" roughness={0.9} /></mesh>
        <mesh position={[0, 1.76, 0.2]}><boxGeometry args={[0.13, 0.03, 0.03]} /><meshStandardMaterial color="#2a1f16" /></mesh>

        {/* ===== massar (Omani wrapped turban) ===== */}
        <mesh position={[0, 1.96, 0]}><sphereGeometry args={[0.215, 20, 18, 0, Math.PI * 2, 0, Math.PI / 2]} /><meshStandardMaterial color="#2f4a2e" roughness={0.8} /></mesh>
        <mesh position={[0, 1.9, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.21, 0.06, 14, 30]} /><meshStandardMaterial color="#b8823c" roughness={0.7} /></mesh>
        <mesh position={[0, 1.97, 0]} rotation={[Math.PI / 2, 0.35, 0.15]}><torusGeometry args={[0.195, 0.05, 14, 30]} /><meshStandardMaterial color="#8a3b2e" roughness={0.7} /></mesh>
        <mesh position={[0, 2.03, 0]} rotation={[Math.PI / 2, 0.7, 0]}><torusGeometry args={[0.16, 0.045, 12, 26]} /><meshStandardMaterial color="#caa24a" roughness={0.6} metalness={0.3} /></mesh>
        {/* characteristic upright tail/peak on one side */}
        <mesh position={[0.16, 2.1, 0.05]} rotation={[0.3, 0, -0.6]}><coneGeometry args={[0.07, 0.26, 6]} /><meshStandardMaterial color="#b8823c" roughness={0.7} /></mesh>

        {/* arms + pistol (recoils as one group) */}
        <group ref={gun}>
          {[-0.34, 0.34].map((x, i) => (
            <group key={i} position={[x, 1.25, 0.45]} rotation={[1.35, 0, 0]}>
              <mesh castShadow><cylinderGeometry args={[0.1, 0.08, 0.7, 12]} /><meshStandardMaterial color="#f7f5ef" roughness={0.8} /></mesh>
              <mesh position={[0, -0.34, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[0.08, 0.02, 8, 16]} /><meshStandardMaterial color="#caa24a" metalness={0.5} roughness={0.4} /></mesh>
              <mesh position={[0, -0.4, 0]}><sphereGeometry args={[0.08, 10, 10]} /><meshStandardMaterial color="#c2905f" /></mesh>
            </group>
          ))}
          <group position={[0.1, 1.2, 0.9]}>
            <HeldWeapon kind={weaponId} />
          </group>
          {/* muzzle flash */}
          <group position={[0.1, 1.26, 1.32]}>
            <mesh ref={muzzle} visible={false}>
              <coneGeometry args={[0.14, 0.4, 8]} />
              <meshBasicMaterial color="#ffd24a" transparent opacity={0.95} />
            </mesh>
            <pointLight ref={light} color="#ffcf6a" intensity={0} distance={12} />
          </group>
        </group>
      </group>
    </group>
  )
}

// ================================ Enemies ============================
function Enemy({ g, id, start, speed, tint, scale, onReachPlayer }) {
  const ref = useRef(), lLeg = useRef(), rLeg = useRef()
  const pos = useMemo(() => start.clone(), [start])
  const phase = useRef(Math.random() * 6)

  useEffect(() => {
    g.enemies.set(id, { pos, alive: true, hitR: 0.95 * scale, hitY: 0.4 * scale })
    return () => { g.enemies.delete(id) }
  }, [g, id, pos, scale])

  useFrame((_, dt) => {
    if (g.over.v) return
    dt = Math.min(dt, 0.05)
    const dir = new THREE.Vector3().subVectors(g.playerPos, pos); dir.y = 0
    const dist = dir.length()
    if (dist < 1.3) { onReachPlayer(id, pos.clone()); return }
    dir.normalize()
    pos.addScaledVector(dir, speed * dt)
    phase.current += dt * speed * 2.2
    if (ref.current) {
      ref.current.position.set(pos.x, pos.y + Math.abs(Math.sin(phase.current)) * 0.08, pos.z)
      ref.current.rotation.y = Math.atan2(dir.x, dir.z)
    }
    const sw = Math.sin(phase.current) * 0.6
    if (lLeg.current) lLeg.current.rotation.x = sw
    if (rLeg.current) rLeg.current.rotation.x = -sw
  })

  return (
    <group ref={ref} position={pos.toArray()} scale={scale}>
      <mesh castShadow userData={{ enemyId: id }}><capsuleGeometry args={[0.4, 0.9, 8, 16]} /><meshStandardMaterial color={tint} roughness={0.6} /></mesh>
      <mesh position={[0, 0.95, 0]} castShadow><sphereGeometry args={[0.28, 16, 16]} /><meshStandardMaterial color="#4a1010" roughness={0.6} /></mesh>
      <mesh position={[0.12, 1.0, 0.24]}><sphereGeometry args={[0.055, 8, 8]} /><meshBasicMaterial color="#ffdd00" /></mesh>
      <mesh position={[-0.12, 1.0, 0.24]}><sphereGeometry args={[0.055, 8, 8]} /><meshBasicMaterial color="#ffdd00" /></mesh>
      <mesh ref={lLeg} position={[0.16, -0.5, 0]}><cylinderGeometry args={[0.11, 0.09, 0.7, 8]} /><meshStandardMaterial color={tint} /></mesh>
      <mesh ref={rLeg} position={[-0.16, -0.5, 0]}><cylinderGeometry args={[0.11, 0.09, 0.7, 8]} /><meshStandardMaterial color={tint} /></mesh>
    </group>
  )
}

function EnemyField({ g, onReachPlayer, running }) {
  const [list, setList] = useState([])

  useEffect(() => {
    if (!running) { setList([]); return }
    const spawn = () => setList((cur) => {
      if (cur.length >= 14) return cur
      const a = Math.random() * Math.PI * 2
      const r = 30 + Math.random() * 34
      const start = new THREE.Vector3(g.playerPos.x + Math.cos(a) * r, 1.1, g.playerPos.z + Math.sin(a) * r)
      const tints = ['#8a1f1f', '#6f1f2a', '#7a2a12', '#5f1030']
      return [...cur, {
        id: ENEMY_ID++, start,
        speed: 2.6 + Math.random() * 1.4,
        tint: tints[(Math.random() * tints.length) | 0],
        scale: 0.9 + Math.random() * 0.35,
      }]
    })
    const t = setInterval(spawn, 1000)
    return () => clearInterval(t)
  }, [g, running])

  useEffect(() => { g.removeEnemy = (id) => setList((c) => c.filter((e) => e.id !== id)) }, [g])

  return list.map((e) => (
    <Enemy key={e.id} g={g} id={e.id} start={e.start} speed={e.speed} tint={e.tint} scale={e.scale} onReachPlayer={onReachPlayer} />
  ))
}

// ================================ Effects ============================
function Burst({ pos, color, onDone }) {
  const grp = useRef()
  const parts = useMemo(() => Array.from({ length: 14 }, () => ({
    p: new THREE.Vector3(),
    v: new THREE.Vector3((Math.random() - 0.5) * 7, Math.random() * 6 + 1.5, (Math.random() - 0.5) * 7),
  })), [])
  const life = useRef(0)
  useFrame((_, dt) => {
    dt = Math.min(dt, 0.05); life.current += dt
    if (!grp.current) return
    parts.forEach((pt, i) => {
      pt.v.y -= 12 * dt; pt.p.addScaledVector(pt.v, dt)
      const m = grp.current.children[i]
      m.position.copy(pt.p); m.scale.setScalar(Math.max(0, 1 - life.current / 0.7))
    })
    if (life.current > 0.7) onDone()
  })
  return <group ref={grp} position={pos}>{parts.map((_, i) => (
    <mesh key={i}><sphereGeometry args={[0.13, 6, 6]} /><meshBasicMaterial color={color} /></mesh>
  ))}</group>
}

function Flash({ pos, color, onDone }) {
  const m = useRef(), life = useRef(0)
  useFrame((_, dt) => {
    life.current += dt
    if (m.current) { m.current.scale.setScalar(0.15 + life.current * 3); m.current.material.opacity = Math.max(0, 1 - life.current / 0.18) }
    if (life.current > 0.18) onDone()
  })
  return <mesh ref={m} position={pos}><sphereGeometry args={[1, 10, 10]} /><meshBasicMaterial color={color} transparent opacity={1} /></mesh>
}

// ================================ Shooting ============================
function Shooter({ g, onKill }) {
  const { camera, gl } = useThree()
  const ray = useMemo(() => new THREE.Raycaster(), [])
  const [tracer, setTracer] = useState(null)
  const last = useRef(0)

  const fireOnce = () => {
    const w = g.weapon
    g.ammo.v -= 1; g.syncAmmo(); sShoot()
    g.muzzleT = performance.now() + 55
    g.recoil.v += w.recoil; g.recoil.kick = Math.min(g.recoil.kick + w.recoil * 4, 0.35)

    const origin = new THREE.Vector3(g.playerPos.x + 0.1, g.playerPos.y + 1.3, g.playerPos.z)
    let end = null
    for (let p = 0; p < w.pellets; p++) {
      const jx = (Math.random() - 0.5) * 2 * w.spread
      const jy = (Math.random() - 0.5) * 2 * w.spread
      ray.setFromCamera({ x: jx, y: jy }, camera)
      const o = ray.ray.origin, d = ray.ray.direction
      // pick the nearest alive enemy whose centre is within its hit radius of the aim ray
      let bestT = Infinity, bestId = null
      g.enemies.forEach((rec, id) => {
        if (rec.alive === false) return
        const cx = rec.pos.x, cy = rec.pos.y + rec.hitY, cz = rec.pos.z
        const t = (cx - o.x) * d.x + (cy - o.y) * d.y + (cz - o.z) * d.z
        if (t < 0 || t > 200 || t >= bestT) return
        const ex = o.x + d.x * t - cx, ey = o.y + d.y * t - cy, ez = o.z + d.z * t - cz
        if (ex * ex + ey * ey + ez * ez <= rec.hitR * rec.hitR) { bestT = t; bestId = id }
      })
      if (bestId != null) {
        const rec = g.enemies.get(bestId)
        const pt = origin.clone().addScaledVector(d, bestT)
        rec.alive = false
        g.addFx('flash', pt.toArray(), '#fff2a0')
        g.addFx('burst', rec.pos.toArray(), '#b83227')
        sKill(); onKill(bestId)
        if (!end) end = pt
      } else if (!end) {
        end = origin.clone().addScaledVector(d, 120)
      }
    }
    setTracer([origin.toArray(), (end || origin).toArray()])
    setTimeout(() => setTracer(null), 55)
  }

  useFrame(() => {
    if (!g.locked.v || g.over.v || !g.firing.v || g.ammo.reloading) return
    const w = g.weapon
    if (g.ammo.v <= 0) {
      if (!g.firing.consumed) { sEmpty(); g.reload?.(); g.firing.consumed = true }
      return
    }
    const now = performance.now()
    if (now - last.current < w.fireRate) return
    if (!w.auto && g.firing.consumed) return
    last.current = now; g.firing.consumed = true
    fireOnce()
  })

  useEffect(() => {
    const dn = (e) => { if (g.mobile || e.button !== 0) return; g.firing.v = true; g.firing.consumed = false }
    const up = () => { if (!g.mobile) g.firing.v = false }
    gl.domElement.addEventListener('pointerdown', dn)
    window.addEventListener('pointerup', up)
    return () => { gl.domElement.removeEventListener('pointerdown', dn); window.removeEventListener('pointerup', up) }
  }, [g, gl])

  if (!tracer) return null
  return <Line points={tracer} color="#fff6c0" lineWidth={2.5} transparent opacity={0.9} />
}

// ================================ Pickups (weapons + health on the ground) ============================
function Pickup({ kind, position }) {
  const ref = useRef()
  const color = kind === 'health' ? '#39d353' : PK_COLOR[kind]
  useFrame(() => {
    if (ref.current) {
      ref.current.rotation.y += 0.03
      ref.current.position.y = 0.95 + Math.sin(performance.now() / 400) * 0.12
    }
  })
  return (
    <group position={position}>
      <mesh position={[0, 0.05, 0]} rotation={[-Math.PI / 2, 0, 0]}><torusGeometry args={[0.7, 0.05, 10, 28]} /><meshBasicMaterial color={color} /></mesh>
      <pointLight position={[0, 0.8, 0]} color={color} intensity={5} distance={5} />
      <group ref={ref} position={[0, 0.95, 0]}>
        {kind === 'health' ? (
          <group>
            <mesh><boxGeometry args={[0.42, 0.14, 0.14]} /><meshStandardMaterial color="#39d353" emissive="#1a7a2e" emissiveIntensity={0.5} /></mesh>
            <mesh><boxGeometry args={[0.14, 0.42, 0.14]} /><meshStandardMaterial color="#39d353" emissive="#1a7a2e" emissiveIntensity={0.5} /></mesh>
          </group>
        ) : (
          <group scale={1.5} rotation={[0, 0, -0.25]}><HeldWeapon kind={kind} /></group>
        )}
      </group>
      <TextSign text={kind === 'health' ? 'صحّة' : WEAPONS[kind].name} position={[0, 1.85, 0]} width={1.5} height={0.5} />
    </group>
  )
}

function Pickups({ g, list }) {
  const lastId = useRef(0)
  useFrame(() => {
    let nearest = null, best = 9 // 3m radius squared
    for (const p of list) {
      const dx = g.playerPos.x - p.pos[0], dz = g.playerPos.z - p.pos[2]
      const d2 = dx * dx + dz * dz
      if (d2 < best) { best = d2; nearest = p }
    }
    g.nearest = nearest
    const id = nearest ? nearest.id : 0
    if (id !== lastId.current) {
      lastId.current = id
      g.setPrompt?.(nearest ? (nearest.kind === 'health' ? 'صحّة' : WEAPONS[nearest.kind].name) : null)
    }
  })
  return list.map((p) => <Pickup key={p.id} kind={p.kind} position={p.pos} />)
}

// ================================ World ============================
function palm(key, x, z) {
  return (
    <group key={key} position={[x, 0, z]}>
      <mesh position={[0, 1.6, 0]} castShadow><cylinderGeometry args={[0.15, 0.22, 3.2, 8]} /><meshStandardMaterial color="#6b4a2b" roughness={0.9} /></mesh>
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh key={i} position={[0, 3.2, 0]} rotation={[0.5, (i / 5) * Math.PI * 2, 0]} castShadow>
          <coneGeometry args={[0.25, 1.8, 5]} /><meshStandardMaterial color="#2f6b30" roughness={0.8} />
        </mesh>
      ))}
    </group>
  )
}

// Arabic (or any) text rendered via a 2D canvas texture — browser handles RTL shaping.
function TextSign({ text, position, width = 3.4, height = 0.9, rotation = [0, 0, 0] }) {
  const tex = useMemo(() => {
    const cv = document.createElement('canvas')
    cv.width = 2048; cv.height = 512
    const x = cv.getContext('2d')
    const r = 70, W = cv.width, H = cv.height
    x.fillStyle = 'rgba(24,17,9,0.9)'
    x.beginPath()
    x.moveTo(r, 0)
    x.arcTo(W, 0, W, H, r); x.arcTo(W, H, 0, H, r)
    x.arcTo(0, H, 0, 0, r); x.arcTo(0, 0, W, 0, r)
    x.closePath(); x.fill()
    x.lineWidth = 18; x.strokeStyle = '#d8b24e'; x.stroke()
    x.direction = 'rtl'; x.textAlign = 'center'; x.textBaseline = 'middle'
    x.font = '700 300px "Segoe UI", Tahoma, "Traditional Arabic", sans-serif'
    x.shadowColor = 'rgba(0,0,0,0.9)'; x.shadowBlur = 12
    x.fillStyle = '#ffe9a8'
    x.fillText(text, W / 2, H / 2 + 20)
    const t = new THREE.CanvasTexture(cv)
    t.anisotropy = 8
    return t
  }, [text])
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  )
}

function SahwaTower() {
  const battlements = (w, y, z, n) =>
    Array.from({ length: n }).map((_, i) => (
      <mesh key={i} position={[-w / 2 + (w / (n - 1)) * i, y, z]} castShadow><boxGeometry args={[0.5, 0.5, 0.5]} /><meshStandardMaterial color={STONE} /></mesh>
    ))
  return (
    <group position={[0, 0, -40]}>
      <mesh position={[0, 0.4, 0]} receiveShadow><boxGeometry args={[18, 0.8, 8]} /><meshStandardMaterial color={SAND} /></mesh>
      <mesh position={[0, 5, 0]} castShadow><boxGeometry args={[4, 9, 4]} /><meshStandardMaterial color={STONE} roughness={0.9} /></mesh>
      <mesh position={[0, 3.5, 2.05]}><boxGeometry args={[2, 4, 0.3]} /><meshStandardMaterial color="#3a2a15" /></mesh>
      <mesh position={[0, 8.1, 2.05]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[1.1, 1.1, 0.2, 24]} /><meshStandardMaterial color="#f4e6c0" emissive="#c99a2e" emissiveIntensity={0.4} /></mesh>
      {/* Arabic name plaque on the tower */}
      <TextSign text="برج الصحوة" position={[0, 6.5, 2.12]} width={3.7} height={1.05} />
      {battlements(4, 10, 1.75, 4)}
      {battlements(4, 10, -1.75, 4)}
      <mesh position={[0, 11, 0]} castShadow><boxGeometry args={[3, 1.2, 3]} /><meshStandardMaterial color={STONE} /></mesh>
      <mesh position={[0, 12.2, 0]}><coneGeometry args={[0.3, 1.2, 4]} /><meshStandardMaterial color="#e0b84a" emissive="#a87a1a" emissiveIntensity={0.5} /></mesh>
      {[-6.5, 6.5].map((x, i) => (
        <group key={i} position={[x, 0, 0]}>
          <mesh position={[0, 3, 0]} castShadow><boxGeometry args={[3, 6, 3]} /><meshStandardMaterial color={SAND} roughness={0.9} /></mesh>
          {battlements(3, 6.4, 1.3, 3)}
          {battlements(3, 6.4, -1.3, 3)}
        </group>
      ))}
      {[-3.6, 3.6].map((x, i) => (
        <group key={i} position={[x, 0, 0]}>
          <mesh position={[0, 1.6, 0]} castShadow><boxGeometry args={[2.5, 3, 1.5]} /><meshStandardMaterial color={SAND} /></mesh>
          <mesh position={[0, 1.8, 0.8]}><boxGeometry args={[1.6, 1.8, 0.05]} /><meshStandardMaterial color="#b8823c" emissive="#7a4a12" emissiveIntensity={0.4} /></mesh>
        </group>
      ))}
      <pointLight position={[0, 8, 6]} intensity={60} distance={45} color="#ffd9a0" />
    </group>
  )
}

// Omani corniche building with lit arched windows + parapet
function Building({ position, size = [6, 6, 6], color = '#e6c894', rot = 0 }) {
  const [w, h, d] = size
  const cols = Math.max(2, Math.round(w / 2.4))
  const rows = Math.max(2, Math.round(h / 2.4))
  const win = (k, x, y, z, ry) => (
    <group key={k} position={[x, y, z]} rotation={[0, ry, 0]}>
      <mesh position={[0, 0, 0.03]}><boxGeometry args={[0.42, 0.85, 0.06]} /><meshStandardMaterial color="#2a1f12" emissive="#ffb24a" emissiveIntensity={0.6} /></mesh>
      <mesh position={[0, 0.52, 0.04]}><boxGeometry args={[0.5, 0.16, 0.05]} /><meshStandardMaterial color="#fbf3df" /></mesh>
    </group>
  )
  const wins = []
  let k = 0
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const y = 1.2 + r * ((h - 1.8) / rows)
    const cx = -w / 2 + (w / (cols + 1)) * (c + 1)
    const cz = -d / 2 + (d / (cols + 1)) * (c + 1)
    wins.push(win(k++, cx, y, d / 2, 0))
    wins.push(win(k++, w / 2, y, cz, Math.PI / 2))
    wins.push(win(k++, -w / 2, y, cz, -Math.PI / 2))
  }
  const mc = Math.max(3, Math.round(w / 1))
  const mer = Array.from({ length: mc }).map((_, i) => (
    <mesh key={`m${i}`} position={[-w / 2 + (w / (mc - 1)) * i, h + 0.35, d / 2 - 0.15]}><boxGeometry args={[0.35, 0.4, 0.3]} /><meshStandardMaterial color={color} /></mesh>
  ))
  return (
    <group position={position} rotation={[0, rot, 0]}>
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow><boxGeometry args={[w, h, d]} /><meshStandardMaterial color={color} roughness={0.95} /></mesh>
      <mesh position={[0, h + 0.12, 0]}><boxGeometry args={[w + 0.25, 0.24, d + 0.25]} /><meshStandardMaterial color="#d8bd86" /></mesh>
      {mer}
      {wins}
      <mesh position={[0, 0.9, d / 2 + 0.03]}><boxGeometry args={[0.7, 1.6, 0.1]} /><meshStandardMaterial color="#3a2a15" emissive="#ffb24a" emissiveIntensity={0.3} /></mesh>
    </group>
  )
}

// mosque with turquoise dome + minaret
function Mosque({ position }) {
  return (
    <group position={position}>
      <mesh position={[0, 3, 0]} castShadow receiveShadow><boxGeometry args={[10, 6, 8]} /><meshStandardMaterial color="#efe0bb" roughness={0.9} /></mesh>
      <mesh position={[0, 6, 0]} castShadow><sphereGeometry args={[3, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.6]} /><meshStandardMaterial color="#1f8f9c" emissive="#0f5b66" emissiveIntensity={0.5} metalness={0.3} roughness={0.4} /></mesh>
      <mesh position={[0, 9.1, 0]}><coneGeometry args={[0.25, 0.9, 8]} /><meshStandardMaterial color="#caa24a" emissive="#8a6a1a" emissiveIntensity={0.4} /></mesh>
      {[-3, 0, 3].map((x, i) => (
        <mesh key={i} position={[x, 2.2, 4.05]}><boxGeometry args={[1.6, 3, 0.2]} /><meshStandardMaterial color="#2a1f12" emissive="#ffcf6a" emissiveIntensity={0.55} /></mesh>
      ))}
      <group position={[6.8, 0, 2]}>
        <mesh position={[0, 6, 0]} castShadow><cylinderGeometry args={[0.7, 0.9, 12, 16]} /><meshStandardMaterial color="#efe0bb" roughness={0.9} /></mesh>
        <mesh position={[0, 12.2, 0]}><cylinderGeometry args={[1, 1, 0.6, 16]} /><meshStandardMaterial color="#d8bd86" /></mesh>
        <mesh position={[0, 13.2, 0]} castShadow><cylinderGeometry args={[0.6, 0.7, 2, 16]} /><meshStandardMaterial color="#eadfc0" emissive="#ffcf6a" emissiveIntensity={0.35} /></mesh>
        <mesh position={[0, 14.8, 0]}><sphereGeometry args={[0.7, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6]} /><meshStandardMaterial color="#1f8f9c" emissive="#0f5b66" emissiveIntensity={0.5} /></mesh>
        <mesh position={[0, 15.7, 0]}><coneGeometry args={[0.12, 0.5, 8]} /><meshStandardMaterial color="#caa24a" /></mesh>
      </group>
      <pointLight position={[0, 7, 6]} intensity={30} distance={30} color="#ffe3b0" />
    </group>
  )
}

function CornicheDistrict() {
  const colors = ['#e6c894', '#e9cf9c', '#dcc084', '#efd9a6', '#e3c68e', '#ecd39a']
  const buildings = useMemo(() => Array.from({ length: 7 }, (_, i) => ({
    x: 26 + i * 9, z: -55 - (i % 2) * 3,
    size: [6 + Math.random() * 4, 5 + Math.random() * 5, 6 + Math.random() * 2],
    color: colors[i % colors.length],
  })), [])
  return (
    <group>
      {buildings.map((b, i) => <Building key={i} position={[b.x, 0, b.z]} size={b.size} color={b.color} />)}
      <Mosque position={[14, 0, -60]} />
      {palm('cp1', 22, -48)}
      {palm('cp2', 48, -47)}
      {palm('cp3', 72, -48)}
    </group>
  )
}

// Riyam incense burner monument on a rocky hill
function RiyamBurner({ position }) {
  return (
    <group position={position}>
      <mesh position={[0, 2, 0]} castShadow receiveShadow><cylinderGeometry args={[7, 11, 8, 8]} /><meshStandardMaterial color="#6b5847" roughness={1} flatShading /></mesh>
      <mesh position={[4, 4, 3]}><dodecahedronGeometry args={[3, 0]} /><meshStandardMaterial color="#5f4d3d" roughness={1} flatShading /></mesh>
      <mesh position={[-4, 3.5, -2]}><dodecahedronGeometry args={[2.5, 0]} /><meshStandardMaterial color="#6b5847" roughness={1} flatShading /></mesh>
      <group position={[0, 6, 0]}>
        <mesh position={[0, 0.5, 0]}><cylinderGeometry args={[2.4, 3, 1, 16]} /><meshStandardMaterial color="#efe7d2" roughness={0.85} /></mesh>
        <mesh position={[0, 3, 0]} castShadow><cylinderGeometry args={[2.6, 2.4, 4, 16]} /><meshStandardMaterial color="#f2ecdb" roughness={0.85} /></mesh>
        {Array.from({ length: 8 }).map((_, i) => { const a = (i / 8) * Math.PI * 2; return (
          <mesh key={i} position={[Math.cos(a) * 2.55, 3, Math.sin(a) * 2.55]} rotation={[0, -a, 0]}><boxGeometry args={[0.6, 2, 0.3]} /><meshStandardMaterial color="#2a2015" emissive="#ffcf6a" emissiveIntensity={0.4} /></mesh>
        ) })}
        <mesh position={[0, 5.4, 0]}><cylinderGeometry args={[3.4, 2.6, 1.2, 16]} /><meshStandardMaterial color="#f2ecdb" roughness={0.85} /></mesh>
        <mesh position={[0, 6.1, 0]} rotation={[Math.PI / 2, 0, 0]}><torusGeometry args={[3.3, 0.25, 12, 28]} /><meshStandardMaterial color="#e3d3a6" /></mesh>
        <mesh position={[0, 6.6, 0]} castShadow><sphereGeometry args={[2.6, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5]} /><meshStandardMaterial color="#f2ecdb" roughness={0.8} /></mesh>
        <mesh position={[0, 9, 0]}><coneGeometry args={[0.4, 1.6, 8]} /><meshStandardMaterial color="#e3d3a6" /></mesh>
        <mesh position={[0, 10, 0]}><sphereGeometry args={[0.25, 12, 12]} /><meshStandardMaterial color="#caa24a" emissive="#8a6a1a" emissiveIntensity={0.4} /></mesh>
      </group>
      <pointLight position={[0, 13, 0]} intensity={40} distance={40} color="#ffe3b0" />
    </group>
  )
}

// distant rocky mountain backdrop (Al Hajar style)
function Mountains() {
  const peaks = useMemo(() => Array.from({ length: 64 }, (_, i) => {
    const a = (i / 64) * Math.PI * 2 + Math.random() * 0.08
    const r = 125 + Math.random() * 55
    return {
      x: Math.cos(a) * r, z: Math.sin(a) * r,
      h: 24 + Math.random() * 42, rad: 16 + Math.random() * 22,
      seg: 4 + (i % 3), c: Math.random() > 0.5 ? '#5a4a3c' : '#483d33',
    }
  }), [])
  return peaks.map((p, i) => (
    <mesh key={i} position={[p.x, p.h / 2 - 4, p.z]}>
      <coneGeometry args={[p.rad, p.h, p.seg]} />
      <meshStandardMaterial color={p.c} roughness={1} flatShading />
    </mesh>
  ))
}

// ---- branded buildings (Gulf College + Rihal) drawn via canvas-texture signs ----
function drawGulfLogo(x, cx, cy, s) {
  x.fillStyle = '#7c1e3c'
  x.beginPath()
  x.moveTo(cx - s * 1.0, cy - s * 0.75)
  x.lineTo(cx - s * 0.15, cy - s * 1.05)
  x.lineTo(cx - s * 0.15, cy + s * 1.05)
  x.lineTo(cx - s * 1.0, cy + s * 0.78)
  x.closePath(); x.fill()
  const px = cx - s * 0.1, py = cy + s * 1.0
  const cols = ['#b01a38', '#d23048', '#f2f2f2', '#c02040']
  for (let i = 0; i < 4; i++) {
    const a = -1.2 + i * 0.30
    x.fillStyle = cols[i]
    x.beginPath()
    x.moveTo(px, py)
    x.lineTo(px + Math.cos(a) * s * 1.7, py + Math.sin(a) * s * 1.7)
    x.lineTo(px + Math.cos(a + 0.2) * s * 1.55, py + Math.sin(a + 0.2) * s * 1.55)
    x.closePath(); x.fill()
    x.fillStyle = '#7c1e3c'
    x.beginPath(); x.arc(px + Math.cos(a) * s * 1.7, py + Math.sin(a) * s * 1.7, s * 0.07, 0, Math.PI * 2); x.fill()
  }
}
function drawRihalLogo(x, cx, cy, s) {
  const n = [
    [cx - s * 0.2, cy - s * 0.95, s * 0.15], [cx + s * 0.95, cy - s * 0.55, s * 0.2],
    [cx + s * 0.55, cy + s * 0.8, s * 0.13], [cx - s * 0.9, cy + s * 0.45, s * 0.11],
    [cx + s * 0.05, cy + s * 0.05, s * 0.1], [cx + s * 1.05, cy + s * 0.7, s * 0.08],
  ]
  const e = [[0, 4], [4, 3], [4, 2], [1, 4], [2, 5], [1, 5], [0, 1]]
  x.strokeStyle = '#111'; x.lineWidth = s * 0.05
  e.forEach(([a, b]) => { x.beginPath(); x.moveTo(n[a][0], n[a][1]); x.lineTo(n[b][0], n[b][1]); x.stroke() })
  x.fillStyle = '#111'
  n.forEach((p) => { x.beginPath(); x.arc(p[0], p[1], p[2], 0, Math.PI * 2); x.fill() })
}
function drawGulfSign(x, W, H) {
  drawGulfLogo(x, W * 0.5, H * 0.28, H * 0.17)
  x.textAlign = 'center'; x.fillStyle = '#7c1e3c'; x.direction = 'rtl'
  x.font = `800 ${Math.round(H * 0.17)}px "Segoe UI", Tahoma, sans-serif`
  x.fillText('كلية الخليج', W * 0.5, H * 0.66)
  x.direction = 'ltr'
  x.font = `700 ${Math.round(H * 0.12)}px "Segoe UI", Arial, sans-serif`
  x.fillText('GULF COLLEGE', W * 0.5, H * 0.9)
}
function drawRihalSign(x, W, H) {
  drawRihalLogo(x, W * 0.8, H * 0.5, H * 0.34)
  x.fillStyle = '#111'; x.textAlign = 'right'; x.direction = 'rtl'
  x.font = `800 ${Math.round(H * 0.36)}px "Segoe UI", Tahoma, sans-serif`
  x.fillText('رِحَال', W * 0.58, H * 0.44)
  x.direction = 'ltr'
  x.font = `700 ${Math.round(H * 0.28)}px "Segoe UI", Arial, sans-serif`
  x.fillText('Rihal', W * 0.58, H * 0.82)
}

function Board({ draw, position, rotation = [0, 0, 0], width, height, w = 1024, h = 512 }) {
  const tex = useMemo(() => {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h
    draw(cv.getContext('2d'), w, h)
    const t = new THREE.CanvasTexture(cv); t.anisotropy = 8
    return t
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <mesh position={position} rotation={rotation}>
      <planeGeometry args={[width, height]} />
      <meshBasicMaterial map={tex} transparent toneMapped={false} />
    </mesh>
  )
}

function GulfCollege({ position, rotation }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh position={[0, 4, 0]} castShadow receiveShadow><boxGeometry args={[20, 8, 7]} /><meshStandardMaterial color="#f2f2ee" roughness={0.9} /></mesh>
      <mesh position={[-11, 3, 2]} castShadow><boxGeometry args={[6, 6, 10]} /><meshStandardMaterial color="#ecece6" roughness={0.9} /></mesh>
      <mesh position={[11, 3, 2]} castShadow><boxGeometry args={[6, 6, 10]} /><meshStandardMaterial color="#ecece6" roughness={0.9} /></mesh>
      {/* tan central sign panel */}
      <mesh position={[0, 5.6, 3.55]}><boxGeometry args={[12.5, 5, 0.4]} /><meshStandardMaterial color="#d8c39a" roughness={0.8} /></mesh>
      {[-4.5, -1.5, 1.5, 4.5].map((x, i) => (
        <mesh key={i} position={[x, 1.3, 4]} castShadow><cylinderGeometry args={[0.22, 0.22, 2.6, 12]} /><meshStandardMaterial color="#f2f2ee" /></mesh>
      ))}
      <Board draw={drawGulfSign} position={[0, 5.6, 3.77]} width={11.8} height={4.6} w={1536} h={640} />
    </group>
  )
}

function RihalBuilding({ position, rotation }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh position={[0, 5, 0]} castShadow receiveShadow><boxGeometry args={[12, 10, 9]} /><meshStandardMaterial color="#e9e9ea" roughness={0.6} metalness={0.1} /></mesh>
      {[2.2, 4.2, 6.2, 8.2].map((y, i) => (
        <mesh key={i} position={[0, y, 4.55]}><boxGeometry args={[11, 1.1, 0.1]} /><meshStandardMaterial color="#2a3a4a" emissive="#3a5a7a" emissiveIntensity={0.25} metalness={0.5} roughness={0.3} /></mesh>
      ))}
      <mesh position={[0, 1.6, 4.55]}><boxGeometry args={[3, 3.2, 0.1]} /><meshStandardMaterial color="#2a3a4a" emissive="#3a5a7a" emissiveIntensity={0.3} /></mesh>
      {/* white roof sign with the Rihal logo on top */}
      <mesh position={[0, 11, 2.6]} castShadow><boxGeometry args={[8.4, 2.4, 0.35]} /><meshStandardMaterial color="#ffffff" roughness={0.7} /></mesh>
      <Board draw={drawRihalSign} position={[0, 11, 2.79]} width={7.8} height={2} w={1280} h={340} />
    </group>
  )
}

function World() {
  const trees = useMemo(() => {
    const arr = []
    for (let i = 0; i < 26; i++) {
      const x = (Math.random() - 0.5) * 180, z = (Math.random() - 0.5) * 180
      if (Math.hypot(x, z) < 12 || (Math.abs(x) < 22 && z < -30)) continue
      arr.push({ x, z })
    }
    return arr
  }, [])
  const rocks = useMemo(() => Array.from({ length: 20 }, () => ({
    x: (Math.random() - 0.5) * 180, z: (Math.random() - 0.5) * 180, s: 0.6 + Math.random() * 1.7,
  })), [])
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow><planeGeometry args={[420, 420]} /><meshStandardMaterial color={SAND} roughness={1} /></mesh>
      {trees.map((t, i) => palm(i, t.x, t.z))}
      {rocks.map((r, i) => (
        <mesh key={i} position={[r.x, r.s * 0.3, r.z]} scale={r.s} castShadow receiveShadow>
          <dodecahedronGeometry args={[0.5, 0]} /><meshStandardMaterial color="#9c8560" roughness={1} />
        </mesh>
      ))}
      <Mountains />
      <SahwaTower />
      <GulfCollege position={[-18, 0, -26]} />
      <RihalBuilding position={[12, 0, -26]} />
      <CornicheDistrict />
      <RiyamBurner position={[-64, 0, -60]} />
    </>
  )
}

// ================================ Controls ============================
function Controls({ g }) {
  const { gl } = useThree()
  useEffect(() => {
    const el = gl.domElement
    // key by physical code so it works on any keyboard layout (Arabic, etc.)
    const map = {
      KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd',
      ArrowUp: 'w', ArrowDown: 's', ArrowLeft: 'a', ArrowRight: 'd',
      ShiftLeft: 'shift', ShiftRight: 'shift',
    }
    const down = (e) => {
      const n = map[e.code]
      if (n) g.keys[n] = true
      if (e.code === 'KeyR') g.reload?.()
      if (e.code === 'KeyE') g.pickup?.()
    }
    const up = (e) => { const n = map[e.code]; if (n) g.keys[n] = false }
    const move = (e) => {
      if (!g.locked.v) return
      g.yaw.v -= e.movementX * 0.0022
      g.pitch.v = THREE.MathUtils.clamp(g.pitch.v - e.movementY * 0.0022, -0.9, 0.9)
    }
    const lockChange = () => { if (!g.mobile) g.locked.v = document.pointerLockElement === el }
    const click = () => { if (g.mobile) return; initAudio(); if (!g.locked.v && !g.over.v) el.requestPointerLock() }

    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    document.addEventListener('mousemove', move)
    document.addEventListener('pointerlockchange', lockChange)
    el.addEventListener('click', click)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      document.removeEventListener('mousemove', move)
      document.removeEventListener('pointerlockchange', lockChange)
      el.removeEventListener('click', click)
    }
  }, [g, gl])
  return null
}

// ================================ Mobile touch controls ============================
function MobileControls({ g, onReload, onPickup }) {
  const base = useRef()

  const lookId = useRef(null), lookLast = useRef([0, 0])
  const lookStart = (e) => { lookId.current = e.pointerId; lookLast.current = [e.clientX, e.clientY] }
  const lookMove = (e) => {
    if (e.pointerId !== lookId.current) return
    const dx = e.clientX - lookLast.current[0], dy = e.clientY - lookLast.current[1]
    lookLast.current = [e.clientX, e.clientY]
    g.yaw.v -= dx * 0.005
    g.pitch.v = THREE.MathUtils.clamp(g.pitch.v - dy * 0.005, -0.9, 0.9)
  }
  const lookEnd = (e) => { if (e.pointerId === lookId.current) lookId.current = null }

  const joyId = useRef(null)
  const joyMove = (e) => {
    const r = base.current.getBoundingClientRect()
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2
    let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2)
    const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len }
    g.moveAxis.x = dx; g.moveAxis.y = -dy
  }
  const joyStart = (e) => { joyId.current = e.pointerId; e.currentTarget.setPointerCapture(e.pointerId); joyMove(e) }
  const joyDrag = (e) => { if (e.pointerId === joyId.current) joyMove(e) }
  const joyEnd = (e) => { if (e.pointerId === joyId.current) { joyId.current = null; g.moveAxis.x = 0; g.moveAxis.y = 0 } }

  return (
    <div className="touch">
      <div className="lookzone" onPointerDown={lookStart} onPointerMove={lookMove} onPointerUp={lookEnd} onPointerCancel={lookEnd} />
      <div ref={base} className="joy" onPointerDown={joyStart} onPointerMove={joyDrag} onPointerUp={joyEnd} onPointerCancel={joyEnd}>
        <span className="joy-thumb" />
      </div>
      <button className="btn fire"
        onPointerDown={(e) => { e.preventDefault(); g.firing.v = true; g.firing.consumed = false }}
        onPointerUp={() => { g.firing.v = false }}
        onPointerCancel={() => { g.firing.v = false }}>نار</button>
      <button className="btn reload" onPointerDown={(e) => { e.preventDefault(); onReload() }}>تعبئة</button>
      <button className="btn pick" onPointerDown={(e) => { e.preventDefault(); onPickup() }}>التقاط</button>
    </div>
  )
}

// ================================ Root ============================
export default function Game() {
  const g = useGameRefs()
  const [score, setScore] = useState(0)
  const [health, setHealth] = useState(100)
  const [ammo, setAmmo] = useState(WEAPONS.pistol.mag)
  const [reloading, setReloading] = useState(false)
  const [weaponId, setWeaponId] = useState('pistol')
  const [pickups, setPickups] = useState(newPickups)
  const [prompt, setPrompt] = useState(null)
  const [device, setDevice] = useState(null) // 'mobile' | 'desktop'
  const [state, setState] = useState('menu')
  const [fx, setFx] = useState([])

  const addFx = useCallback((type, pos, color) => setFx((f) => [...f, { id: FX_ID++, type, pos, color }]), [])
  const removeFx = useCallback((id) => setFx((f) => f.filter((e) => e.id !== id)), [])
  useEffect(() => { g.addFx = addFx }, [g, addFx])
  useEffect(() => { g.syncAmmo = () => setAmmo(g.ammo.v) }, [g])
  useEffect(() => { g.setPrompt = setPrompt }, [g])

  const reload = useCallback(() => {
    const w = g.weapon
    if (g.ammo.reloading || g.ammo.v === w.mag || g.over.v || !g.locked.v) return
    g.ammo.reloading = true; setReloading(true); sReload()
    setTimeout(() => { g.ammo.v = w.mag; g.ammo.reloading = false; setReloading(false); setAmmo(w.mag) }, w.reload)
  }, [g])
  useEffect(() => { g.reload = reload }, [g, reload])

  const equip = useCallback((kind) => {
    g.weaponId = kind; g.weapon = WEAPONS[kind]
    g.ammo.v = WEAPONS[kind].mag; g.ammo.reloading = false
    setWeaponId(kind); setAmmo(WEAPONS[kind].mag); setReloading(false)
  }, [g])

  const doPickup = useCallback(() => {
    const p = g.nearest
    if (!p) return
    if (p.kind === 'health') setHealth((h) => Math.min(100, h + 40))
    else equip(p.kind)
    setPickups((l) => l.filter((x) => x.id !== p.id))
    g.nearest = null; setPrompt(null); sReload()
  }, [g, equip])
  useEffect(() => { g.pickup = doPickup }, [g, doPickup])

  const start = (dev) => {
    g.mobile = dev === 'mobile'
    g.playerPos.set(0, 0, 8); g.yaw.v = Math.PI; g.pitch.v = 0; g.over.v = false
    g.enemies.clear(); g.recoil.v = 0; g.recoil.kick = 0
    g.firing.v = false; g.firing.consumed = false; g.moveAxis.x = 0; g.moveAxis.y = 0; g.nearest = null
    g.weaponId = 'pistol'; g.weapon = WEAPONS.pistol; g.ammo.v = WEAPONS.pistol.mag; g.ammo.reloading = false
    g.locked.v = g.mobile // mobile has no pointer lock; treat as always active
    setScore(0); setHealth(100); setAmmo(WEAPONS.pistol.mag); setReloading(false); setWeaponId('pistol')
    setPickups(newPickups()); setPrompt(null); setFx([]); setDevice(dev); setState('playing')
    initAudio(); startWind()
  }

  const onKill = (id) => { if (id != null) { g.removeEnemy?.(id); setScore((s) => s + 1) } }

  const onReachPlayer = (id, pos) => {
    g.removeEnemy?.(id); sHurt()
    addFx('flash', [pos.x, 1.2, pos.z], '#ff5a3c')
    setHealth((h) => {
      const nh = h - 15
      if (nh <= 0) { g.over.v = true; document.exitPointerLock?.(); stopWind(); setState('over') }
      return Math.max(0, nh)
    })
  }

  const mag = WEAPONS[weaponId].mag

  return (
    <>
      <Canvas shadows dpr={[1, 2]} gl={{ antialias: true, toneMappingExposure: 0.72 }} camera={{ fov: 72, near: 0.1, far: 500 }}>
        <Sky sunPosition={[30, 11, -40]} turbidity={3} rayleigh={1.1} />
        <hemisphereLight args={['#e9d6a8', '#8a6b3a', 0.5]} />
        <directionalLight
          position={[30, 40, 15]} intensity={1.4} castShadow
          shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}
          shadow-camera-left={-70} shadow-camera-right={70}
          shadow-camera-top={70} shadow-camera-bottom={-70} shadow-camera-far={160}
        />
        <fog attach="fog" args={['#d9bf88', 80, 250]} />

        <World />
        <Player g={g} weaponId={weaponId} />
        {state === 'playing' && <EnemyField g={g} onReachPlayer={onReachPlayer} running />}
        {state === 'playing' && <Pickups g={g} list={pickups} />}
        <Shooter g={g} onKill={onKill} />
        <Controls g={g} />

        {fx.map((e) => e.type === 'burst'
          ? <Burst key={e.id} pos={e.pos} color={e.color} onDone={() => removeFx(e.id)} />
          : <Flash key={e.id} pos={e.pos} color={e.color} onDone={() => removeFx(e.id)} />)}

        <EffectComposer disableNormalPass>
          <Bloom luminanceThreshold={0.9} luminanceSmoothing={0.3} intensity={0.4} mipmapBlur />
          <Vignette offset={0.25} darkness={0.65} />
          <SMAA />
        </EffectComposer>
      </Canvas>

      <div className={`hud ${health < 30 && state === 'playing' ? 'lowhp' : ''}`}>
        {state === 'playing' && <div className="crosshair" />}
        <div className="stats">
          <div>النقاط: {score}</div>
          <div>الصحة</div>
          <div className="bar"><i style={{ width: `${health}%` }} /></div>
        </div>

        {state === 'playing' && (
          <div className="ammo">
            <div className="wname">{WEAPONS[weaponId].name}</div>
            {reloading
              ? <span className="reloading">جاري التعبئة…</span>
              : <><b>{ammo}</b> / {mag} {ammo === 0 && <span className="reloading"> تعبئة</span>}</>}
          </div>
        )}

        {state === 'playing' && prompt && (
          <div className="pickup-prompt">
            {device === 'mobile' ? 'اضغط «التقاط» لأخذ' : 'اضغط E لأخذ'} <b>{prompt}</b>
          </div>
        )}

        {state === 'menu' && (
          <div className="center-panel">
            <h1>مطاردة عُمان</h1>
            <p>
              أنت شخصية عُمانية بالدشداشة والمصر والخنجر. الأعداء يجونك من كل مكان —
              صوّب واقتلهم. في الأرض أسلحة متنوعة (مسدس، رشاش، شوزن، قنّاص) وعبوات صحّة، خذها بزر الالتقاط.
            </p>
            <p className="pick-device">اختر جهازك:</p>
            <div className="device-row">
              <button onClick={() => start('desktop')}>كمبيوتر</button>
              <button onClick={() => start('mobile')}>هاتف</button>
            </div>
          </div>
        )}

        {state === 'over' && (
          <div className="center-panel">
            <h1>انتهت اللعبة</h1>
            <p>قتلت {score} عدو. تقدر تعيد المحاولة.</p>
            <div className="device-row">
              <button onClick={() => start('desktop')}>كمبيوتر</button>
              <button onClick={() => start('mobile')}>هاتف</button>
            </div>
          </div>
        )}

        {state === 'playing' && device === 'desktop' && (
          <div className="hint">اضغط على الشاشة للتصويب · WASD حركة · E التقاط · R تعبئة · Esc خروج</div>
        )}
      </div>

      {state === 'playing' && device === 'mobile' && (
        <MobileControls g={g} onReload={reload} onPickup={doPickup} />
      )}

      <div className="credit">copyright by khalid alhadi</div>
    </>
  )
}
