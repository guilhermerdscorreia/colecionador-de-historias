# Testa a automação sem tocar em nada real: usa uma cópia temporária dos dados e servidores falsos
# no lugar do Mercado Livre e do Telegram. Nada é enviado para a internet e nada no projeto é alterado.
# Uso: dê dois cliques em testar-automacao.bat (ou rode ./automacao/testar.ps1)
param([string]$Resultado = '')
. "$PSScriptRoot\lib.ps1"
$ErrorActionPreference = 'Continue'

$raizProjeto = Get-RaizProjeto
if (-not $Resultado) { $Resultado = Join-Path $raizProjeto '_teste-resultado.log' }
$script:ok = 0; $script:falhou = 0; $script:linhas = New-Object System.Collections.Generic.List[string]

function Out-Linha([string]$t) { Write-Host $t; $script:linhas.Add($t) }
function Test-Caso([string]$nome, [bool]$condicao, [string]$detalhe = '') {
    if ($condicao) { $script:ok++; Out-Linha ("  [OK]    " + $nome) }
    else { $script:falhou++; Out-Linha ("  [FALHA] " + $nome + $(if ($detalhe) { "  -> $detalhe" } else { '' })) }
}

# ---------- servidor HTTP falso (Mercado Livre + Telegram) ----------
$porta = $null
foreach ($p in 18750..18790) {
    $t = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $p)
    try { $t.Start(); $t.Stop(); $porta = $p; break } catch { }
}
$base = "http://127.0.0.1:$porta"
$tmp = Join-Path ([IO.Path]::GetTempPath()) ('cdh-teste-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path (Join-Path $tmp 'data') -Force | Out-Null
$logServidor = Join-Path $tmp 'servidor.log'

# rotas: caminho -> [status, corpo JSON]
$rotas = @{
    '/ping'                         = @(200, '{"ok":true}')
    '/oauth/token'                  = @(200, '{"access_token":"TOKEN-FALSO","expires_in":21600}')
    '/items/MLB1111111111'          = @(200, '{"id":"MLB1111111111","price":39.9,"original_price":59.9,"status":"active","available_quantity":5}')
    '/items/MLB2222222222'          = @(403, '{"message":"access_denied"}')
    '/items/MLB3333333333'          = @(403, '{"message":"access_denied"}')
    '/items/MLB4444444444'          = @(404, '{"message":"not_found"}')
    '/items/MLB5555555555'          = @(200, '{"id":"MLB5555555555","price":25,"status":"paused","available_quantity":0}')
    '/items/MLB21000000'            = @(404, '{"message":"not_found"}')
    '/products/MLB21000000'         = @(200, '{"id":"MLB21000000","name":"Livro"}')
    '/products/MLB22000000'         = @(200, '{"id":"MLB22000000","name":"Livro A","pictures":[{"id":"1","url":"http://http2.mlstatic.com/D_NQ_NP_capa-a-F.jpg"}]}')
    '/products/MLB21000000/items'   = @(200, '{"results":[{"item_id":"MLB9000000001","price":44.5,"original_price":70},{"item_id":"MLB9000000002","price":41.2,"original_price":null}]}')
    '/products/MLB22000000/items'   = @(200, '{"results":[{"item_id":"MLB9000000003","price":30,"original_price":50},{"item_id":"MLB9000000004","price":28,"original_price":null}]}')
    '/products/MLB23000000/items'   = @(404, '{"message":"no items"}')
}
$rotasJson = ($rotas.GetEnumerator() | ForEach-Object { '"' + $_.Key + '":[' + $_.Value[0] + ',' + $_.Value[1] + ']' }) -join ','
$rotasJson = '{' + $rotasJson + '}'

$servidor = Start-Job -ArgumentList $porta, $rotasJson, $logServidor -ScriptBlock {
    param($porta, $rotasJson, $log)
    $rotas = $rotasJson | ConvertFrom-Json
    $utf8 = New-Object System.Text.UTF8Encoding($false)
    $ouv = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $porta)
    $ouv.Start()
    $rodando = $true
    while ($rodando) {
        $c = $ouv.AcceptTcpClient()
        try {
            $s = $c.GetStream(); $s.ReadTimeout = 5000
            $buf = New-Object byte[] 65536; $lido = 0; $cab = $null
            while ($true) {
                $n = $s.Read($buf, $lido, $buf.Length - $lido); if ($n -le 0) { break }; $lido += $n
                $txt = [Text.Encoding]::ASCII.GetString($buf, 0, $lido)
                $fim = $txt.IndexOf("`r`n`r`n")
                if ($fim -ge 0) {
                    $cab = $txt.Substring(0, $fim)
                    $tam = 0; if ($cab -match '(?im)^content-length:\s*(\d+)') { $tam = [int]$Matches[1] }
                    while ($lido -lt $fim + 4 + $tam) { $n = $s.Read($buf, $lido, $buf.Length - $lido); if ($n -le 0) { break }; $lido += $n }
                    $corpoReq = $utf8.GetString($buf, $fim + 4, [Math]::Max(0, $lido - $fim - 4))
                    break
                }
            }
            $linha1 = ($cab -split "`r`n")[0]; $partes = $linha1 -split ' '
            $metodo = $partes[0]; $caminho = ($partes[1] -split '\?')[0]
            $auth = ''; if ($cab -match '(?im)^authorization:\s*(.+)$') { $auth = $Matches[1].Trim() }
            [IO.File]::AppendAllText($log, ($metodo + ' ' + $caminho + ' | auth=' + $auth + ' | ' + ($corpoReq -replace "[`r`n]+", ' ')) + "`n", $utf8)
            if ($caminho -eq '/sair') { $rodando = $false; $st = 200; $corpo = '{"ok":true}' }
            elseif ($caminho -like '/bot*/sendMessage') { $st = 200; $corpo = '{"ok":true,"result":{}}' }
            elseif ($rotas.PSObject.Properties[$caminho]) { $r = $rotas.$caminho; $st = [int]$r[0]; $corpo = ($r[1] | ConvertTo-Json -Depth 10 -Compress) }
            else { $st = 404; $corpo = '{"message":"rota inexistente no teste"}' }
            $b = $utf8.GetBytes($corpo)
            $h = "HTTP/1.1 $st X`r`nContent-Type: application/json; charset=utf-8`r`nContent-Length: $($b.Length)`r`nConnection: close`r`n`r`n"
            $hb = [Text.Encoding]::ASCII.GetBytes($h)
            $s.Write($hb, 0, $hb.Length); $s.Write($b, 0, $b.Length); $s.Flush()
        } catch { } finally { $c.Close() }
    }
    $ouv.Stop()
}

$pronto = $false
for ($i = 0; $i -lt 40 -and -not $pronto; $i++) {
    Start-Sleep -Milliseconds 250
    try { $null = Invoke-RestMethod -Uri "$base/ping" -TimeoutSec 2; $pronto = $true } catch { }
}

Out-Linha ("Teste da automação - Colecionador de Livros - " + (Get-Date -Format 'dd/MM/yyyy HH:mm'))
Out-Linha ("PowerShell " + $PSVersionTable.PSVersion.ToString() + " | pasta temporária: $tmp")
Out-Linha ''
if (-not $pronto) {
    Out-Linha 'ERRO: o servidor falso de testes não iniciou. Nada foi testado.'
    Out-Linha (Receive-Job $servidor -ErrorAction SilentlyContinue | Out-String)
}

try {
if ($pronto) {
    $env:CDH_ML_API = $base
    $env:CDH_TELEGRAM_API = $base
    $env:ML_CLIENT_ID = 'id-falso'
    $env:ML_CLIENT_SECRET = 'segredo-falso'
    $env:CDH_MOCK_PRECOS = ''
    . "$PSScriptRoot\providers.ps1"

    # ---------- 1. funções básicas ----------
    Out-Linha '1. Funções básicas (preço, desconto, links de afiliado)'
    Test-Caso 'Formata R$ 1.234,50' ((Format-Brl 1234.5) -eq 'R$ 1.234,50') (Format-Brl 1234.5)
    Test-Caso 'Desconto de 59,90 para 39,90 = 33%' ((Get-Desconto ([pscustomobject]@{ precoCapa = 59.9; precoAtual = 39.9 })) -eq 33)
    $cfgT = [pscustomobject]@{ tagAmazon = 'minhatag-20'; mlMattTool = '123'; mlMattWord = 'colecionador' }
    $lA = Get-LinkFinal ([pscustomobject]@{ loja = 'Amazon'; asin = '8595084742'; link = '' }) $cfgT
    Test-Caso 'Link Amazon recebe a tag de afiliado' ($lA -eq 'https://www.amazon.com.br/dp/8595084742?tag=minhatag-20') $lA
    $lM = Get-LinkFinal ([pscustomobject]@{ loja = 'Mercado Livre'; link = 'https://www.mercadolivre.com.br/livro/p/MLB21000000' }) $cfgT
    Test-Caso 'Link Mercado Livre recebe matt_tool e matt_word' ($lM -match 'matt_tool=123' -and $lM -match 'matt_word=colecionador') $lM

    # ---------- 2. leitura dos códigos do Mercado Livre ----------
    Out-Linha ''
    Out-Linha '2. Leitura do código do Mercado Livre (campo do painel e link)'
    $casos = @(
        @{ n = 'Código de anúncio no campo'; o = @{ idLoja = 'MLB1111111111'; link = '' }; i = 'MLB1111111111'; p = '' },
        @{ n = 'Código com hífen e minúsculas'; o = @{ idLoja = ' mlb-1111111111 '; link = '' }; i = 'MLB1111111111'; p = '' },
        @{ n = 'Link de catálogo /p/'; o = @{ idLoja = ''; link = 'https://www.mercadolivre.com.br/o-hobbit/p/MLB21000000' }; i = ''; p = 'MLB21000000' },
        @{ n = 'Link de catálogo com anúncio escolhido (item_id)'; o = @{ idLoja = ''; link = 'https://www.mercadolivre.com.br/x/p/MLB21000000?item_id=MLB9000000001' }; i = 'MLB9000000001'; p = 'MLB21000000' },
        @{ n = 'Link de anúncio avulso'; o = @{ idLoja = ''; link = 'https://produto.mercadolivre.com.br/MLB-2222222222-livro-_JM' }; i = 'MLB2222222222'; p = '' },
        @{ n = 'Campo igual ao código do link de catálogo'; o = @{ idLoja = 'MLB21000000'; link = 'https://www.mercadolivre.com.br/x/p/MLB21000000' }; i = ''; p = 'MLB21000000' }
    )
    foreach ($c in $casos) {
        $r = Get-MlIds ([pscustomobject]$c.o)
        Test-Caso $c.n ($r.Item -eq $c.i -and $r.Produto -eq $c.p) ("anúncio='" + $r.Item + "' catálogo='" + $r.Produto + "'")
    }

    # ---------- 3. consulta de preço no Mercado Livre (servidor falso) ----------
    Out-Linha ''
    Out-Linha '3. Consulta de preço no Mercado Livre (API simulada)'
    function Get-T($idLoja, $link) { return (Get-PrecoMercadoLivre ([pscustomobject]@{ titulo = 'Teste'; loja = 'Mercado Livre'; idLoja = $idLoja; link = $link })) }
    $r = Get-T 'MLB1111111111' ''
    Test-Caso 'Anúncio liberado: preço 39,90 e capa 59,90' ($r -and $r.Preco -eq 39.9 -and $r.PrecoCapa -eq 59.9 -and $r.Disponivel)
    $r = Get-T '' 'https://www.mercadolivre.com.br/x/p/MLB21000000?item_id=MLB9000000001'
    Test-Caso 'Catálogo com anúncio escolhido: usa o preço dele (44,50)' ($r -and $r.Preco -eq 44.5 -and $r.PrecoCapa -eq 70)
    $r = Get-T '' 'https://www.mercadolivre.com.br/x/p/MLB22000000'
    Test-Caso 'Catálogo sem anúncio escolhido: usa o menor preço (28,00)' ($r -and $r.Preco -eq 28 -and $r.Disponivel)
    $r = Get-T 'MLB21000000' ''
    Test-Caso 'Código de catálogo colado no campo: reconhecido (41,20)' ($r -and $r.Preco -eq 41.2)
    $r = Get-T '' 'https://www.mercadolivre.com.br/x/p/MLB23000000'
    Test-Caso 'Catálogo sem anúncios ativos: marcado como indisponível' ($r -and -not $r.Disponivel)
    $r = Get-T 'MLB4444444444' ''
    Test-Caso 'Anúncio que não existe mais: marcado como indisponível' ($r -and -not $r.Disponivel)
    $r = Get-T 'MLB5555555555' ''
    Test-Caso 'Anúncio pausado: marcado como indisponível' ($r -and -not $r.Disponivel)
    $r = Get-T 'MLB2222222222' ''
    Test-Caso 'Anúncio recusado pela API (403): não inventa preço' ($null -eq $r)
    $usouToken = (Get-Content -LiteralPath $logServidor -Encoding UTF8 | Where-Object { $_ -like 'GET /products/*' -and $_ -like '*Bearer TOKEN-FALSO*' }).Count -gt 0
    Test-Caso 'Pede o token e envia nas consultas' $usouToken

    # ---------- 4. rotina de atualização de preços (arquivo completo) ----------
    Out-Linha ''
    Out-Linha '4. Atualização de preços em data/ofertas.json (cópia temporária)'
    Copy-Item (Join-Path $raizProjeto 'data/catalogo.json') (Join-Path $tmp 'data/catalogo.json')
    $antigo = (Get-Date).ToUniversalTime().AddHours(-100).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $recente = (Get-Date).ToUniversalTime().AddHours(-2).ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
    $ofertas = @(
        [ordered]@{ id = 'ml-catalogo'; titulo = 'Livro A'; loja = 'Mercado Livre'; genero = 'Fantasia'; idLoja = ''; link = 'https://www.mercadolivre.com.br/x/p/MLB22000000'; precoAtual = 35; precoCapa = 50; menorPreco = 35; atualizadoEm = $antigo; monitorar = $true },
        [ordered]@{ id = 'ml-sumiu'; titulo = 'Livro B'; loja = 'Mercado Livre'; genero = 'Fantasia'; idLoja = 'MLB4444444444'; link = ''; precoAtual = 20; precoCapa = 40; atualizadoEm = $recente; monitorar = $true },
        [ordered]@{ id = 'ml-recusado-velho'; titulo = 'Livro C'; loja = 'Mercado Livre'; genero = 'Fantasia'; idLoja = 'MLB3333333333'; link = ''; precoAtual = 20; precoCapa = 40; atualizadoEm = $antigo; monitorar = $true },
        [ordered]@{ id = 'ml-recusado-novo'; titulo = 'Livro D'; loja = 'Mercado Livre'; genero = 'Fantasia'; idLoja = 'MLB3333333333'; link = ''; precoAtual = 20; precoCapa = 40; atualizadoEm = $recente; monitorar = $true },
        [ordered]@{ id = 'amazon-manual'; titulo = 'Livro E'; loja = 'Amazon'; genero = 'Clássicos'; asin = '8535914846'; link = ''; precoAtual = 30; precoCapa = 60; atualizadoEm = $antigo; monitorar = $false }
    )
    Write-JsonFile (Join-Path $tmp 'data/ofertas.json') $ofertas
    & (Join-Path $PSScriptRoot 'atualizar-precos.ps1') -Raiz $tmp *> $null
    $depois = @{}; foreach ($o in (Read-Ofertas (Join-Path $tmp 'data/ofertas.json'))) { $depois[$o.id] = $o }
    $a = $depois['ml-catalogo']
    Test-Caso 'Preço novo gravado (35,00 -> 28,00), menor preço e data atualizados' ($a.precoAtual -eq 28 -and $a.menorPreco -eq 28 -and (Get-HorasDesde $a.atualizadoEm) -lt 1 -and -not $a.expirado) ("preço=" + $a.precoAtual + " menor=" + $a.menorPreco)
    Test-Caso 'Livro sem anúncio é ocultado do site' ([bool]$depois['ml-sumiu'].expirado)
    Test-Caso 'Recusado pela API e sem confirmação há 100h: ocultado' ([bool]$depois['ml-recusado-velho'].expirado)
    Test-Caso 'Recusado pela API mas confirmado há 2h: continua no site' (-not [bool](Get-Prop $depois['ml-recusado-novo'] 'expirado' $false))
    Test-Caso 'Oferta da Amazon (conferência manual) não é alterada' ($depois['amazon-manual'].precoAtual -eq 30 -and -not [bool](Get-Prop $depois['amazon-manual'] 'expirado' $false))
    Test-Caso 'Oferta do Mercado Livre sem capa recebe a foto do catálogo (https)' ($a.capaUrl -eq 'https://http2.mlstatic.com/D_NQ_NP_capa-a-F.jpg') ("capa=" + (Get-Prop $a 'capaUrl' ''))
    Test-Caso 'Oferta da Amazon não recebe capa do Mercado Livre' (-not (Get-Prop $depois['amazon-manual'] 'capaUrl' ''))
    Test-Caso 'Acentos preservados no arquivo' ((Get-Content -LiteralPath (Join-Path $tmp 'data/ofertas.json') -Raw -Encoding UTF8) -match 'Clássicos')

    # ---------- 5. sitemap ----------
    Out-Linha ''
    Out-Linha '5. Mapa do site (sitemap.xml e robots.txt)'
    Copy-Item (Join-Path $raizProjeto 'data/config.json') (Join-Path $tmp 'data/config.json')
    & (Join-Path $PSScriptRoot 'gerar-sitemap.ps1') -Raiz $tmp *> $null
    $xmlOk = $true; $urls = 0
    try { [xml]$x = Get-Content -LiteralPath (Join-Path $tmp 'sitemap.xml') -Raw -Encoding UTF8; $urls = @($x.sitemapindex.sitemap).Count } catch { $xmlOk = $false }
    Test-Caso 'sitemap.xml é um XML válido' $xmlOk
    Test-Caso 'Índice aponta para o mapa montado pelo servidor (sitemap-paginas.xml)' ($urls -eq 1 -and $x.OuterXml -match 'sitemap-paginas\.xml') ("encontrei $urls")
    $robots = Get-Content -LiteralPath (Join-Path $tmp 'robots.txt') -Raw
    Test-Caso 'robots.txt bloqueia o painel e aponta o sitemap' ($robots -match 'Disallow: /admin' -and $robots -match 'Sitemap: https://')

    # ---------- 6. Telegram ----------
    Out-Linha ''
    Out-Linha '6. Postagem no Telegram (API simulada)'
    $env:TELEGRAM_BOT_TOKEN = 'BOT-FALSO'; $env:TELEGRAM_CHAT_ID = '@canal_teste'
    $env:CDH_HORA = '20'   # à noite o limite do dia (4) está todo liberado
    $cfgTmp = Read-JsonFile (Join-Path $tmp 'data/config.json') $null
    Set-Prop $cfgTmp 'tagAmazon' 'minhatag-20'; Write-JsonFile (Join-Path $tmp 'data/config.json') $cfgTmp
    $agora = Get-AgoraIso
    $tg = @(
        [ordered]@{ id = 't50'; titulo = 'Desconto 50 & <cia>'; autor = 'Autor'; loja = 'Amazon'; asin = '8535914846'; link = ''; precoAtual = 30; precoCapa = 60; atualizadoEm = $agora },
        [ordered]@{ id = 't40'; titulo = 'Desconto 40'; loja = 'Mercado Livre'; link = 'https://www.mercadolivre.com.br/x/p/MLB21000000'; precoAtual = 30; precoCapa = 50; atualizadoEm = $agora },
        [ordered]@{ id = 't35'; titulo = 'Desconto 35'; loja = 'Amazon'; asin = '1'; link = ''; precoAtual = 65; precoCapa = 100; atualizadoEm = $agora },
        [ordered]@{ id = 't20'; titulo = 'Desconto 20'; loja = 'Amazon'; asin = '2'; link = ''; precoAtual = 80; precoCapa = 100; atualizadoEm = $agora },
        [ordered]@{ id = 'texp'; titulo = 'Oculto 60'; loja = 'Amazon'; asin = '3'; link = ''; precoAtual = 40; precoCapa = 100; atualizadoEm = $agora; expirado = $true }
    )
    Write-JsonFile (Join-Path $tmp 'data/ofertas.json') $tg
    if (Test-Path (Join-Path $tmp 'data/postados.json')) { Remove-Item (Join-Path $tmp 'data/postados.json') }
    $antes = @(Get-Content -LiteralPath $logServidor -Encoding UTF8).Count
    & (Join-Path $PSScriptRoot 'postar-telegram.ps1') -Raiz $tmp *> $null
    # lê as mensagens recebidas pelo Telegram falso (o corpo de cada uma é JSON)
    $envios = @(Get-Content -LiteralPath $logServidor -Encoding UTF8 | Select-Object -Skip $antes | Where-Object { $_ -like 'POST /botBOT-FALSO/sendMessage*' } | ForEach-Object { ConvertFrom-Json (($_ -split ' \| ', 3)[2]) })
    Test-Caso 'Posta só as 3 ofertas com 30% ou mais (ignora 20% e ocultas)' ($envios.Count -eq 3) ("enviadas: " + $envios.Count)
    Test-Caso 'Maior desconto vai primeiro' ($envios.Count -gt 0 -and $envios[0].text -match 'Desconto 50')
    Test-Caso 'Link da Amazon na mensagem leva a tag de afiliado' ($envios.Count -gt 0 -and $envios[0].text -match 'tag=minhatag-20')
    Test-Caso 'Caracteres especiais escapados no HTML (&amp; e &lt;)' ($envios.Count -gt 0 -and $envios[0].text -match '&amp;' -and $envios[0].text -match '&lt;cia&gt;')
    Test-Caso 'Preço em reais na mensagem (De R$ 60,00 por R$ 30,00)' ($envios.Count -gt 0 -and $envios[0].text -match 'De R\$ 60,00 por <b>R\$ 30,00</b>')
    Test-Caso 'Mensagem enviada ao canal configurado' ($envios.Count -gt 0 -and $envios[0].chat_id -eq '@canal_teste')
    $post = Read-JsonFile (Join-Path $tmp 'data/postados.json') $null
    Test-Caso 'Registro de postados gravado (postados.json)' ($null -ne $post -and @($post.PSObject.Properties).Count -eq 3)
    $antes = @(Get-Content -LiteralPath $logServidor -Encoding UTF8).Count
    & (Join-Path $PSScriptRoot 'postar-telegram.ps1') -Raiz $tmp *> $null
    $repost = @(Get-Content -LiteralPath $logServidor -Encoding UTF8 | Select-Object -Skip $antes | Where-Object { $_ -like 'POST /bot*' }).Count
    Test-Caso 'Segunda rodada não repete os mesmos livros' ($repost -eq 0) ("repetidas: $repost")
    # limite por dia: madrugada 0, manhã 1, tarde até 2, noite até 4
    $muitos = @(1..9 | ForEach-Object { [ordered]@{ id = "q$_"; titulo = "Livro $_"; loja = 'Amazon'; asin = "$_"; link = ''; precoAtual = 30 + $_; precoCapa = 100; atualizadoEm = $agora } })
    Write-JsonFile (Join-Path $tmp 'data/ofertas.json') $muitos
    Remove-Item (Join-Path $tmp 'data/postados.json') -ErrorAction SilentlyContinue
    $totais = @()
    foreach ($h in '3', '9', '15', '20', '22') {
        $env:CDH_HORA = $h
        $antes = @(Get-Content -LiteralPath $logServidor -Encoding UTF8).Count
        & (Join-Path $PSScriptRoot 'postar-telegram.ps1') -Raiz $tmp *> $null
        $totais += @(Get-Content -LiteralPath $logServidor -Encoding UTF8 | Select-Object -Skip $antes | Where-Object { $_ -like 'POST /bot*' }).Count
    }
    Test-Caso 'Limite de 4 posts por dia, sem madrugada (3h, 9h, 15h, 20h, 22h = 0, 1, 1, 2, 0)' (($totais -join ',') -eq '0,1,1,2,0') ("enviados: " + ($totais -join ','))
    Remove-Item Env:CDH_HORA -ErrorAction SilentlyContinue
}
} catch {
    $script:falhou++
    Out-Linha ("  [ERRO INESPERADO] " + $_.Exception.Message + ' (linha ' + $_.InvocationInfo.ScriptLineNumber + ')')
} finally {
    # desliga o servidor falso pedindo a rota /sair (Stop-Job sozinho trava enquanto ele espera conexões)
    try { $null = Invoke-RestMethod -Uri "$base/sair" -TimeoutSec 3 } catch { }
    $null = Wait-Job $servidor -Timeout 5
    # se ainda estiver rodando, não força a parada (travaria); ele é encerrado junto com esta janela
    if ($servidor.State -ne 'Running') { Remove-Job $servidor -Force -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Out-Linha ''
Out-Linha ("RESULTADO: {0} testes OK, {1} com falha." -f $script:ok, $script:falhou)
[IO.File]::WriteAllText($Resultado, (($script:linhas -join "`r`n") + "`r`n"), $script:Utf8)
Write-Host "Resultado salvo em $Resultado"
if ($script:falhou -gt 0) { exit 1 }
