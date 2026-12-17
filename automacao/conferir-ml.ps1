param([switch]$Simular)
# Confere se a conexão com a API do Mercado Livre funciona (token + busca de livros).
# Só escreve no log o resultado (códigos e quantidades); nunca mostra chaves.
. "$PSScriptRoot\lib.ps1"
. "$PSScriptRoot\providers.ps1"

if (-not $env:ML_CLIENT_ID -or -not $env:ML_CLIENT_SECRET) { Write-Log 'Mercado Livre: chaves não configuradas.'; return }
try { $token = Get-MlToken } catch { Write-Log ('Mercado Livre: o token foi recusado (' + $_.Exception.Message + '). Confira ML_CLIENT_ID e ML_CLIENT_SECRET.'); return }
if (-not $token) { Write-Log 'Mercado Livre: não veio token.'; return }
Write-Log 'Mercado Livre: conexão OK (token recebido).'

$q = [uri]::EscapeDataString('livro duna frank herbert')
foreach ($c in @("/sites/MLB/search?q=$q&category=MLB1196&limit=5", "/products/search?status=active&site_id=MLB&q=$q&limit=5")) {
    $r = Invoke-MlGet $c $token
    $n = 0; $ex = ''
    if ($r.Status -eq 200 -and $r.Dados.results) {
        $n = @($r.Dados.results).Count
        $p = @($r.Dados.results)[0]
        $ex = ' | ex.: ' + ([string](Get-Prop $p 'title' (Get-Prop $p 'name' ''))) + ' ' + ([string](Get-Prop $p 'price' ''))
    }
    Write-Log ('Mercado Livre: GET ' + ($c -split '\?')[0] + ' -> HTTP ' + $r.Status + ', ' + $n + ' resultados' + $ex)
}
