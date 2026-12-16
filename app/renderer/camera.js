// The camera's test mode over the map: the top bar's Cámara opens the panel, and its own button turns the camera on.
// MediaPipe's gesture recognizer runs here, on this computer (its WebAssembly and model are files of the app), about
// ten frames a second; the panel draws the hand and shows the gesture that holds, the pinch, the rate and the CPU.
// Nothing acts on a gesture yet. Closing the panel turns the camera off. Opening it closes the other tool panels.
// MediaPipe loads when the camera first turns on: the rest of the page never waits for it, nor breaks with it.
import { createMeter, createSteady, cpuText, gestureLabel, pinchOf } from './hands.js'

const VISION = new URL('../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url).href
const WASM = new URL('../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url).href
const MODEL = new URL('../assets/models/gesture_recognizer.task', import.meta.url).href
const FRAME_MS = 100
const CPU_MS = 1000
const SIZE = { width: 640, height: 480 }
const CHOSEN = 'mastermind.camera'

export function setupCamera(api, byId) {
  const panel = byId('camera')
  const toggle = byId('open-camera')
  const power = byId('camera-power')
  const devices = byId('camera-device')
  const status = byId('camera-status')
  const video = byId('camera-video')
  const canvas = byId('camera-canvas')
  const shown = {
    gesture: byId('camera-gesture'),
    seen: byId('camera-seen'),
    pinch: byId('camera-pinch'),
    rate: byId('camera-rate'),
    cpu: byId('camera-cpu'),
  }
  const steady = createSteady()
  const meter = createMeter()
  let vision
  let recognizer
  let delegate
  let stream
  let frameTimer
  let cpuTimer
  let lastFrame = -1

  const say = text => (status.textContent = text)

  // GPU first, which spares the CPU; the CPU when the GPU cannot run it.
  async function loadRecognizer() {
    if (recognizer) return recognizer
    say('Cargando el modelo…')
    vision ??= await import(VISION)
    const { FilesetResolver, GestureRecognizer } = vision
    const fileset = await FilesetResolver.forVisionTasks(WASM)
    for (const wanted of ['GPU', 'CPU']) {
      try {
        recognizer = await GestureRecognizer.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL, delegate: wanted },
          runningMode: 'VIDEO',
          numHands: 1,
        })
        delegate = wanted
        return recognizer
      } catch (error) {
        if (wanted === 'CPU') throw error
      }
    }
  }

  async function listDevices() {
    const found = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput')
    const chosen = localStorage.getItem(CHOSEN)
    devices.replaceChildren(
      ...found.map((device, index) => {
        const option = document.createElement('option')
        option.value = device.deviceId
        option.textContent = device.label || `Cámara ${index + 1}`
        option.selected = device.deviceId === chosen
        return option
      }),
    )
  }

  function clear() {
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height)
    for (const node of Object.values(shown)) node.textContent = '—'
  }

  function draw(result) {
    const context = canvas.getContext('2d')
    context.clearRect(0, 0, canvas.width, canvas.height)
    const hand = result.landmarks?.[0]
    const top = result.gestures?.[0]?.[0]
    if (hand) {
      const drawing = new vision.DrawingUtils(context)
      drawing.drawConnectors(hand, vision.GestureRecognizer.HAND_CONNECTIONS, { color: '#5fd3c6', lineWidth: 3 })
      drawing.drawLandmarks(hand, { color: '#f2c14e', lineWidth: 1, radius: 3 })
    }
    shown.gesture.textContent = gestureLabel(steady.see(top?.categoryName, top?.score ?? 0))
    shown.seen.textContent = top ? `${gestureLabel(top.categoryName)} · ${Math.round(top.score * 100)} %` : 'Sin mano'
    const pinch = pinchOf(hand)
    shown.pinch.textContent = pinch === null ? '—' : pinch.toFixed(2)
  }

  function frame() {
    frameTimer = setTimeout(frame, FRAME_MS)
    if (!recognizer || video.readyState < 2 || video.currentTime === lastFrame) return
    lastFrame = video.currentTime
    const started = performance.now()
    const result = recognizer.recognizeForVideo(video, started)
    meter.tick(started)
    draw(result)
    shown.rate.textContent = `${meter.perSecond(started)} cuadros/s · ${Math.round(performance.now() - started)} ms · ${delegate}`
  }

  async function readCpu() {
    shown.cpu.textContent = cpuText((await api.camera.cpu().catch(() => null)) ?? undefined)
  }

  async function turnOn() {
    power.disabled = true
    try {
      await loadRecognizer()
      say('Abriendo la cámara…')
      const chosen = devices.value || localStorage.getItem(CHOSEN)
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { ...(chosen ? { deviceId: { exact: chosen } } : {}), width: SIZE.width, height: SIZE.height },
      })
      video.srcObject = stream
      await video.play()
      canvas.width = video.videoWidth || SIZE.width
      canvas.height = video.videoHeight || SIZE.height
      await listDevices()
      const live = stream.getVideoTracks()[0]?.getSettings().deviceId
      if (live) devices.value = live
      steady.reset()
      lastFrame = -1
      frame()
      void readCpu()
      cpuTimer = setInterval(() => void readCpu(), CPU_MS)
      setPower(true)
      say('')
    } catch (error) {
      turnOff()
      say(error?.name === 'NotAllowedError' ? 'La cámara no tiene permiso.' : `No se pudo encender: ${error?.message ?? error}`)
    } finally {
      power.disabled = false
    }
  }

  function turnOff() {
    clearTimeout(frameTimer)
    clearInterval(cpuTimer)
    for (const track of stream?.getTracks() ?? []) track.stop()
    stream = undefined
    video.srcObject = null
    setPower(false)
    clear()
  }

  function setPower(isOn) {
    power.textContent = isOn ? 'Apagar' : 'Encender'
    power.setAttribute('aria-pressed', String(isOn))
    power.classList.toggle('on', isOn)
  }

  function show(isOpen) {
    panel.hidden = !isOpen
    toggle.classList.toggle('on', isOpen)
    toggle.setAttribute('aria-pressed', String(isOpen))
    if (isOpen) {
      window.dispatchEvent(new CustomEvent('tool-panel', { detail: 'camera' }))
      void listDevices().catch(() => {})
    } else {
      turnOff()
    }
  }

  toggle.addEventListener('click', () => show(panel.hidden))
  byId('camera-close').addEventListener('click', () => show(false))
  power.addEventListener('click', () => (stream ? turnOff() : void turnOn()))
  devices.addEventListener('change', () => {
    localStorage.setItem(CHOSEN, devices.value)
    if (stream) {
      turnOff()
      void turnOn()
    }
  })
  window.addEventListener('tool-panel', event => {
    if (event.detail !== 'camera' && !panel.hidden) show(false)
  })
}
