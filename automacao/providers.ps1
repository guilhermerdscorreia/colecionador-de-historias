# Fontes de preço. Cada função devolve um objeto { Preco; PrecoCapa; Disponivel } ou $null (sem dados / não configurada).
# Lança exceção em caso de erro de rede; quem chama decide o que fazer.

$script:MlToken = $null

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
    $r = Invoke-RestMethod -Method Post -Uri 'https://api.mercadolibre.com/oauth/token' -Body $corpo `
        -ContentType 'application/x-www-form-urlencoded' -TimeoutSec 30
    $script:MlToken = $r.access_token
    return $script:MlToken
}

function Get-PrecoMercadoLivre($o) {
    $id = [string](Get-Prop $o 'idLoja' '')
    if (-not $id) { Write-Log "  Mercado Livre: '$($o.titulo)' sem idLoja (ID do anúncio). Ignorado."; return $null }
    $token = Get-MlToken
    if (-not $token) { Write-Log '  Mercado Livre: ML_CLIENT_ID/ML_CLIENT_SECRET não configurados. Ignorado.'; return $null }
    $r = Invoke-RestMethod -Uri ('https://api.mercadolibre.com/items/' + $id) `
        -Headers @{ Authorization = ('Bearer ' + $token) } -TimeoutSec 30
    if (-not $r.price) { return $null }
    return [pscustomobject]@{
        Preco      = [double]$r.price
        PrecoCapa  = [double](Get-Prop $r 'original_price' 0)
        Disponivel = (($r.status -eq 'active') -and ([int](Get-Prop $r 'available_quantity' 0) -gt 0))
    }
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
