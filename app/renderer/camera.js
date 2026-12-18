// The camera and its panel over the map. The panel's Encender turns the camera on and Apagar off; once on it keeps
// reading the hand with the panel closed, the top bar's Cámara lit meanwhile, and the window remembers it across
// restarts. MediaPipe's gesture recognizer runs here, on this computer (its WebAssembly and model are files of the
// app), about fifteen frames a second, for up to two hands. With one hand, each gesture that starts to hold is handed
// to `onGesture` once (a fist, a thumb up or the index pointing up only once held a second). Two hands each making an L
// (index and thumb out), seen two frames in a row, engage the zoom, and once engaged one L keeps it: stretched apart or
// together, they hand `onStretch` 'in' or 'out'. While two hands show, or the zoom stays engaged, no gesture of one
// hand acts, nor the hand left after it lets go until it changes its gesture. One hand swiped to a side hands `onSwipe`
// 'next' or 'previous'; a victory held hands `onPoint` where it points on the window each frame, and null once it ends,
// swiping nothing meanwhile. Once a second MediaPipe's face detector looks for a face on the same frame: nobody, no
// face nor hand, for 30 seconds hands `onPresence` an away, and someone again a back. The panel draws the hands and
// shows the gesture that holds or the zoom's phase, each hand's gesture and L, the pinch or the gap between the hands,
// who is there, the rate and the CPU. Opening it closes the other tool panels.
// MediaPipe loads when the camera first turns on: the rest of the page never waits for it, nor breaks with it.
import {
  HOLD_MS,
  createMeter,
  createSteady,
  createStretch,
  createSwipe,
  createTrigger,
  createZoomGuard,
  cpuText,
  gestureLabel,
  handGap,
  isLShape,
  nextFrameIn,
  pinchOf,
  pointerOf,
  zoomGap,
} from './hands.js'
import { createCameraPresence } from './presence.js'

const VISION = new URL('../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs', import.meta.url).href
const WASM = new URL('../node_modules/@mediapipe/tasks-vision/wasm', import.meta.url).href
const MODEL = new URL('../assets/models/gesture_recognizer.task', import.meta.url).href
const FACE_MODEL = new URL('../assets/models/blaze_face_short_range.tflite', import.meta.url).href
// A face is looked for once a second, on the frame the hands are read from.
const FACE_EVERY_MS = 1000
// A frame starts every 66 ms (about 15 a second): a palm holds its three frames in about 200 ms.
const FRAME_MS = 66
const CPU_MS = 1000
const SIZE = { width: 640, height: 480 }
const CHOSEN = 'mastermind.camera'
const IS_ON = 'mastermind.cameraOn'
const ZOOM_LABEL = { arming: 'Dos L', engaged: 'Zoom: separa o junta' }
const SWIPE_LABEL = { next: 'Deslizar: siguiente', previous: 'Deslizar: anterior' }
// How long the gesture row names a swipe once it acted.
const SWIPE_SHOWN_MS = 1000

export function setupCamera(api, byId, { onGesture = () => {}, onStretch = () => {}, onSwipe = () => {}, onPresence = () => {}, onPoint = () => {} } = {}) {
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
    presence: byId('camera-presence'),
    rate: byId('camera-rate'),
    cpu: byId('camera-cpu'),
  }
  const steady = createSteady()
  const trigger = createTrigger({ holdMs: HOLD_MS })
  const stretch = createStretch()
  const guard = createZoomGuard()
  const swipe = createSwipe()
  let swiped = { to: undefined, at: -Infinity }
  let isPointing = false
  const presence = createCameraPresence()
  let faces
  let faceCheckedAt = -Infinity
  let isFaceShown = false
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
          numHands: 2,
        })
        delegate = wanted
        break
      } catch (error) {
        if (wanted === 'CPU') throw error
      }
    }
    // The hands are read at once; presence starts once the face detector is there.
    void loadFaces(fileset).then(loaded => (faces = loaded))
    return recognizer
  }

  // The face detector, for presence alone: without it the hands are still read, and presence is not.
  async function loadFaces(fileset) {
    for (const wanted of new Set([delegate, 'CPU'])) {
      try {
        return await vision.FaceDetector.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate: wanted },
          runningMode: 'VIDEO',
        })
      } catch {
        // The next delegate is tried; with none, presence stays off.
      }
    }
    return undefined
  }

  // Whether a face shows, once a second: undefined on the frames between, and when the detector fails, which never
  // keeps the hands from being read.
  function lookForFace(bitmap, at) {
    if (!faces || at - faceCheckedAt < FACE_EVERY_MS) return undefined
    faceCheckedAt = at
    try {
      return (faces.detectForVideo(bitmap, at).detections?.length ?? 0) > 0
    } catch {
      return undefined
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

  const measureText = (name, value) => (value === null ? '—' : `${name} ${value.toFixed(2)}`)
  // One hand: its pinch and how far it went to a side, the arrow pointing the way it went as you see it.
  function oneHandText(hand) {
    if (!hand) return '—'
    const travel = swipe.travel()
    const arrow = travel > 0 ? ' →' : travel < 0 ? ' ←' : ''
    return `${measureText('pinza', pinchOf(hand))} · recorrido ${Math.abs(travel).toFixed(2)}${arrow}`
  }

  // The panel's picture and readings, only while it shows.
  function draw(result, held, took, at) {
    const context = canvas.getContext('2d')
    context.clearRect(0, 0, canvas.width, canvas.height)
    const hands = result.landmarks ?? []
    const drawing = new vision.DrawingUtils(context)
    for (const hand of hands) {
      drawing.drawConnectors(hand, vision.GestureRecognizer.HAND_CONNECTIONS, { color: '#5fd3c6', lineWidth: 3 })
      drawing.drawLandmarks(hand, { color: '#f2c14e', lineWidth: 1, radius: 3 })
    }
    const isTwo = hands.length >= 2
    const swipeShown = at - swiped.at < SWIPE_SHOWN_MS ? SWIPE_LABEL[swiped.to] : undefined
    shown.gesture.textContent = ZOOM_LABEL[stretch.phase()] ?? swipeShown ?? (isTwo ? 'Dos manos' : gestureLabel(held))
    const seen = hands.map((hand, index) => {
      const top = result.gestures?.[index]?.[0]
      const gesture = top ? `${gestureLabel(top.categoryName)} · ${Math.round(top.score * 100)} %` : 'Mano'
      return isLShape(hand) ? `${gesture} · L` : gesture
    })
    shown.seen.textContent = seen.length > 0 ? seen.join(' + ') : 'Sin mano'
    shown.pinch.textContent = isTwo ? measureText('separación', handGap(hands)) : oneHandText(hands[0])
    shown.presence.textContent = !faces ? 'Sin detector' : presence.isAway() ? 'Ausente' : isFaceShown ? 'Cara' : hands.length > 0 ? 'Manos' : 'Nadie'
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
      const isFace = lookForFace(bitmap, at)
      bitmap.close()
      meter.tick(at)
      const hands = result.landmarks ?? []
      if (isFace !== undefined) {
        isFaceShown = isFace
        const change = presence.see(isFace || hands.length > 0, Date.now())
        if (change) onPresence(change)
      }
      const isTwo = hands.length >= 2
      const wasZooming = stretch.phase() === 'engaged'
      const step = stretch.see(zoomGap(hands, wasZooming), at)
      if (step) onStretch(step)
      if (wasZooming && stretch.phase() === 'idle') guard.arm()
      // Two hands, or the zoom engaged with an L lost for a moment: no gesture of one hand acts, and each starts over
      // once one hand is left alone; the one left after the zoom waits until it changes its gesture.
      const top = isTwo || stretch.phase() !== 'idle' ? undefined : result.gestures?.[0]?.[0]
      const held = steady.see(top?.categoryName, top?.score ?? 0)
      // A victory held points at the window; it ends once the hand makes another gesture or goes.
      const wasPointing = isPointing
      isPointing = held === 'Victory'
      if (isPointing) onPoint(pointerOf(hands[0]) ?? null)
      else if (wasPointing) onPoint(null)
      // A swipe is one hand alone: none while two show, the zoom is on or the hand points.
      const direction = swipe.see(isTwo || stretch.phase() !== 'idle' || isPointing ? null : (hands[0] ?? null), at)
      if (direction) {
        swiped = { to: direction, at }
        onSwipe(direction)
      }
      const acts = trigger.see(held, at)
      if (guard.allows(held, hands.length) && acts) onGesture(acts)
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
    if (isPointing) onPoint(null)
    isPointing = false
    clear()
    // Off, the camera no longer tells whether you are here.
    isFaceShown = false
    faceCheckedAt = -Infinity
    const change = presence.stop()
    if (change) onPresence(change)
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
}
