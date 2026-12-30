# Publica no canal do Telegram as melhores ofertas (desconto mínimo definido em data/catalogo.json).
# Variáveis de ambiente: TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID (ex.: @meucanal). Sem elas, o script não faz nada.
# Uso:  ./automacao/postar-telegram.ps1 [-Simular]   (Simular = só mostra as mensagens)
param([switch]$Simular, [string]$Raiz = '')
. "$PSScriptRoot\lib.ps1"

if (-not $Raiz) { $Raiz = Get-RaizProjeto }
$token = $env:TELEGRAM_BOT_TOKEN
$chat = $env:TELEGRAM_CHAT_ID
if (-not $Simular -and (-not $token -or -not $chat)) {
    Write-Log 'Telegram: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID não configurados. Nada a postar.'
    return
}

$ofertas = Read-Ofertas (Join-Path $Raiz 'data/ofertas.json')
$cfgSite = Read-JsonFile (Join-Path $Raiz 'data/config.json') ([pscustomobject]@{})
$catalogo = Read-JsonFile (Join-Path $Raiz 'data/catalogo.json') $null
$regras = Get-Prop $catalogo 'config' $null
$minimo = [int](Get-Prop $regras 'descontoMinimoTelegram' 30)
$maxPosts = [int](Get-Prop $regras 'maxPostsPorExecucao' 5)
$horasEntre = [double](Get-Prop $regras 'horasEntreReposts' 168)
$maxDia = [int](Get-Prop $regras 'maxPostsPorDia' 4)
$arqPostados = Join-Path $Raiz 'data/postados.json'
$postados = Read-JsonFile $arqPostados ([pscustomobject]@{})
$api = $(if ($env:CDH_TELEGRAM_API) { $env:CDH_TELEGRAM_API.TrimEnd('/') } else { 'https://api.telegram.org' })

$candidatas = @()
foreach ($o in $ofertas) {
    if ([bool](Get-Prop $o 'expirado' $false) -or [bool](Get-Prop $o 'exemplo' $false)) { continue }
    # só posta preço conferido há pouco (ofertas manuais): preço velho no canal engana quem segue
    if (-not [bool](Get-Prop $o 'monitorar' $false) -and (Get-HorasDesde (Get-Prop $o 'atualizadoEm' '')) -gt 48) { continue }
    $d = Get-Desconto $o
    if ($d -lt $minimo) { continue }
    $registro = $postados.PSObject.Properties[[string]$o.id]
    if ($registro -and (Get-HorasDesde $registro.Value.em) -lt $horasEntre) { continue }
    $candidatas += [pscustomobject]@{ Oferta = $o; Desconto = $d }
}
# limite por dia, espalhado em horários em que as pessoas leem (Brasília): nada de madrugada,
# 1/4 do total até o meio-dia, metade até as 18 h e o restante à noite. A rotina roda a cada 6 horas.
$agoraBr = (Get-Date).ToUniversalTime().AddHours(-3)
$hora = $(if ($env:CDH_HORA) { [int]$env:CDH_HORA } else { $agoraBr.Hour })   # CDH_HORA: só para testes
$fracao = $(if ($hora -lt 8) { 0 } elseif ($hora -lt 12) { 0.25 } elseif ($hora -lt 18) { 0.5 } else { 1 })
$hojeJa = @($postados.PSObject.Properties | Where-Object { (ConvertTo-DataUtc $_.Value.em).AddHours(-3).Date -eq $agoraBr.Date }).Count
$cota = [Math]::Max(0, [int][Math]::Ceiling($maxDia * $fracao) - $hojeJa)
$maxPosts = [Math]::Min($maxPosts, $cota)
$escolhidas = @($candidatas | Sort-Object -Property Desconto -Descending | Select-Object -First $maxPosts)
Write-Log ("Telegram: {0} candidatas com desconto >= {1}%, postando {2} (hoje já foram {3} de {4})." -f $candidatas.Count, $minimo, $escolhidas.Count, $hojeJa, $maxDia)

function Format-Mensagem($o, $d, $cfg) {
    # escapa só o necessário para o HTML do Telegram (mantém acentos legíveis)
    $e = { param($s) ([string]$s).Replace('&', '&amp;').Replace('<', '&lt;').Replace('>', '&gt;').Replace('"', '&quot;') }
    $linhas = @()
    $emoji = $(if ($d -ge 40) { [char]::ConvertFromUtf32(0x1F525) } else { [char]::ConvertFromUtf32(0x1F4DA) })
    $titulo = '{0} <b>{1}</b>' -f $emoji, (& $e $o.titulo)
    if ($o.autor) { $titulo += ' — ' + (& $e $o.autor) }
    $linhas += $titulo
    if ([double]$o.precoCapa -gt [double]$o.precoAtual) {
        $linhas += ('De {0} por <b>{1}</b> (-{2}%)' -f (Format-Brl $o.precoCapa), (Format-Brl $o.precoAtual), $d)
    } else {
        $linhas += ('Por <b>{0}</b>' -f (Format-Brl $o.precoAtual))
    }
    $aviso = [string](Get-Prop $o 'aviso' '')
    if ($aviso) { $linhas += ([char]::ConvertFromUtf32(0x26A0) + ' ' + (& $e $aviso)) }
    $linhas += ('Loja: ' + (& $e $o.loja))
    $link = Get-LinkFinal $o $cfg
    $linhas += ([char]::ConvertFromUtf32(0x1F449) + ' <a href="' + (& $e $link) + '">Ver oferta</a>')
    $linhas += ''
    $linhas += '<i>Preço sujeito a alteração na loja.</i>'
    return ($linhas -join "`n")
}

$enviadas = 0
foreach ($c in $escolhidas) {
    $o = $c.Oferta
    $texto = Format-Mensagem $o $c.Desconto $cfgSite
    if ($Simular) { Write-Host "---`n$texto"; continue }
    try {
        $json = ConvertTo-Json -InputObject @{ chat_id = $chat; text = $texto; parse_mode = 'HTML'; disable_web_page_preview = $false } -Compress
        $bytes = $script:Utf8.GetBytes($json)
        Invoke-RestMethod -Method Post -Uri ("$api/bot$token/sendMessage") -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec 30 | Out-Null
        $reg = [pscustomobject]@{ em = (Get-AgoraIso); preco = [double]$o.precoAtual }
        Set-Prop $postados ([string]$o.id) $reg
        $enviadas++
        Write-Log ("  Postado: {0} ({1}%)" -f $o.titulo, $c.Desconto)
        Start-Sleep -Seconds 2
    } catch {
        Write-Log ("  Falha ao postar '{0}': {1}" -f $o.titulo, $_.Exception.Message)
    }
}

if ($enviadas -gt 0) { Write-JsonFile $arqPostados $postados }
Write-Log ("Telegram: {0} mensagens enviadas." -f $enviadas)
