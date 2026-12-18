# Narsil Mastermind's ear (Windows), started by the window's main process
# (listener.cjs) while the window is open. Ported from narsil-pet's listener.
# It listens to the default microphone with Windows' own speech recognizer
# (Windows.Media.SpeechRecognition), on this computer, for two words only:
# "Narsil" (wake) and "Confirmo" (confirm), in Spanish when Windows has Spanish
# speech installed. It never looks at which window is in front.
#
# It writes one JSON object per line on stdout:
#   {"type":"ready","language":"es-MX"}
#   {"type":"heard","word":"wake"|"confirm","text":"...","confidence":"High","raw":0.8}
#   {"type":"voice","talking":true|false}      every 200 ms: talked since the last one
#   {"type":"audio","data":"<base64>"}          only while streaming: 16 kHz 16-bit mono PCM
# and reads one command per line on stdin: "stream on", "stream off", "quit".
# It exits when stdin closes or says quit; 3 when Windows has no speech
# recognition language, 4 when the recognizer or the microphone keeps failing,
# 5 when MASTERMIND_VOICE_LANG names a language Windows does not have.
#   MASTERMIND_VOICE_LANG   optional: the recognition language (es-MX, en-US...)
#   MASTERMIND_VOICE_LOG    optional: a file to trace what it hears
# This file is ASCII: Windows PowerShell reads a script without a BOM as ANSI.
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.SpeechRecognition.SpeechRecognizer, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
$null = [Windows.Media.SpeechRecognition.SpeechRecognitionListConstraint, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false

# The mic, read on its own: the recognizer gives no levels and no audio. Its
# blocks say whether you talked, and while streaming they are kept for dictation.
Add-Type @'
using System;
using System.Collections.Concurrent;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;

public static class MastermindEar {
  [StructLayout(LayoutKind.Sequential)] struct WAVEFORMATEX { public short wFormatTag, nChannels; public int nSamplesPerSec, nAvgBytesPerSec; public short nBlockAlign, wBitsPerSample, cbSize; }
  [StructLayout(LayoutKind.Sequential)] struct WAVEHDR { public IntPtr lpData; public int dwBufferLength, dwBytesRecorded; public IntPtr dwUser; public int dwFlags, dwLoops; public IntPtr lpNext, reserved; }
  [DllImport("winmm.dll")] static extern int waveInOpen(out IntPtr handle, int device, ref WAVEFORMATEX format, IntPtr callback, IntPtr instance, int flags);
  [DllImport("winmm.dll")] static extern int waveInPrepareHeader(IntPtr handle, IntPtr header, int size);
  [DllImport("winmm.dll")] static extern int waveInUnprepareHeader(IntPtr handle, IntPtr header, int size);
  [DllImport("winmm.dll")] static extern int waveInAddBuffer(IntPtr handle, IntPtr header, int size);
  [DllImport("winmm.dll")] static extern int waveInStart(IntPtr handle);

  const int WAVE_MAPPER = -1;
  const int WHDR_DONE = 1;
  const int Samples = 800; // 50 ms at 16 kHz
  // A block is talking at or above both: a floor for silent mics, and a
  // multiple of the noise floor for noisy ones (16-bit peaks).
  const int MinVoicePeak = 250;
  const double FloorTimes = 3.0;
  // At most this much audio waits to be taken (10 s): a stalled reader loses the oldest, never memory.
  const int MaxQueuedBlocks = 200;

  static double noiseFloor = 300;
  static int voice;
  static int streaming;
  static readonly ConcurrentQueue<byte[]> audio = new ConcurrentQueue<byte[]>();
  static readonly ConcurrentQueue<string> commands = new ConcurrentQueue<string>();

  // Starts reading the default mic; returns false when it cannot be opened.
  public static bool Start() {
    WAVEFORMATEX format = new WAVEFORMATEX { wFormatTag = 1, nChannels = 1, nSamplesPerSec = 16000, nAvgBytesPerSec = 32000, nBlockAlign = 2, wBitsPerSample = 16 };
    IntPtr handle;
    if (waveInOpen(out handle, WAVE_MAPPER, ref format, IntPtr.Zero, IntPtr.Zero, 0) != 0) return false;
    int size = Marshal.SizeOf(typeof(WAVEHDR));
    IntPtr[] headers = new IntPtr[8];
    for (int i = 0; i < headers.Length; i++) {
      headers[i] = Marshal.AllocHGlobal(size);
      Marshal.StructureToPtr(new WAVEHDR { lpData = Marshal.AllocHGlobal(Samples * 2), dwBufferLength = Samples * 2 }, headers[i], false);
      waveInPrepareHeader(handle, headers[i], size);
      waveInAddBuffer(handle, headers[i], size);
    }
    waveInStart(handle);
    Thread reader = new Thread(() => {
      short[] samples = new short[Samples];
      int next = 0;
      while (true) {
        WAVEHDR header = (WAVEHDR)Marshal.PtrToStructure(headers[next], typeof(WAVEHDR));
        if ((header.dwFlags & WHDR_DONE) == 0) { Thread.Sleep(5); continue; }
        int count = Math.Min(Samples, header.dwBytesRecorded / 2);
        Marshal.Copy(header.lpData, samples, 0, count);
        Hear(samples, count);
        waveInUnprepareHeader(handle, headers[next], size);
        waveInPrepareHeader(handle, headers[next], size);
        waveInAddBuffer(handle, headers[next], size);
        next = (next + 1) % headers.Length;
      }
    });
    reader.IsBackground = true;
    reader.Start();
    return true;
  }

  static void Hear(short[] samples, int count) {
    int peak = 0;
    for (int i = 0; i < count; i++) {
      int sample = Math.Abs((int)samples[i]);
      if (sample > peak) peak = sample;
    }
    if (peak >= Math.Max(MinVoicePeak, noiseFloor * FloorTimes)) Interlocked.Exchange(ref voice, 1);
    // Falls fast to quieter blocks, rises slowly with louder ones, so talking
    // does not lift it much.
    noiseFloor = peak < noiseFloor ? noiseFloor * 0.9 + peak * 0.1 : noiseFloor + (peak - noiseFloor) * 0.001;
    if (Volatile.Read(ref streaming) == 1) {
      byte[] block = new byte[count * 2];
      Buffer.BlockCopy(samples, 0, block, 0, block.Length);
      audio.Enqueue(block);
      byte[] dropped;
      while (audio.Count > MaxQueuedBlocks && audio.TryDequeue(out dropped)) { }
    }
  }

  // Whether you talked since the last call.
  public static bool TakeVoice() { return Interlocked.Exchange(ref voice, 0) == 1; }

  // Keeps the mic's audio from now (true) or drops it (false).
  public static void Stream(bool on) {
    Volatile.Write(ref streaming, on ? 1 : 0);
    if (!on) { byte[] dropped; while (audio.TryDequeue(out dropped)) { } }
  }

  // The audio kept since the last call, as base64; null when there is none.
  public static string TakeAudio() {
    MemoryStream all = new MemoryStream();
    byte[] block;
    while (audio.TryDequeue(out block)) all.Write(block, 0, block.Length);
    return all.Length == 0 ? null : Convert.ToBase64String(all.ToArray());
  }

  // Reads stdin on its own thread; its end is a quit.
  public static void ReadCommands() {
    Thread reader = new Thread(() => {
      string line;
      while ((line = Console.In.ReadLine()) != null) commands.Enqueue(line.Trim());
      commands.Enqueue("quit");
    });
    reader.IsBackground = true;
    reader.Start();
  }

  public static string TakeCommand() {
    string line;
    return commands.TryDequeue(out line) ? line : null;
  }
}
'@

function Trace($text) {
  if ($env:MASTERMIND_VOICE_LOG) { Add-Content -Path $env:MASTERMIND_VOICE_LOG -Value "$(Get-Date -Format HH:mm:ss.fff) $text" }
}

function Send($value) {
  [Console]::Out.WriteLine(($value | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

# The recognition language: the one asked for, else Spanish, else Windows' own.
# One asked for that Windows does not have is an exit (5), never another language.
function Select-Language {
  $installed = @([Windows.Media.SpeechRecognition.SpeechRecognizer]::SupportedGrammarLanguages | ForEach-Object { $_.LanguageTag })
  if ($installed.Count -eq 0) { return $null }
  if ($env:MASTERMIND_VOICE_LANG) {
    $asked = $installed | Where-Object { $_ -eq $env:MASTERMIND_VOICE_LANG.Trim() } | Select-Object -First 1
    if ($asked) { return $asked }
    Trace "MASTERMIND_VOICE_LANG '$($env:MASTERMIND_VOICE_LANG)' is not installed (installed: $($installed -join ', '))"
    exit 5
  }
  $spanish = $installed | Where-Object { $_ -like 'es*' } | Select-Object -First 1
  if ($spanish) { return $spanish }
  $system = [Windows.Media.SpeechRecognition.SpeechRecognizer]::SystemSpeechLanguage.LanguageTag
  if ($installed -contains $system) { return $system }
  return $installed[0]
}

# Windows' async operations, waited on as .NET tasks.
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() |
  Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } |
  Select-Object -First 1
function ConvertTo-Task($operation, [Type]$type) { $asTask.MakeGenericMethod($type).Invoke($null, @($operation)) }

$language = Select-Language
if (-not $language) { Trace 'no speech recognition language installed'; exit 3 }

# How the recognizer writes each word back as it hears it.
$WakeWords = @('Narsil', 'Nar sil', 'Narcil')
$ConfirmWords = @('Confirmo')
# Everyday Spanish that is neither word (narsil-pet's), with a few that sound
# near "Confirmo" or "Narsil", so talk that sounds like them lands here
# instead. Without accents.
$DecoyWords = @(
  'Brasil', 'facil', 'dificil', 'civil', 'abril', 'nariz', 'lapiz', 'nasal',
  'marcial', 'Daniel', 'Manuel', 'Gabriel', 'Raquel', 'mar', 'nada',
  'perfil', 'atril', 'barril', 'naranja', 'nacional', 'normal', 'final',
  'si', 'no', 'bueno', 'entonces', 'pero', 'ahora', 'vale', 'listo', 'claro',
  'eso', 'mira', 'oye', 'gracias', 'hola', 'ya', 'porque', 'Claude', 'archivo',
  'programa', 'mensaje', 'pregunta', 'prueba', 'error', 'vamos', 'tengo',
  'tiene', 'hacer', 'casa', 'comida', 'todo', 'algo', 'hoy', 'espera', 'dale',
  'perfecto', 'exacto', 'o sea', 'la verdad', 'no se', 'que pasa', 'como',
  'donde', 'cuando', 'a ver', 'en serio', 'mucho', 'trabajo', 'nombre',
  'persona', 'tarde', 'noche', 'dime', 'sabes', 'verdad', 'igual', 'nunca',
  'siempre', 'informo', 'conforme', 'confio', 'con firma', 'comino'
)

function New-List($words, $tag) {
  $list = New-Object 'System.Collections.Generic.List[string]'
  foreach ($word in $words) { $list.Add($word) }
  return New-Object Windows.Media.SpeechRecognition.SpeechRecognitionListConstraint ($list, $tag)
}

# A recognizer for the two words, ready to listen; null when its grammar does not compile.
function New-Recognizer {
  $made = New-Object Windows.Media.SpeechRecognition.SpeechRecognizer ([Windows.Globalization.Language]::new($language))
  # A list recognizer fits every phrase to the nearest item it knows: the decoys
  # give ordinary talk somewhere else to land; only 'wake' and 'confirm' count.
  # The constraint list reaches PowerShell as a bare COM object: add through its .NET interface.
  $add = [System.Collections.Generic.ICollection[Windows.Media.SpeechRecognition.ISpeechRecognitionConstraint]].GetMethod('Add')
  foreach ($constraint in (New-List $WakeWords 'wake'), (New-List $ConfirmWords 'confirm'), (New-List $DecoyWords 'other')) {
    $add.Invoke($made.Constraints, [object[]]@($constraint.psobject.BaseObject)) | Out-Null
  }
  $compiled = ConvertTo-Task ($made.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])
  $null = $compiled.Wait(-1)
  if ("$($compiled.Result.Status)" -ne 'Success') { Trace "grammar not compiled: $($compiled.Result.Status)"; return $null }
  $made.Timeouts.InitialSilenceTimeout = [TimeSpan]::FromSeconds(10)
  $made.Timeouts.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(500)
  $made.Timeouts.BabbleTimeout = [TimeSpan]::FromSeconds(4)
  return $made
}

# Windows cancels a listening recognizer now and then (switching apps does it),
# and the next phrase on it never ends: a new one takes its place. Too many in a
# row: exit, and listener.cjs starts the ear again.
function Reset-Recognizer($reason) {
  $script:resets++
  Trace "recognizer reset ($reason)"
  if ($script:resets -gt 5) { exit 4 }
  try { $script:recognizer.Dispose() } catch { }
  $script:recognizer = New-Recognizer
  if (-not $script:recognizer) { exit 4 }
  $script:listening = $null
}

$recognizer = New-Recognizer
if (-not $recognizer) { exit 4 }
$resets = 0
if (-not [MastermindEar]::Start()) { Trace 'no microphone'; exit 4 }
[MastermindEar]::ReadCommands()
Trace "listening ($language)"
Send @{ type = 'ready'; language = $language }

$resultType = [Windows.Media.SpeechRecognition.SpeechRecognitionResult]
$listening = $null
$listeningSince = Get-Date
$failures = 0
$lastTick = Get-Date
while ($true) {
  for ($command = [MastermindEar]::TakeCommand(); $command; $command = [MastermindEar]::TakeCommand()) {
    if ($command -eq 'quit') { exit 0 }
    elseif ($command -eq 'stream on') { [MastermindEar]::Stream($true) }
    elseif ($command -eq 'stream off') { [MastermindEar]::Stream($false) }
  }

  # A phrase lasts at most about 15 s (10 s of silence, or 4 s of talk and a pause): past 20 s it has hung.
  if ($listening -and -not $listening.IsCompleted -and ((Get-Date) - $listeningSince).TotalSeconds -gt 20) {
    Reset-Recognizer 'stuck'
  }
  if ($listening -and $listening.IsCompleted) {
    $result = $null
    if ($listening.IsFaulted) {
      $failures++
      Trace "recognizer failed: $($listening.Exception.InnerException.Message)"
      if ($failures -ge 5) { exit 4 }
    } else {
      $failures = 0
      $result = $listening.Result
      if ("$($result.Status)" -eq 'Success') { $resets = 0 }
      $tag = if ($result.Constraint) { $result.Constraint.Tag } else { '' }
      if (($tag -eq 'wake' -or $tag -eq 'confirm') -and "$($result.Confidence)" -ne 'Rejected' -and $result.Text) {
        Trace "heard $tag '$($result.Text)' ($($result.Confidence), $([math]::Round($result.RawConfidence, 2)))"
        Send @{ type = 'heard'; word = $tag; text = "$($result.Text)"; confidence = "$($result.Confidence)"; raw = [math]::Round($result.RawConfidence, 3) }
      } elseif ($result.Text) {
        Trace "not taken: list '$tag', '$($result.Text)' ($($result.Confidence))"
      }
    }
    $listening = $null
    if ($result -and "$($result.Status)" -eq 'UserCanceled') { Reset-Recognizer 'canceled by Windows' }
  }
  if (-not $listening) {
    $listening = ConvertTo-Task ($recognizer.RecognizeAsync()) $resultType
    $listeningSince = Get-Date
  }

  $data = [MastermindEar]::TakeAudio()
  if ($data) { Send @{ type = 'audio'; data = $data } }
  if (((Get-Date) - $lastTick).TotalMilliseconds -ge 200) {
    $lastTick = Get-Date
    Send @{ type = 'voice'; talking = [MastermindEar]::TakeVoice() }
  }
  Start-Sleep -Milliseconds 50
}
