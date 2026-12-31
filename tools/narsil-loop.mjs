// Narsil's sharp animated loops, made from Flow (Veo) videos of her poses:
//   node tools/narsil-loop.mjs prompts <sources folder>
//     writes beside each <pose>-<theme>.png green source (narsil-pet's tools/anim-sources.ps1, an etapa<n> folder) the
//     prompt to give Flow.
//   node tools/narsil-loop.mjs encode <video.mp4> <stage> <pose> <theme> [--height 280] [--fps 20] [--quality 70]
//     [--from <seconds>] [--to <seconds>]
//     turns Flow's video (her picture as its first and last frame) into assets/narsil/etapa<stage>/<pose>-<theme>.webp;
//     --from and --to keep only that span of it, played there and back; --from after --to runs through its loop point.
// Then node tools/port-narsil-sprite.mjs <narsil-pet folder> brings the loops to the window.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const POSES = ['hola', 'trabajando', 'necesita', 'parada', 'terminado', 'error']
const THEMES = ['claro', 'oscuro']
const KEY = 'colorkey=0x00FF00:0.30:0.10'
// Her edge, where the key left her partly see-through: no more green there than red or blue.
const EDGE = "geq=r='r(X,Y)':b='b(X,Y)':a='alpha(X,Y)':g='if(lt(alpha(X,Y),250),min(g(X,Y),max(r(X,Y),b(X,Y))),g(X,Y))'"

const MOTION = {
  hola:
    "her 'greeting' state: she greets the viewer with a big happy smile, nods and tilts her head from side to side and blinks, the fins at her ears flap in greeting, " +
    'her head and neck sway in a lively wave and her crest ripples, a small splash and bubbles around her',
  trabajando:
    "her 'focused, working' state: with a determined look her eyes move from side to side as if reading, she blinks and nods slightly, " +
    'her head and neck bob in a steady busy rhythm, the fins at her ears twitch a little, small bubbles rise around her',
  necesita:
    "her 'waiting for you' state: she leans toward the viewer expectantly, tilts her head to one side and then the other, perks up the fins at her ears as if asking a question, " +
    'blinks with big curious eyes and gives a small hopeful bounce while the water ripples around her',
  parada:
    "her 'asleep' state: her eyes stay CLOSED the whole time, she never opens them or blinks; she breathes slowly and deeply with her whole body rising and falling, " +
    'her head droops and lifts softly as she dozes, the fins at her ears hang still, and a few small bubbles float up',
  terminado:
    "her 'job done' state: she is proud and joyful, bounces her head and neck up and down with a happy wiggle, the fins at her ears flutter, " +
    'bobs her head with a wide smile and her crest flaps with delight, water droplets sparkle around her, then she settles back into her pose',
  error:
    "her 'something went wrong' state: she keeps the same face and the same eyes as in the picture, worried, pulls her head back a little, trembles softly and shakes her head slowly from side to side, " +
    'the small fins at her ears droop down, the water quivers around her, then she settles back into her pose',
}

// What she wears in each stage's pictures, so Flow keeps it on her.
const GEAR = {
  2: 'brass goggles on her head and a headset',
  3: 'brass goggles on her head, a headset, a small backpack and a tool belt',
  4: 'brass goggles on her head, a headset, a see-through visor over her eyes, chest armor with small thrusters and a tool belt',
  5: 'brass goggles on her head, a headset, a see-through visor over her eyes, a suit of armor with a cape, and two small drones float beside her',
}

// Asked to wave or clap, Flow drew her human arms and wings: her first four stages have none.
const body = stage =>
  stage === 5
    ? 'She has exactly the two armored arms of the picture, resting on her floating keyboard, and grows no other limbs or wings. '
    : 'She is a limbless sea serpent: she has no arms, no hands, no legs and no wings, and never grows any; she has only the fins of the picture, which keep their size, shape and color. '

export function promptFor(pose, stage = 1) {
  return (
    'Create a SILENT 8 second video from this image: no audio at all, no music, no sound effects, no water sounds. ' +
    `Animate this exact character as a seamless loop of ${MOTION[pose]}. ` +
    'Her motion is expressive, fluid and lively from start to end, and she ends exactly as she started. ' +
    body(stage) +
    (GEAR[stage] ? `She wears ${GEAR[stage]}: all of it stays on her, unchanged. ` : '') +
    'Her coils and tail stay exactly where they are in the picture, on the same side and at the water: only her head, neck, crest and fins move. ' +
    'She stays at the water surface the whole time: she never dives, sinks or goes under the water. ' +
    'The splash at her base stays under her, the same size and in the same place, with no water line across the picture. ' +
    'Keep the character identical in design, colors, expression, proportions, size and position; the whole character stays fully visible with the green margin around her, never cropped. ' +
    'Only water droplets and bubbles may appear besides her; no new objects, no glow or light around her, and nothing under her splash. ' +
    'One continuous shot from a static locked camera: no zoom, no pan, no cuts, no dissolves, no fades, no motion blur, and she never flips to face the other way. ' +
    'Keep the background the exact same flat pure green (#00FF00), uniform, no shadows, no gradients, no lighting changes. ' +
    'The last frame must match the first frame so it loops perfectly. No text.'
  )
}

function ffmpeg() {
  const found = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { encoding: 'utf8' })
  if (found.status === 0) return found.stdout.split(/\r?\n/)[0].trim()
  const winget = path.join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages')
  for (const dir of fs.existsSync(winget) ? fs.readdirSync(winget).filter(name => name.startsWith('Gyan.FFmpeg')) : []) {
    const build = fs.readdirSync(path.join(winget, dir)).find(name => name.startsWith('ffmpeg-'))
    if (build) return path.join(winget, dir, build, 'bin', 'ffmpeg.exe')
  }
  throw new Error('ffmpeg not found: winget install Gyan.FFmpeg')
}

function frameCount(ffmpegPath, video) {
  const probe = path.join(path.dirname(ffmpegPath), process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe')
  const out = execFileSync(probe, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames,width,height', '-of', 'csv=p=0', video], { encoding: 'utf8' })
  const [width, height, frames] = out.trim().split(',').map(Number)
  return { width, height, frames }
}

// Where she is in the first frame, her picture as it is: her keyed bounds.
function firstBounds(ffmpegPath, video) {
  const run = spawnSync(ffmpegPath, ['-hide_banner', '-i', video, '-an', '-frames:v', '1', '-vf', `format=rgba,${KEY},alphaextract,bbox=min_val=128`, '-f', 'null', '-'], { encoding: 'utf8' })
  const found = run.stderr.match(/x1:(\d+) x2:(\d+) y1:(\d+) y2:(\d+)/)
  if (!found) throw new Error(`no character found in ${video} (is the background pure green?)`)
  const [, x0, x1, y0, y1] = found.map(Number)
  return { x0, y0, x1, y1 }
}

// The same frame around her in every pose, so she keeps her size and place from one loop to the next: her picture's
// bounds with room above for her to rise and a little below, as wide as 0.9 of her height; what moves past it is cut.
export const ROOM = { top: 0.15, bottom: 0.06, half: 0.45 }
export function frameFor(first, width, height) {
  const tall = first.y1 - first.y0
  const even = n => 2 * Math.floor(n / 2)
  const center = (first.x0 + first.x1) / 2
  const x = Math.max(0, Math.round(center - tall * ROOM.half))
  const y = Math.max(0, Math.round(first.y0 - tall * ROOM.top))
  const right = Math.min(width, Math.round(center + tall * ROOM.half))
  const bottom = Math.min(height, Math.round(first.y1 + tall * ROOM.bottom))
  return { x, y, w: even(right - x), h: even(bottom - y) }
}

// The frames of the loop. The video's last frame repeats its first, so the whole of it stops one frame short; a span,
// for a video with only a part worth keeping, plays forward and then back, its two ends once each. One
// that starts later than it ends runs through the end of the video into its start, which are the same picture.
export function spanFilter(frames, { from, to } = {}) {
  const whole = `trim=end_frame=${frames - 1},setpts=PTS-STARTPTS`
  if (from === undefined && to === undefined) return whole
  const span =
    from > to
      ? `${whole},split[late][early];[late]trim=start=${from},setpts=PTS-STARTPTS[l];[early]trim=end=${to},setpts=PTS-STARTPTS[e];[l][e]concat=n=2:v=1`
      : `trim=start=${from ?? 0}${to === undefined ? '' : `:end=${to}`},setpts=PTS-STARTPTS`
  return (
    `${span},split[there][back];[there]trim=start_frame=1,setpts=PTS-STARTPTS[a];` +
    '[back]reverse,trim=start_frame=1,setpts=PTS-STARTPTS[b];[a][b]concat=n=2:v=1'
  )
}

// An animated WebP's canvas: its VP8X chunk holds the width and height less one, 24 bits each.
export function webpSize(bytes) {
  if (bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 16) !== 'WEBPVP8X') throw new Error('not an extended WebP')
  return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 }
}

export function encode(video, stage, pose, theme, { height = 280, fps = 20, quality = 70, from, to } = {}) {
  if (!POSES.includes(pose) || !THEMES.includes(theme) || ![1, 2, 3, 4, 5].includes(stage)) throw new Error(`no such loop: etapa${stage} ${pose}-${theme}`)
  const bin = ffmpeg()
  const { width: vw, height: vh, frames } = frameCount(bin, video)
  const { x, y, w, h } = frameFor(firstBounds(bin, video), vw, vh)
  const out = path.join(ROOT, 'assets', 'narsil', `etapa${stage}`, `${pose}-${theme}.webp`)
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const filter =
    `[0:v]crop=${w}:${h}:${x}:${y},scale=-2:${height}:flags=lanczos,${spanFilter(frames, { from, to })},fps=${fps},` +
    `format=rgba,${KEY},${EDGE},format=yuva420p[v]`
  const tmp = path.join(os.tmpdir(), `narsil-loop-${process.pid}.webp`)
  const run = spawnSync(bin, ['-v', 'error', '-y', '-i', video, '-filter_complex', filter, '-map', '[v]', '-an', '-c:v', 'libwebp_anim', '-lossless', '0', '-quality', String(quality), '-compression_level', '6', '-loop', '0', tmp], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(`ffmpeg failed: ${run.stderr}`)
  fs.copyFileSync(tmp, out)
  fs.rmSync(tmp, { force: true })
  return { out, bytes: fs.statSync(out).size }
}

function main([command, ...args]) {
  if (command === 'prompts' && args[0]) {
    const stage = Number(path.basename(path.resolve(args[0])).match(/^etapa([1-5])$/)?.[1])
    if (!stage) throw new Error(`not an etapa<n> folder: ${args[0]}`)
    let made = 0
    for (const file of fs.readdirSync(args[0])) {
      const [, pose] = file.match(/^([a-z]+)-(claro|oscuro)\.png$/) ?? []
      if (!POSES.includes(pose)) continue
      fs.writeFileSync(path.join(args[0], file.replace(/\.png$/, '.txt')), promptFor(pose, stage))
      made++
    }
    return console.log(`${made} prompts in ${args[0]}`)
  }
  if (command === 'encode' && args.length >= 4) {
    const [video, stage, pose, theme, ...rest] = args
    const options = {}
    for (let i = 0; i < rest.length; i += 2) options[rest[i].replace(/^--/, '')] = Number(rest[i + 1])
    const { out, bytes } = encode(video, Number(stage), pose, theme, options)
    return console.log(`${path.relative(ROOT, out)}: ${(bytes / 1024).toFixed(1)} KB`)
  }
  throw new Error('usage: node tools/narsil-loop.mjs prompts <sources folder> | encode <video.mp4> <stage> <pose> <theme> [--height 280] [--fps 20] [--quality 70] [--from <seconds>] [--to <seconds>]')
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2))
