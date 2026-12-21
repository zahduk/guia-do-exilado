'use strict';
// Windows' own text recognition (Windows.Media.Ocr) through the built-in PowerShell: no extra package, nothing leaves the PC.
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const TIMEOUT_MS = 20_000;
const MAX_OUTPUT = 2 * 1024 * 1024;
const MAX_LINES = 400;
const MAX_TEXT = 300;
const LANGS = new Set(['en', 'pt']);

// The image path and language go in through environment variables, never inside the command text.
const SCRIPT = String.raw`$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation${'`'}1' })[0]
function Wait-Op($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); $null = $task.Wait(15000); $task.Result }
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$file = Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($env:GDE_OCR_IMAGE)) ([Windows.Storage.StorageFile])
$stream = Wait-Op ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = $null
foreach ($l in [Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages) { if (-not $engine -and $l.LanguageTag.StartsWith($env:GDE_OCR_LANG)) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($l) } }
if (-not $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
if (-not $engine) { Write-Output '{"error":"no-engine"}'; exit 0 }
$res = Wait-Op ($engine.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$stream.Dispose()
$lines = @(foreach ($ln in $res.Lines) {
  $ws = @($ln.Words); if ($ws.Count -eq 0) { continue }
  $x1 = ($ws | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
  $y1 = ($ws | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
  $x2 = ($ws | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
  $y2 = ($ws | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
  @{ t = $ln.Text; x = [int]$x1; y = [int]$y1; w = [int]($x2 - $x1); h = [int]($y2 - $y1) }
})
ConvertTo-Json -Compress -Depth 4 @{ lang = $engine.RecognizerLanguage.LanguageTag; lines = $lines }
`;

const num = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);

// The helper's answer is checked like any outside data.
function parseOcrOutput(stdout) {
  let raw;
  try {
    raw = JSON.parse(String(stdout || '').trim());
  } catch {
    return { ok: false, error: 'bad-output', lines: [] };
  }
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'bad-output', lines: [] };
  if (raw.error) return { ok: false, error: String(raw.error).slice(0, 40), lines: [] };
  const list = Array.isArray(raw.lines) ? raw.lines : raw.lines && typeof raw.lines === 'object' ? [raw.lines] : [];
  const lines = list
    .filter((l) => l && typeof l.t === 'string' && l.t.trim())
    .slice(0, MAX_LINES)
    .map((l) => ({ t: l.t.trim().slice(0, MAX_TEXT), x: num(l.x), y: num(l.y), w: num(l.w), h: num(l.h) }));
  return { ok: true, lang: typeof raw.lang === 'string' ? raw.lang.slice(0, 12) : '', lines };
}

function powershellPath() {
  const root = process.env.SystemRoot || 'C:\\Windows';
  return path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

function runHelper(scriptFile, imageFile, lang) {
  return new Promise((resolve) => {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile];
    const env = { ...process.env, GDE_OCR_IMAGE: imageFile, GDE_OCR_LANG: lang };
    execFile(powershellPath(), args, { env, timeout: TIMEOUT_MS, windowsHide: true, maxBuffer: MAX_OUTPUT }, (err, stdout) => {
      if (err) return resolve({ ok: false, error: err.killed ? 'timeout' : 'helper-failed', lines: [] });
      resolve(parseOcrOutput(stdout));
    });
  });
}

// Scans run one at a time, so anything already in the folder was left by a killed app (game pictures).
async function clearLeftovers(root) {
  const names = await fs.promises.readdir(root).catch(() => []);
  await Promise.all(names.map((n) => fs.promises.rm(path.join(root, n), { recursive: true, force: true }).catch(() => undefined)));
}

// png = Buffer; tempDir = the app's own temp folder. Each scan gets a private folder, deleted right after reading.
async function recognize(png, lang, tempDir) {
  if (process.platform !== 'win32') return { ok: false, error: 'not-windows', lines: [] };
  if (!Buffer.isBuffer(png) || !png.length) return { ok: false, error: 'no-image', lines: [] };
  const root = path.join(String(tempDir), 'guia-do-exilado-ocr');
  await fs.promises.mkdir(root, { recursive: true });
  await clearLeftovers(root);
  const dir = await fs.promises.mkdtemp(path.join(root, 'scan-'));
  const imageFile = path.join(dir, 'screen.png');
  const scriptFile = path.join(dir, 'ocr.ps1');
  try {
    // UTF-8 with BOM: PowerShell 5.1 reads a file without it in the system code page.
    await fs.promises.writeFile(scriptFile, '\uFEFF' + SCRIPT, 'utf8');
    await fs.promises.writeFile(imageFile, png);
    return await runHelper(scriptFile, imageFile, LANGS.has(lang) ? lang : 'en');
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

module.exports = { recognize, parseOcrOutput, clearLeftovers };
