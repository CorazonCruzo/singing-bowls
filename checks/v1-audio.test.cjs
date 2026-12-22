// Golden call-log test for frozen v1 Bronze / Room / scheduleTape synthesis.
// Run with --update once on untouched baseline to write checks/v1-audio.golden.json.
'use strict'
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const root = path.resolve(__dirname, '..')
const goldenPath = path.join(__dirname, 'v1-audio.golden.json')
const read = name => fs.readFileSync(path.join(root, name), 'utf8')

function round(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1e6) / 1e6 : String(v)
  if (Array.isArray(v)) return v.map(round)
  return v
}

function makeMockContext() {
  const log = []
  let seq = 0
  const param = (id, name, init = 0) => {
    let val = init
    return {
      get value() { return val },
      set value(v) { val = v; log.push([id, name, '=', round(v)]) },
      setValueAtTime(v, t) { val = v; log.push([id, name, 'set', round(v), round(t)]) },
      linearRampToValueAtTime(v, t) { val = v; log.push([id, name, 'lin', round(v), round(t)]) },
      setTargetAtTime(v, t, tau) { log.push([id, name, 'tgt', round(v), round(t), round(tau)]) },
      cancelScheduledValues(t) { log.push([id, name, 'cancel', round(t)]) },
      cancelAndHoldAtTime(t) { log.push([id, name, 'hold', round(t)]) },
    }
  }
  const node = (kind, extra = {}) => {
    const id = kind + '#' + (++seq)
    const obj = {
      id,
      connect(dst) { log.push([id, '->', dst.id || 'dest']); return dst },
      disconnect() { log.push([id, 'disc']) },
      addEventListener() {},
      ...extra,
    }
    return obj
  }
  const ctx = {
    sampleRate: 32000,
    currentTime: 0,
    destination: { id: 'dest' },
    createGain() {
      const id = 'G#' + (seq + 1)
      return node('G', { gain: param(id, 'gain', 1) })
    },
    createDynamicsCompressor() {
      const id = 'C#' + (seq + 1)
      return node('C', {
        threshold: param(id, 'th'), ratio: param(id, 'ra'),
        knee: param(id, 'kn'), attack: param(id, 'at'), release: param(id, 're'),
      })
    },
    createWaveShaper() {
      const id = 'W#' + (seq + 1)
      let c = null
      return node('W', {
        get curve() { return c },
        set curve(arr) {
          c = arr
          log.push([id, 'curve', arr.length, round(arr[0]), round(arr[arr.length >> 1]), round(arr[arr.length - 1])])
        },
      })
    },
    createDelay() {
      const id = 'D#' + (seq + 1)
      return node('D', { delayTime: param(id, 'dt') })
    },
    createStereoPanner() {
      const id = 'P#' + (seq + 1)
      return node('P', { pan: param(id, 'pan') })
    },
    createBiquadFilter() {
      const id = 'F#' + (seq + 1)
      let type = 'lowpass'
      return node('F', {
        get type() { return type },
        set type(v) { type = v; log.push([id, 'type', v]) },
        Q: param(id, 'Q'),
        frequency: param(id, 'freq'),
      })
    },
    createBuffer(ch, len, sr) {
      const data = new Float32Array(len)
      return { getChannelData: () => data, length: len, sampleRate: sr, numberOfChannels: ch }
    },
    createBufferSource() {
      const id = 'BS#' + (seq + 1)
      return node('BS', {
        loop: false, buffer: null,
        start(t, off) { log.push([id, 'start', round(t), round(off)]) },
        stop(t) { log.push([id, 'stop', round(t)]) },
      })
    },
    createPeriodicWave(real, imag, opts) {
      const id = 'PW#' + (++seq)
      log.push([id, 'wave', round([...real]), round([...imag]), !!opts?.disableNormalization])
      return { id }
    },
    createOscillator() {
      const id = 'O#' + (seq + 1)
      return node('O', {
        frequency: param(id, 'freq', 440),
        setPeriodicWave(w) { log.push([id, 'pw', w.id]) },
        start(t) { log.push([id, 'start', round(t)]) },
        stop(t) { log.push([id, 'stop', round(t)]) },
      })
    },
  }
  return { ctx, log }
}

const api = vm.runInNewContext(
  read('modes.js') + ';\n' + read('sound.js') + ';\n' + read('tape.js') + '\n;({Room, Bronze, scheduleTape, validTape})'
)

const tapes = {
  legacy6: {
    notes: [144, 216],
    shape: { rich: 1, pulse: 1 },
    ms: 2500,
    events: [
      [0, 0, 0, 144, 0.85, 0.9],
      [250, 0, 0, 144, 0.85, 0.9],
      [600, 1, 1, 216, 0.5, 0.7],
      [700, 1, 1, 216, 0.8, 0.85],
      [1500, 0, 2, 144, 0, 0],
    ],
  },
  modern10: {
    notes: [146.83, 220, 293.66],
    shape: { rich: 1.64, pulse: 1.55 },
    ms: 3000,
    events: [
      [120, 0, 0, 146.83, 1, 0.98, 0.6, 0.76, 0, 0],
      [280, 0, 0, 146.83, 1, 0.98, 0.6, 0.76, 0, 0],
      [500, 1, 0, 220, 0.72, 0.64, -1.2, 0.4, 1, 1],
      [800, 2, 1, 293.66, 0.75, 0.62, 1.4, 0.4, 2, 2],
      [900, 2, 1, 293.66, 0.82, 0.7, 1.9, 0.4, 2, 2],
      [1600, 1, 0, 196, 0.5, 0.4, 0.1, 0.1, 0, 0],
      [2100, 2, 2, 293.66, 0, 0, 0, 0.1, 0, 0],
    ],
  },
}

const snapshot = {}
for (const [name, tape] of Object.entries(tapes)) {
  assert(api.validTape(tape), name)
  const { ctx, log } = makeMockContext()
  api.scheduleTape(ctx, tape, 0.72)
  const text = JSON.stringify(log)
  snapshot[name] = {
    count: log.length,
    sha256: crypto.createHash('sha256').update(text).digest('hex'),
  }
}

if (process.argv.includes('--update')) {
  fs.writeFileSync(goldenPath, JSON.stringify(snapshot, null, 2) + '\n')
  console.log('UPDATED v1 golden:', snapshot)
} else {
  const expected = JSON.parse(fs.readFileSync(goldenPath, 'utf8'))
  assert.deepEqual(snapshot, expected)
  console.log('OK: v1 audio call log matches baseline byte-for-byte')
}
