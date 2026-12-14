# Fontes de preço. Cada função devolve um objeto { Preco; PrecoCapa; Disponivel } ou $null (sem dados / não configurada).
# Lança exceção em caso de erro de rede; quem chama decide o que fazer.

$script:MlToken = $null
# Endereço da API (os testes trocam por um servidor falso via CDH_ML_API)
$script:MlApi = $(if ($env:CDH_ML_API) { $env:CDH_ML_API.TrimEnd('/') } else { 'https://api.mercadolibre.com' })

# --- TESTES: lê preços de um arquivo JSON { "<id da oferta>": { "preco": 10, "precoCapa": 20, "disponivel": true } } ---
function Get-PrecoMock($o) {
    $arq = $env:CDH_MOCK_PRECOS
    if (-not $arq -or -not (Test-Path -LiteralPath $arq)) { return $null }
    $mapa = Read-JsonFile $arq $null
    $item = $mapa.PSObject.Properties[$o.id]
    if (-not $item) { return $null }
    $v = $item.Value
    return [pscustomobject]@{
        Preco      = [double]$v.preco
        PrecoCapa  = [double](Get-Prop $v 'precoCapa' 0)
        Disponivel = [bool](Get-Prop $v 'disponivel' $true)
    }
}

# --- MERCADO LIVRE (API oficial, exige app registrado em developers.mercadolivre.com.br) ---
# Variáveis de ambiente: ML_CLIENT_ID, ML_CLIENT_SECRET. A oferta precisa ter "idLoja" (ex.: MLB123456789).
function Get-MlToken {
    if ($script:MlToken) { return $script:MlToken }
    if (-not $env:ML_CLIENT_ID -or -not $env:ML_CLIENT_SECRET) { return $null }
    $corpo = @{ grant_type = 'client_credentials'; client_id = $env:ML_CLIENT_ID; client_secret = $env:ML_CLIENT_SECRET }
    $r = Invoke-RestMethod -Method Post -Uri ($script:MlApi + '/oauth/token') -Body $corpo `
        -ContentType 'application/x-www-form-urlencoded' -TimeoutSec 30
    $script:MlToken = $r.access_token
    return $script:MlToken
}

# Faz um GET na API do Mercado Livre. Devolve @{ Status = <código HTTP>; Dados = <resposta> } sem lançar erro em 403/404.
function Invoke-MlGet([string]$caminho, [string]$token) {
    try {
        $r = Invoke-RestMethod -Uri ($script:MlApi + $caminho) `
            -Headers @{ Authorization = ('Bearer ' + $token) } -TimeoutSec 30
        return @{ Status = 200; Dados = $r }
    } catch {
        $code = 0
        try { $code = [int]$_.Exception.Response.StatusCode } catch { }
        if ($code -eq 401 -or $code -eq 403 -or $code -eq 404) { return @{ Status = $code; Dados = $null } }
        throw
    }
}

# Descobre os IDs a partir do campo "ID do anúncio" e do link da oferta.
#  - Anúncio (item): MLB1234567890, MLB-1234567890 ou link produto.mercadolivre.com.br/MLB-1234567890-...
#  - Produto de catálogo: link www.mercadolivre.com.br/.../p/MLB12345678 (o anúncio escolhido vem em ?item_id= ou ?wid=)
function Get-MlIds($o) {
    $ids = @{ Item = ''; Produto = '' }
    $campo = ([string](Get-Prop $o 'idLoja' '')).Trim().ToUpper() -replace '[\s-]', ''
    $link = [string](Get-Prop $o 'link' '')
    if ($link -match '/p/(MLB\d+)') { $ids.Produto = $Matches[1].ToUpper() }
    if ($link -match '[?&](?:item_id|wid)=(MLB-?\d+)') { $ids.Item = ($Matches[1].ToUpper() -replace '-', '') }
    elseif (-not $ids.Produto -and $link -match '/(MLB-?\d{6,})') { $ids.Item = ($Matches[1].ToUpper() -replace '-', '') }
    if ($campo -match '^MLB\d+$') {
        if ($link -match '/p/' + $campo) { $ids.Produto = $campo } else { $ids.Item = $campo }
    }
    return $ids
}

function ConvertTo-PrecoMl($preco, $original, [bool]$disponivel) {
    return [pscustomobject]@{
        Preco      = [double]$preco
        PrecoCapa  = $(if ($null -ne $original) { [double]$original } else { 0 })
        Disponivel = $disponivel
    }
}

# Preço pelo catálogo: /products/{id}/items lista os anúncios ativos do produto, com preço.
# Usa o anúncio indicado (se houver e estiver na lista); senão, o menor preço.
function Get-PrecoMlCatalogo([string]$produto, [string]$item, [string]$token, [string]$titulo) {
    $r = Invoke-MlGet ('/products/' + $produto + '/items') $token
    if ($r.Status -eq 404) {
        # produto sem nenhum anúncio ativo
        Write-Log "  Mercado Livre: '$titulo' sem anúncios ativos no catálogo ($produto)."
        return (ConvertTo-PrecoMl 0 $null $false)
    }
    if ($r.Status -ne 200) { Write-Log "  Mercado Livre: acesso negado ao catálogo $produto (HTTP $($r.Status))."; return $null }
    $lista = @(@(Get-Prop $r.Dados 'results' @()) | Where-Object { $null -ne $_ -and [double](Get-Prop $_ 'price' 0) -gt 0 })
    if ($lista.Count -eq 0) { return (ConvertTo-PrecoMl 0 $null $false) }
    $escolhido = $null
    if ($item) { $escolhido = $lista | Where-Object { [string](Get-Prop $_ 'item_id' (Get-Prop $_ 'id' '')) -eq $item } | Select-Object -First 1 }
    if (-not $escolhido) { $escolhido = $lista | Sort-Object { [double]$_.price } | Select-Object -First 1 }
    return (ConvertTo-PrecoMl $escolhido.price (Get-Prop $escolhido 'original_price' $null) $true)
}

function Get-PrecoMercadoLivre($o) {
    $ids = Get-MlIds $o
    if (-not $ids.Item -and -not $ids.Produto) {
        Write-Log "  Mercado Livre: '$($o.titulo)' sem ID do anúncio nem link de catálogo (/p/MLB...). Ignorado."
        return $null
    }
    $token = Get-MlToken
    if (-not $token) { Write-Log '  Mercado Livre: ML_CLIENT_ID/ML_CLIENT_SECRET não configurados. Ignorado.'; return $null }

    # 1) Link de catálogo: é o caminho que a API libera para anúncios de outros vendedores.
    if ($ids.Produto) { return (Get-PrecoMlCatalogo $ids.Produto $ids.Item $token $o.titulo) }

    # 2) Anúncio avulso: /items/{id}. A API costuma recusar (403) anúncios de outros vendedores.
    $r = Invoke-MlGet ('/items/' + $ids.Item) $token
    if ($r.Status -eq 200 -and $r.Dados.price) {
        $disp = (($r.Dados.status -eq 'active') -and ([int](Get-Prop $r.Dados 'available_quantity' 1) -gt 0))
        return (ConvertTo-PrecoMl $r.Dados.price (Get-Prop $r.Dados 'original_price' $null) $disp)
    }

    # 3) O valor do campo pode ser, na verdade, um ID de produto de catálogo.
    $c = Invoke-MlGet ('/products/' + $ids.Item) $token
    if ($c.Status -eq 200) { return (Get-PrecoMlCatalogo $ids.Item '' $token $o.titulo) }

    # anúncio que não existe mais (e não é catálogo): livro indisponível
    if ($r.Status -eq 404) { return (ConvertTo-PrecoMl 0 $null $false) }

    Write-Log ("  Mercado Livre: a API recusou o anúncio {0} de '{1}' (HTTP {2}). Use o link da página de catálogo do livro (endereço com /p/MLB...)." -f $ids.Item, $o.titulo, $r.Status)
    return $null
}

# --- AMAZON ---
# A API oficial para afiliados (Creators API) só é liberada para contas com vendas qualificadas recentes e usa OAuth 2.0.
# Quando você tiver acesso, implemente aqui a consulta por ASIN e devolva o mesmo objeto dos outros provedores.
# Enquanto isso, ofertas da Amazon NÃO são atualizadas automaticamente (não fazemos scraping: viola os termos da Amazon).
function Get-PrecoAmazon($o) {
    if (-not $env:AMAZON_CREATORS_CLIENT_ID) { return $null }
    Write-Log '  Amazon: credenciais encontradas, mas a consulta ainda não foi implementada em providers.ps1 (Get-PrecoAmazon).'
    return $null
}

# --- SHOPEE --- (API de afiliados exige aprovação; não implementada)
function Get-PrecoShopee($o) { return $null }

# Capa oficial do catálogo do Mercado Livre: /products/{id} traz as fotos do produto.
# Devolve a URL (https) da primeira foto, ou '' se não houver catálogo / foto / credenciais.
function Get-CapaMercadoLivre($o) {
    $ids = Get-MlIds $o
    $produto = $ids.Produto
    if (-not $produto) { $produto = $ids.Item }   # o campo às vezes traz o código do catálogo
    if (-not $produto) { return '' }
    $token = Get-MlToken
    if (-not $token) { return '' }
    $r = Invoke-MlGet ('/products/' + $produto) $token
    if ($r.Status -ne 200 -or -not $r.Dados) { return '' }
    foreach ($f in @(Get-Prop $r.Dados 'pictures' @())) {
        if ($null -eq $f) { continue }
        $u = [string](Get-Prop $f 'secure_url' (Get-Prop $f 'url' ''))
        if ($u) { return ($u -replace '^http:', 'https:') }
    }
    return ''
}

function Get-PrecoOferta($o) {
    $mock = Get-PrecoMock $o
    if ($mock) { return $mock }
    switch ([string](Get-Prop $o 'loja' '')) {
        'Mercado Livre' { return (Get-PrecoMercadoLivre $o) }
        'Amazon'        { return (Get-PrecoAmazon $o) }
        'Shopee'        { return (Get-PrecoShopee $o) }
        default         { return $null }
    }
}
