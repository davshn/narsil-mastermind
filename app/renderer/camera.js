// The camera and its panel over the map. The panel's Encender turns the camera on and Apagar off; once on it keeps
// reading the hand with the panel closed, the top bar's Cámara lit meanwhile, and the window remembers it across
// restarts. MediaPipe's gesture recognizer runs here, on this computer (its WebAssembly and model are files of the
// app), about fifteen frames a second; each gesture that starts to hold is handed to `onGesture` once, with whether the
// hand pinches, and each zoom the pinch sets (in the magnifier's steps) to `onZoom`. The panel draws the hand and
// shows the gesture that holds, the pinch and its zoom, the rate and the CPU. Opening it closes the other tool panels.
// MediaPipe loads when the camera first turns on: the rest of the page never waits for it, nor breaks with it.
import { createMeter, createPinchZoom, createSteady, createTrigger, cpuText, gestureLabel, isPinchPose, nextFrameIn, pinchOf } from './hands.js'

const VISION = new URL('../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url).href
const WASM = new URL('../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url).href
const MODEL = new URL('../assets/models/gesture_recognizer.task', import.meta.url).href
// A frame starts every 66 ms (about 15 a second): a palm holds its three frames in about 200 ms.
const FRAME_MS = 66
const CPU_MS = 1000
const SIZE = { width: 640, height: 480 }
const CHOSEN = 'mastermind.camera'
const IS_ON = 'mastermind.cameraOn'

export function setupCamera(api, byId, { onGesture = () => {}, onZoom = () => {} } = {}) {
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
  const trigger = createTrigger()
  const pinchZoom = createPinchZoom()
  const meter = createMeter()
  let vision
  let recognizer
  let delegate
  let stream
  let capture
  let frameTimer
  let cpuTimer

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

  // The panel's picture and readings, only while it shows.
  function draw(result, held, took, at) {
    const context = canvas.getContext('2d')
    context.clearRect(0, 0, canvas.width, canvas.height)
    const hand = result.landmarks?.[0]
    const top = result.gestures?.[0]?.[0]
    if (hand) {
      const drawing = new vision.DrawingUtils(context)
      drawing.drawConnectors(hand, vision.GestureRecognizer.HAND_CONNECTIONS, { color: '#5fd3c6', lineWidth: 3 })
      drawing.drawLandmarks(hand, { color: '#f2c14e', lineWidth: 1, radius: 3 })
    }
    shown.gesture.textContent = gestureLabel(held)
    shown.seen.textContent = top ? `${gestureLabel(top.categoryName)} · ${Math.round(top.score * 100)} %` : 'Sin mano'
    const pinch = pinchOf(hand)
    const zoom = pinchZoom.level() > 0 ? ` · lupa +${pinchZoom.level()}` : ''
    shown.pinch.textContent = `${pinch === null ? '—' : pinch.toFixed(2)}${isPinchPose(hand) ? ' · pinza' : ''}${zoom}`
    shown.rate.textContent = `${meter.perSecond(at)} cuadros/s · ${took} ms · ${delegate}`
  }

  // A frame is taken from the camera itself, not from the panel's picture, so the hand is read with the panel closed.
  async function frame() {
    const running = stream
    const started = performance.now()
    try {
      const bitmap = await capture.grabFrame()
      if (stream !== running) return bitmap.close()
      const at = performance.now()
      const result = recognizer.recognizeForVideo(bitmap, at)
      bitmap.close()
      meter.tick(at)
      const top = result.gestures?.[0]?.[0]
      const hand = result.landmarks?.[0]
      const isPinching = isPinchPose(hand)
      const before = pinchZoom.level()
      const zoom = pinchZoom.see(isPinching, pinchOf(hand))
      if (zoom !== null && zoom !== before) onZoom(zoom)
      const held = steady.see(top?.categoryName, top?.score ?? 0)
      const acts = trigger.see(held)
      if (acts) onGesture(acts, { isPinching })
      if (!panel.hidden) draw(result, held, Math.round(performance.now() - at), at)
    } catch {
      // A frame the camera could not give is skipped; the next one is tried.
    } finally {
      if (stream === running) frameTimer = setTimeout(frame, nextFrameIn(FRAME_MS, started, performance.now()))
    }
  }

  async function readCpu() {
    if (!panel.hidden) shown.cpu.textContent = cpuText((await api.camera.cpu().catch(() => null)) ?? undefined)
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
      const track = stream.getVideoTracks()[0]
      capture = new ImageCapture(track)
      video.srcObject = stream
      await video.play()
      canvas.width = video.videoWidth || SIZE.width
      canvas.height = video.videoHeight || SIZE.height
      await listDevices()
      const live = track.getSettings().deviceId
      if (live) devices.value = live
      steady.reset()
      trigger.reset()
      void frame()
      void readCpu()
      cpuTimer = setInterval(() => void readCpu(), CPU_MS)
      setPower(true)
      localStorage.setItem(IS_ON, '1')
      say('')
    } catch (error) {
      stop()
      say(error?.name === 'NotAllowedError' ? 'La cámara no tiene permiso.' : `No se pudo encender: ${error?.message ?? error}`)
    } finally {
      power.disabled = false
    }
  }

  function stop() {
    clearTimeout(frameTimer)
    clearInterval(cpuTimer)
    for (const track of stream?.getTracks() ?? []) track.stop()
    stream = undefined
    capture = undefined
    video.srcObject = null
    setPower(false)
    clear()
  }

  function turnOff() {
    stop()
    localStorage.removeItem(IS_ON)
  }

  // While the camera is on, the window keeps its timers running when it is behind other windows (main.cjs).
  function setPower(isOn) {
    power.textContent = isOn ? 'Apagar' : 'Encender'
    power.setAttribute('aria-pressed', String(isOn))
    power.classList.toggle('on', isOn)
    toggle.classList.toggle('live', isOn)
    toggle.title = isOn ? 'La cámara está encendida: lee tus gestos' : 'Probar el reconocimiento de la mano con la cámara'
    void api.camera.running?.(isOn)
  }

  function show(isOpen) {
    panel.hidden = !isOpen
    toggle.classList.toggle('on', isOpen)
    toggle.setAttribute('aria-pressed', String(isOpen))
    if (!isOpen) return
    window.dispatchEvent(new CustomEvent('tool-panel', { detail: 'camera' }))
    void listDevices().catch(() => {})
    void readCpu()
  }

  toggle.addEventListener('click', () => show(panel.hidden))
  byId('camera-close').addEventListener('click', () => show(false))
  power.addEventListener('click', () => (stream ? turnOff() : void turnOn()))
  devices.addEventListener('change', () => {
    localStorage.setItem(CHOSEN, devices.value)
    if (stream) {
      stop()
      void turnOn()
    }
  })
  window.addEventListener('tool-panel', event => {
    if (event.detail !== 'camera' && !panel.hidden) show(false)
  })
  if (localStorage.getItem(IS_ON) === '1') void turnOn()

  return {
    // The magnifier was set back: the next pinch zooms from none.
    resetZoom: () => pinchZoom.reset(),
  }
}
