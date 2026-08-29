// Procedural sound effects via Web Audio API — no asset files needed.
let ctx = null
let master = null
let noiseBuf = null

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return ctx }
  ctx = new (window.AudioContext || window.webkitAudioContext)()
  master = ctx.createGain()
  master.gain.value = 0.55
  master.connect(ctx.destination)
  return ctx
}

function noise() {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const d = noiseBuf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
  }
  const s = ctx.createBufferSource()
  s.buffer = noiseBuf
  return s
}

function beep(type, f0, f1, peak, dur) {
  const t = ctx.currentTime
  const o = ctx.createOscillator()
  o.type = type
  o.frequency.setValueAtTime(f0, t)
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 0.01), t + dur)
  const g = ctx.createGain()
  g.gain.setValueAtTime(peak, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + dur)
  o.connect(g).connect(master)
  o.start(t); o.stop(t + dur + 0.02)
}

export function sShoot() {
  if (!ctx) return
  const t = ctx.currentTime
  const n = noise()
  const lp = ctx.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.setValueAtTime(3500, t)
  lp.frequency.exponentialRampToValueAtTime(500, t + 0.15)
  const g = ctx.createGain()
  g.gain.setValueAtTime(0.9, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.18)
  n.connect(lp).connect(g).connect(master)
  n.start(t); n.stop(t + 0.2)
  beep('sine', 170, 45, 0.8, 0.14)
}

export function sEmpty() { if (ctx) beep('square', 1400, 900, 0.12, 0.05) }

export function sReload() {
  if (!ctx) return
  const t0 = ctx.currentTime
  const click = (dt, f) => {
    const t = t0 + dt
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f
    const g = ctx.createGain(); g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04)
    o.connect(g).connect(master); o.start(t); o.stop(t + 0.05)
  }
  click(0, 320); click(0.14, 220); click(0.72, 520); click(0.85, 380)
}

export function sKill() {
  if (!ctx) return
  const t = ctx.currentTime
  const n = noise()
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = 0.8
  const g = ctx.createGain(); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25)
  n.connect(bp).connect(g).connect(master); n.start(t); n.stop(t + 0.26)
  beep('sine', 220, 55, 0.4, 0.2)
}

export function sHurt() { if (ctx) beep('sawtooth', 150, 55, 0.35, 0.3) }

export function sHit() { if (ctx) beep('square', 520, 180, 0.16, 0.06) }

let wind = null
export function startWind() {
  if (!ctx || wind) return
  const n = noise(); n.loop = true
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 480
  const g = ctx.createGain(); g.gain.value = 0.05
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.08
  const lg = ctx.createGain(); lg.gain.value = 0.03
  lfo.connect(lg).connect(g.gain)
  n.connect(lp).connect(g).connect(master)
  n.start(); lfo.start()
  wind = { n, lfo }
}
export function stopWind() { if (wind) { try { wind.n.stop(); wind.lfo.stop() } catch { /* already stopped */ } wind = null } }
