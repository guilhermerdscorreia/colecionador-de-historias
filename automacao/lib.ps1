# Funções compartilhadas pelos scripts de automação (PowerShell 5.1 ou 7+).
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }
$script:Utf8 = New-Object System.Text.UTF8Encoding($false)
$script:Inv = [Globalization.CultureInfo]::InvariantCulture

function Get-RaizProjeto { return (Split-Path -Parent $PSScriptRoot) }

function Write-Log([string]$msg) {
    Write-Host ('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $msg)
}

function Read-JsonFile([string]$path, $padrao) {
    if (-not (Test-Path -LiteralPath $path)) { return $padrao }
    $t = [System.IO.File]::ReadAllText($path, $script:Utf8)
    if ([string]::IsNullOrWhiteSpace($t)) { return $padrao }
    return (ConvertFrom-Json -InputObject $t)
}

function Write-JsonFile([string]$path, $obj) {
    $json = ConvertTo-Json -InputObject $obj -Depth 10
    [System.IO.File]::WriteAllText($path, ($json + "`n"), $script:Utf8)
}

function Get-Prop($o, [string]$nome, $padrao) {
    if ($null -ne $o -and $o.PSObject.Properties[$nome] -and $null -ne $o.$nome) { return $o.$nome }
    return $padrao
}

function Set-Prop($o, [string]$nome, $valor) {
    if ($o.PSObject.Properties[$nome]) { $o.$nome = $valor }
    else { Add-Member -InputObject $o -NotePropertyName $nome -NotePropertyValue $valor }
}

# ---------- datas ----------
function ConvertTo-IsoString($v) {
    if ($v -is [datetime]) { return $v.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", $script:Inv) }
    return [string]$v
}

function Get-AgoraIso { return (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss.fffZ", $script:Inv) }

function ConvertTo-DataUtc($v) {
    if ($v -is [datetime]) { return $v.ToUniversalTime() }
    try {
        $estilo = [Globalization.DateTimeStyles]::AdjustToUniversal -bor [Globalization.DateTimeStyles]::AssumeUniversal
        return [datetime]::Parse([string]$v, $script:Inv, $estilo)
    } catch { return [datetime]::MinValue }
}

function Get-HorasDesde($iso) {
    return ((Get-Date).ToUniversalTime() - (ConvertTo-DataUtc $iso)).TotalHours
}

# Evita que o PowerShell 7 transforme as datas em objetos ao ler o JSON.
function Read-Ofertas([string]$path) {
    $lista = @(Read-JsonFile $path @())
    foreach ($o in $lista) {
        if ($o.PSObject.Properties['atualizadoEm']) { $o.atualizadoEm = ConvertTo-IsoString $o.atualizadoEm }
    }
    return , $lista
}

# ---------- números e textos ----------
function Format-Brl([double]$v) {
    $s = [string]::Format($script:Inv, '{0:N2}', $v)   # 1,234.56
    $s = $s.Replace(',', '#').Replace('.', ',').Replace('#', '.')
    return 'R$ ' + $s
}

function Get-Desconto($o) {
    $capa = [double](Get-Prop $o 'precoCapa' 0)
    $atual = [double](Get-Prop $o 'precoAtual' 0)
    if ($capa -gt $atual -and $capa -gt 0) { return [int][math]::Round((1 - $atual / $capa) * 100) }
    return 0
}

# ---------- links de afiliado (espelha js/common.js) ----------
function Set-QueryParam([Uri]$uri, [string]$chave, [string]$valor) {
    $base = $uri.GetLeftPart([UriPartial]::Path)
    $pares = New-Object System.Collections.Specialized.OrderedDictionary
    foreach ($p in $uri.Query.TrimStart('?').Split([string[]]@('&'), [StringSplitOptions]::RemoveEmptyEntries)) {
        $kv = $p.Split([char[]]@('='), 2)
        $pares[$kv[0]] = $(if ($kv.Count -gt 1) { $kv[1] } else { '' })
    }
    $pares[$chave] = [Uri]::EscapeDataString($valor)
    $partes = @()
    foreach ($k in $pares.Keys) { $partes += ($k + '=' + $pares[$k]) }
    return ($base + '?' + ($partes -join '&'))
}

function Get-LinkBusca($o) {
    $isbn = [string](Get-Prop $o 'isbn' '')
    $titulo = [string](Get-Prop $o 'titulo' '')
    $termo = $(if ($isbn) { $isbn } else { $titulo })
    $loja = [string](Get-Prop $o 'loja' 'Amazon')
    if ($loja -eq 'Mercado Livre') { return 'https://lista.mercadolivre.com.br/' + [Uri]::EscapeDataString(($termo -replace '\s+', '-')) }
    if ($loja -eq 'Shopee') { return 'https://shopee.com.br/search?keyword=' + [Uri]::EscapeDataString($termo) }
    $asin = [string](Get-Prop $o 'asin' '')
    if ($asin) { return 'https://www.amazon.com.br/dp/' + [Uri]::EscapeDataString($asin) }
    return 'https://www.amazon.com.br/s?k=' + [Uri]::EscapeDataString($termo)
}

function Get-LinkFinal($o, $cfg) {
    $link = [string](Get-Prop $o 'link' '')
    if (-not $link) { $link = Get-LinkBusca $o }
    try { $uri = [Uri]$link } catch { return $link }
    $loja = [string](Get-Prop $o 'loja' '')
    $tag = [string](Get-Prop $cfg 'tagAmazon' '')
    if ($loja -eq 'Amazon' -and $tag -and $uri.Host -match 'amazon\.com\.br$') {
        return (Set-QueryParam $uri 'tag' $tag)
    }
    $tool = [string](Get-Prop $cfg 'mlMattTool' '')
    if ($loja -eq 'Mercado Livre' -and $tool -and $uri.Host -match 'mercadolivre\.com\.br$') {
        $novo = Set-QueryParam $uri 'matt_tool' $tool
        $word = [string](Get-Prop $cfg 'mlMattWord' '')
        if ($word) { $novo = Set-QueryParam ([Uri]$novo) 'matt_word' $word }
        return $novo
    }
    return $link
}
