# Servidor local simples (sem instalar nada, sem precisar de permissão de administrador): serve o site em http://localhost:8080
# Uso:  ./automacao/servir-local.ps1 [-Porta 8080] [-Abrir admin.html] [-NaoAbrir]
param([int]$Porta = 8080, [string]$Abrir = 'index.html', [switch]$NaoAbrir)

$raiz = (Split-Path -Parent $PSScriptRoot).TrimEnd('\', '/')
$tipos = @{
    '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
    '.json' = 'application/json; charset=utf-8'; '.svg' = 'image/svg+xml'; '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'
    '.png' = 'image/png'; '.webp' = 'image/webp'; '.ico' = 'image/x-icon'; '.xml' = 'application/xml; charset=utf-8'
    '.txt' = 'text/plain; charset=utf-8'; '.webmanifest' = 'application/manifest+json; charset=utf-8'
}
$bloqueados = @('automacao', '.github', '.git')
$ascii = [System.Text.Encoding]::ASCII
$utf8 = New-Object System.Text.UTF8Encoding($false)

$ouvinte = $null
foreach ($p in $Porta..($Porta + 15)) {
    $tentativa = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
    try { $tentativa.Start(); $ouvinte = $tentativa; $Porta = $p; break } catch { try { $tentativa.Stop() } catch { } }
}
if (-not $ouvinte) { Write-Host 'Não foi possível iniciar o servidor local (portas ocupadas).'; exit 1 }

Write-Host "Servidor local rodando em http://localhost:$Porta/"
Write-Host 'Deixe esta janela aberta enquanto usa o site ou o painel. Feche-a para parar.'
if (-not $NaoAbrir -and $Abrir) { Start-Process "http://localhost:$Porta/$Abrir" }

try {
    while ($true) {
        $cliente = $ouvinte.AcceptTcpClient()
        try {
            # ignora conexões vazias de pré-conexão do navegador sem travar a fila
            if (-not $cliente.Client.Poll(600000, [System.Net.Sockets.SelectMode]::SelectRead) -or $cliente.Available -eq 0) { continue }
            $cliente.ReceiveTimeout = 2000
            $cliente.SendTimeout = 5000
            $stream = $cliente.GetStream()
            $leitor = New-Object System.IO.StreamReader($stream, $ascii, $false, 1024, $true)
            $primeiraLinha = $leitor.ReadLine()
            if (-not $primeiraLinha) { continue }
            while ($true) {
                $cab = $leitor.ReadLine()
                if ($null -eq $cab -or $cab -eq '') { break }
            }
            $partes = $primeiraLinha -split ' '
            $metodo = $partes[0]
            $alvoBruto = $(if ($partes.Count -ge 2) { $partes[1] } else { '/' })
            $caminhoUrl = ($alvoBruto -split '\?')[0]
            $rel = [Uri]::UnescapeDataString($caminhoUrl).TrimStart('/')
            if (-not $rel) { $rel = 'index.html' }

            $arq = [System.IO.Path]::GetFullPath((Join-Path $raiz $rel))
            $abaixoRaiz = $arq.StartsWith($raiz + [System.IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)
            $primeiraPasta = $(if ($abaixoRaiz) { ($arq.Substring($raiz.Length).TrimStart('\', '/') -split '[\\/]')[0] } else { '' })
            $permitido = $abaixoRaiz -and ($bloqueados -notcontains $primeiraPasta.ToLowerInvariant()) -and (Test-Path -LiteralPath $arq -PathType Leaf)

            if ($metodo -ne 'GET' -and $metodo -ne 'HEAD') {
                $corpo = $utf8.GetBytes('405 - método não permitido')
                $cabResp = "HTTP/1.1 405 Method Not Allowed`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($corpo.Length)`r`nConnection: close`r`n`r`n"
                $bCab = $ascii.GetBytes($cabResp)
                $stream.Write($bCab, 0, $bCab.Length)
                $stream.Write($corpo, 0, $corpo.Length)
            } elseif ($permitido) {
                $corpo = [System.IO.File]::ReadAllBytes($arq)
                $ext = [System.IO.Path]::GetExtension($arq).ToLowerInvariant()
                $ct = $(if ($tipos.ContainsKey($ext)) { $tipos[$ext] } else { 'application/octet-stream' })
                $cabResp = "HTTP/1.1 200 OK`r`nContent-Type: $ct`r`nCache-Control: no-store`r`nContent-Length: $($corpo.Length)`r`nConnection: close`r`n`r`n"
                $bCab = $ascii.GetBytes($cabResp)
                $stream.Write($bCab, 0, $bCab.Length)
                if ($metodo -ne 'HEAD') { $stream.Write($corpo, 0, $corpo.Length) }
            } else {
                $corpo = $utf8.GetBytes('404 - não encontrado')
                $cabResp = "HTTP/1.1 404 Not Found`r`nContent-Type: text/plain; charset=utf-8`r`nContent-Length: $($corpo.Length)`r`nConnection: close`r`n`r`n"
                $bCab = $ascii.GetBytes($cabResp)
                $stream.Write($bCab, 0, $bCab.Length)
                if ($metodo -ne 'HEAD') { $stream.Write($corpo, 0, $corpo.Length) }
            }
            $stream.Flush()
        } catch { } finally {
            try { $cliente.Close() } catch { }
        }
    }
} finally {
    try { $ouvinte.Stop() } catch { }
}
