# Envia todos os arquivos do projeto para o GitHub em um único commit (sem precisar instalar o Git).
# Uso: dê dois cliques em enviar-projeto-github.bat (ou rode ./automacao/enviar-github.ps1 -Repo "usuario/nome" -Token "github_pat_...")
param(
    [string]$Repo = '',
    [string]$Branch = 'main',
    [string]$Token = '',
    [string]$ApiBase = 'https://api.github.com'
)
. "$PSScriptRoot\lib.ps1"

$raiz = (Get-RaizProjeto).TrimEnd('\', '/')
$cfgArq = Join-Path $raiz 'data/config.json'
$cfg = Read-JsonFile $cfgArq ([pscustomobject]@{})

if (-not $Repo) {
    $sug = [string](Get-Prop $cfg 'githubRepo' '')
    $promptRepo = $(if ($sug) { "Repositório no GitHub (usuario/nome) [$sug]" } else { 'Repositório no GitHub (ex.: seu-usuario/colecionador-de-historias)' })
    $digitado = Read-Host $promptRepo
    $Repo = $(if ($digitado.Trim()) { $digitado.Trim() } else { $sug })
}
if ($Repo -notmatch '^[\w.-]+/[\w.-]+$') {
    Write-Host 'ERRO: Informe o repositório no formato usuario/nome.' -ForegroundColor Red
    exit 1
}

if (-not $Token) {
    $Token = (Read-Host 'Cole o Token do GitHub (com permissões Contents e Workflows)').Trim()
}
if (-not $Token) {
    Write-Host 'ERRO: O token é obrigatório.' -ForegroundColor Red
    exit 1
}

$ApiBase = $ApiBase.TrimEnd('/')
$headers = @{
    'Accept'               = 'application/vnd.github+json'
    'Authorization'        = "Bearer $Token"
    'X-GitHub-Api-Version' = '2022-11-28'
    'User-Agent'           = 'ColecionadorDeHistorias-Deploy'
}

function Invoke-Gh([string]$Metodo, [string]$Caminho, $Corpo = $null) {
    $uri = "$ApiBase/repos/$Repo$Caminho"
    for ($tent = 1; $tent -le 4; $tent++) {
        try {
            if ($null -ne $Corpo) {
                $json = ConvertTo-Json -InputObject $Corpo -Depth 10 -Compress
                $bytes = $script:Utf8.GetBytes($json)
                return Invoke-RestMethod -Method $Metodo -Uri $uri -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $bytes -DisableKeepAlive -TimeoutSec 60
            }
            return Invoke-RestMethod -Method $Metodo -Uri $uri -Headers $headers -DisableKeepAlive -TimeoutSec 60
        } catch {
            $code = 0
            $detalhe = ''
            if ($_.Exception.Response) {
                try { $code = [int]$_.Exception.Response.StatusCode } catch { }
                try {
                    $sr = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                    $detalhe = $sr.ReadToEnd()
                } catch { }
            }
            # reconecta automaticamente em falhas transitórias de rede/keep-alive ou 5xx
            if (($code -eq 0 -or $code -ge 500) -and $tent -lt 4) {
                Start-Sleep -Milliseconds (600 * $tent)
                continue
            }
            throw ("Erro em $Metodo ${Caminho} (HTTP $code): $($_.Exception.Message) $detalhe")
        }
    }
}

# Coleta todos os arquivos do projeto que devem ir para o repositório
$ignorarPastas = @('.git', 'node_modules', '_site')
$ignorarArquivos = @('.env', '.env.local', 'Thumbs.db', '.DS_Store')
$arquivos = Get-ChildItem -LiteralPath $raiz -Recurse -File -Force | Where-Object {
    $rel = $_.FullName.Substring($raiz.Length).TrimStart('\', '/')
    $partes = $rel -split '[\\/]'
    $pastaBloq = $false
    if ($partes.Count -gt 1) {
        foreach ($p in $partes[0..($partes.Count - 2)]) {
            if ($ignorarPastas -contains $p) { $pastaBloq = $true; break }
        }
    }
    (-not $pastaBloq) -and ($ignorarArquivos -notcontains $_.Name) -and ($_.Name -notlike '*.log') -and ($_.Name -notlike '_teste*')
}

Write-Log ("Preparando envio de {0} arquivos para {1} ({2})..." -f $arquivos.Count, $Repo, $Branch)

# Verifica se o repositório já tem o commit inicial (README)
$refAtual = $null
try {
    $refAtual = Invoke-Gh 'GET' "/git/refs/heads/$Branch"
} catch {
    Write-Host ''
    Write-Host "Não encontrei o branch '$Branch' em $Repo." -ForegroundColor Yellow
    Write-Host 'Ao criar o repositório no GitHub, marque a opção "Add a README file" (ou crie um arquivo qualquer lá) e tente novamente.' -ForegroundColor Yellow
    exit 1
}

$shaCommitPai = $refAtual.object.sha
$commitPai = Invoke-Gh 'GET' "/git/commits/$shaCommitPai"
$shaTreeBase = $commitPai.tree.sha

$itensTree = @()
$i = 0
foreach ($arq in $arquivos) {
    $i++
    $relUnix = ($arq.FullName.Substring($raiz.Length).TrimStart('\', '/')) -replace '\\', '/'
    Write-Log ("  [{0}/{1}] Enviando {2}" -f $i, $arquivos.Count, $relUnix)
    $bytes = [System.IO.File]::ReadAllBytes($arq.FullName)
    $b64 = [Convert]::ToBase64String($bytes)
    $blob = Invoke-Gh 'POST' '/git/blobs' @{ content = $b64; encoding = 'base64' }
    $itensTree += @{
        path = $relUnix
        mode = '100644'
        type = 'blob'
        sha  = $blob.sha
    }
}

Write-Log 'Criando pacote único (commit) no GitHub...'
$novaTree = Invoke-Gh 'POST' '/git/trees' @{ base_tree = $shaTreeBase; tree = $itensTree }
$novoCommit = Invoke-Gh 'POST' '/git/commits' @{
    message = 'Publicação completa do projeto Colecionador de Histórias'
    tree    = $novaTree.sha
    parents = @($shaCommitPai)
}
Invoke-Gh 'PATCH' "/git/refs/heads/$Branch" @{ sha = $novoCommit.sha; force = $false } | Out-Null

# Salva o nome do repositório em data/config.json local para já aparecer preenchido no painel
Set-Prop $cfg 'githubRepo' $Repo
Set-Prop $cfg 'githubBranch' $Branch
Write-JsonFile $cfgArq $cfg

Write-Host ''
Write-Host 'SUCESSO! Todos os arquivos foram enviados ao GitHub.' -ForegroundColor Green
Write-Host "Abra https://github.com/$Repo/actions para acompanhar a publicação (leva de 1 a 3 minutos)." -ForegroundColor Green
