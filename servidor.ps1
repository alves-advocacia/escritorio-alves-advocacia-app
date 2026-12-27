# Mostra o sistema em http://localhost:8080, visivel so neste computador.
param([int]$Porta = 8080, [switch]$SemNavegador)
$raiz = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$tipos = @{ '.html'='text/html; charset=utf-8'; '.js'='text/javascript; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.svg'='image/svg+xml'; '.ttf'='font/ttf' }
$s = New-Object Net.HttpListener
$s.Prefixes.Add("http://localhost:$Porta/")
try { $s.Start() } catch {
  Write-Host "O sistema ja parece estar aberto em http://localhost:$Porta"
  if (-not $SemNavegador) { Start-Process "http://localhost:$Porta/" }
  return
}
Write-Host "Sistema aberto em http://localhost:$Porta  (feche esta janela para desligar)"
if (-not $SemNavegador) { Start-Process "http://localhost:$Porta/" }
while ($s.IsListening) {
  $c = $s.GetContext()
  try {
    $p = [Uri]::UnescapeDataString($c.Request.Url.AbsolutePath).TrimStart('/')
    if ($p -eq '' -or $p.EndsWith('/')) { $p += 'index.html' }
    $f = [IO.Path]::GetFullPath((Join-Path $raiz $p))
    $tipo = $tipos[[IO.Path]::GetExtension($f).ToLower()]
    if ($tipo -and $f.StartsWith($raiz) -and (Test-Path -LiteralPath $f -PathType Leaf)) {
      $b = [IO.File]::ReadAllBytes($f)
      $c.Response.ContentType = $tipo
      $c.Response.Headers.Add('Cache-Control', 'no-store')
      $c.Response.OutputStream.Write($b, 0, $b.Length)
    } else { $c.Response.StatusCode = 404 }
  } catch { Write-Host $_ } finally { try { $c.Response.Close() } catch {} }
}
