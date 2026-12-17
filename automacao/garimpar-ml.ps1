# Robô garimpeiro do Mercado Livre.
# Procura no catálogo do ML cada livro de data/lista-garimpo.json, pega o menor preço de livro NOVO
# e grava em data/garimpo.json os que estão com desconto. O painel mostra essa lista para você aprovar.
# Uso:  ./automacao/garimpar-ml.ps1 [-Simular]
param([switch]$Simular, [int]$PorLivro = 3)
. "$PSScriptRoot\lib.ps1"
. "$PSScriptRoot\providers.ps1"

$raiz = Split-Path $PSScriptRoot -Parent
$lista = Read-JsonFile (Join-Path $raiz 'data/lista-garimpo.json') $null
if (-not $lista) { Write-Log 'Garimpo: data/lista-garimpo.json não encontrado.'; return }
try { $token = Get-MlToken } catch { $token = $null }
if (-not $token) { Write-Log 'Garimpo: sem token do Mercado Livre (confira ML_CLIENT_ID/ML_CLIENT_SECRET).'; return }

function Attr($p, [string]$id) {
    foreach ($a in @(Get-Prop $p 'attributes' @())) { if ($a -and $a.id -eq $id) { return [string](Get-Prop $a 'value_name' '') } }
    return ''
}

# chamada com calma: o ML limita a quantidade de pedidos por segundo (erro 429)
function MlGetCalmo([string]$caminho) {
    for ($t = 1; $t -le 4; $t++) {
        Start-Sleep -Milliseconds 700
        try { return (Invoke-MlGet $caminho $token) }
        catch {
            $code = 0; try { $code = [int]$_.Exception.Response.StatusCode } catch { }
            if ($code -ne 429 -and $code -lt 500) { return @{ Status = $code; Dados = $null } }
            Start-Sleep -Seconds (5 * $t)
        }
    }
    return @{ Status = 429; Dados = $null }
}

$achados = New-Object System.Collections.ArrayList
$status = @{}
foreach ($l in @($lista.livros)) {
    $q = [uri]::EscapeDataString(($l.titulo + ' ' + $l.autor).Trim())
    $busca = MlGetCalmo "/products/search?status=active&site_id=MLB&q=$q&limit=8"
    $status['busca ' + $busca.Status] = 1 + [int]$status['busca ' + $busca.Status]
    if ($busca.Status -ne 200) { continue }
    $prods = @(@(Get-Prop $busca.Dados 'results' @()) | Where-Object { $_ -and ((Get-Prop $_ 'domain_id' 'MLB-BOOKS') -match 'BOOK') } | Select-Object -First $PorLivro)
    foreach ($p in $prods) {
        $r = MlGetCalmo ('/products/' + $p.id + '/items')
        $status['itens ' + $r.Status] = 1 + [int]$status['itens ' + $r.Status]
        $ofertas = @()
        if ($r.Status -eq 200) {
            $ofertas = @(@(Get-Prop $r.Dados 'results' @()) | Where-Object { $_ -and [double](Get-Prop $_ 'price' 0) -gt 0 -and (Get-Prop $_ 'condition' 'new') -eq 'new' })
        } else {
            # sem acesso à lista de vendedores: usa o vencedor da "caixa de compra" do próprio produto
            $d = MlGetCalmo ('/products/' + $p.id)
            $status['produto ' + $d.Status] = 1 + [int]$status['produto ' + $d.Status]
            $bb = $null; if ($d.Status -eq 200) { $bb = Get-Prop $d.Dados 'buy_box_winner' $null }
            if ($bb -and [double](Get-Prop $bb 'price' 0) -gt 0) { $ofertas = @($bb); $status['com caixa de compra'] = 1 + [int]$status['com caixa de compra'] }
            if ($d.Status -eq 200 -and -not $script:mostrouExemplo) { $script:mostrouExemplo = $true; Write-Log ('  exemplo de produto: campos = ' + (($d.Dados.PSObject.Properties.Name) -join ', ')); if ($bb) { Write-Log ('  buy_box_winner = ' + (($bb.PSObject.Properties | ForEach-Object { $_.Name + '=' + $_.Value }) -join '; ').Substring(0, [math]::Min(600, (($bb.PSObject.Properties | ForEach-Object { $_.Name + '=' + $_.Value }) -join '; ').Length))) } }
        }
        if ($ofertas.Count -eq 0) { continue }
        $melhor = $ofertas | Sort-Object { [double]$_.price } | Select-Object -First 1
        $preco = [double]$melhor.price
        $original = [double](Get-Prop $melhor 'original_price' 0)
        # sem "preço de" no anúncio: usa o maior preço entre os vendedores do mesmo livro como referência
        $maior = ($ofertas | ForEach-Object { [double]$_.price } | Measure-Object -Maximum).Maximum
        $ref = $(if ($original -gt $preco) { $original } elseif ($maior -gt $preco * 1.15) { $maior } else { 0 })
        $desc = $(if ($ref -gt 0) { [math]::Round((1 - $preco / $ref) * 100) } else { 0 })
        $fotos = @(Get-Prop $p 'pictures' @())
        $capa = $(if ($fotos.Count -gt 0) { [string](Get-Prop $fotos[0] 'url' '') } else { '' })
        $frete = $false; try { $frete = [bool]$melhor.shipping.free_shipping } catch { }
        [void]$achados.Add([pscustomobject]@{
            produto   = [string]$p.id
            buscado   = $l.titulo
            titulo    = [string](Get-Prop $p 'name' $l.titulo)
            autor     = $(if (Attr $p 'AUTHOR') { Attr $p 'AUTHOR' } else { $l.autor })
            editora   = Attr $p 'PUBLISHER'
            isbn      = ((Attr $p 'GTIN') -split '[,\s]')[0]
            capa      = $capa
            link      = 'https://www.mercadolivre.com.br/p/' + $p.id
            item      = [string](Get-Prop $melhor 'item_id' '')
            preco     = $preco
            precoRef  = $ref
            refTipo   = $(if ($original -gt $preco) { 'preço de' } elseif ($ref -gt 0) { 'maior preço entre vendedores' } else { '' })
            desconto  = $desc
            vendedores = $ofertas.Count
            freteGratis = $frete
        })
    }
}
Write-Log ('Garimpo: chamadas -> ' + (($status.GetEnumerator() | Sort-Object Name | ForEach-Object { $_.Name + ': ' + $_.Value }) -join ', '))
$ordenados = @($achados | Sort-Object -Property @{ Expression = 'desconto'; Descending = $true }, @{ Expression = 'preco'; Descending = $false })
$comDesc = @($ordenados | Where-Object { $_.desconto -ge 20 }).Count
Write-Log ("Garimpo: {0} livros procurados, {1} edições com preço, {2} com 20% ou mais de desconto." -f @($lista.livros).Count, $ordenados.Count, $comDesc)
foreach ($a in ($ordenados | Select-Object -First 8)) { Write-Log ("  {0}% R$ {1} {2}" -f $a.desconto, $a.preco, $a.titulo) }
if ($Simular) { return }
Write-JsonFile (Join-Path $raiz 'data/garimpo.json') ([pscustomobject]@{ atualizadoEm = (Get-Date).ToUniversalTime().ToString('o'); itens = $ordenados })
