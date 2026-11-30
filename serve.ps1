param(
  [int]$Port = 8123,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")

try {
  $listener.Start()
} catch {
  Write-Host ""
  Write-Host "Не удалось запустить сервер на порту $Port." -ForegroundColor Red
  Write-Host "Возможно, порт уже занят. Попробуй другой: .\serve.ps1 -Port 8080"
  Write-Host ""
  exit 1
}

$mime = @{
  '.html'  = 'text/html; charset=utf-8'
  '.css'   = 'text/css; charset=utf-8'
  '.js'    = 'text/javascript; charset=utf-8'
  '.json'  = 'application/json; charset=utf-8'
  '.png'   = 'image/png'
  '.jpg'   = 'image/jpeg'
  '.jpeg'  = 'image/jpeg'
  '.webp'  = 'image/webp'
  '.svg'   = 'image/svg+xml'
  '.ico'   = 'image/x-icon'
  '.woff2' = 'font/woff2'
  '.txt'   = 'text/plain; charset=utf-8'
  '.md'    = 'text/plain; charset=utf-8'
}

$url = "http://localhost:$Port/"
Write-Host ""
Write-Host "  FROM THE BUNKER - локальный сервер" -ForegroundColor Green
Write-Host "  $url"
Write-Host "  Папка: $root"
Write-Host "  Остановить: Ctrl+C"
Write-Host ""

if (-not $NoBrowser) {
  Start-Process $url
}

while ($listener.IsListening) {
  try {
    $ctx = $listener.GetContext()
    $request = $ctx.Request
    $response = $ctx.Response

    if ($request.HttpMethod -ne 'GET' -and $request.HttpMethod -ne 'HEAD') {
      $response.StatusCode = 405
      $response.Close()
      continue
    }

    $path = $request.Url.LocalPath
    if ($path -eq '/') { $path = '/index.html' }

    $rel = [Uri]::UnescapeDataString($path).TrimStart('/') -replace '/', '\'
    $file = [System.IO.Path]::GetFullPath((Join-Path $root $rel))
    $rootFull = [System.IO.Path]::GetFullPath($root).TrimEnd('\') + '\'

    if (-not $file.StartsWith($rootFull, [System.StringComparison]::OrdinalIgnoreCase)) {
      $response.StatusCode = 403
      $response.Close()
      continue
    }

    if (Test-Path -LiteralPath $file -PathType Leaf) {
      $bytes = [System.IO.File]::ReadAllBytes($file)
      $ext = [System.IO.Path]::GetExtension($file).ToLowerInvariant()
      if ($mime.ContainsKey($ext)) { $response.ContentType = $mime[$ext] }
      $response.Headers.Add('Cache-Control', 'no-store')
      $response.ContentLength64 = $bytes.Length
      if ($request.HttpMethod -eq 'GET') {
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
      }
    } else {
      $response.StatusCode = 404
      $response.ContentType = 'text/plain; charset=utf-8'
      $msg = [System.Text.Encoding]::UTF8.GetBytes('404 - файл не найден')
      $response.OutputStream.Write($msg, 0, $msg.Length)
    }

    $response.Close()
  } catch {
    if ($listener.IsListening) {
      Write-Host "Ошибка запроса: $($_.Exception.Message)" -ForegroundColor DarkYellow
    }
  }
}
