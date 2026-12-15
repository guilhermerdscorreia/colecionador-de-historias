# Atualiza os preços das ofertas marcadas com "monitorar": true em data/ofertas.json.
# Uso:  ./automacao/atualizar-precos.ps1 [-Simular]   (Simular = mostra o que faria, sem gravar)
param([switch]$Simular, [string]$Raiz = '')
. "$PSScriptRoot\lib.ps1"
. "$PSScriptRoot\providers.ps1"

if (-not $Raiz) { $Raiz = Get-RaizProjeto }
$arqOfertas = Join-Path $Raiz 'data/ofertas.json'
$ofertas = Read-Ofertas $arqOfertas
$catalogo = Read-JsonFile (Join-Path $Raiz 'data/catalogo.json') $null
$regras = Get-Prop $catalogo 'config' $null
$limiteHoras = [double](Get-Prop $regras 'expirarAposHorasSemAtualizacao' 72)

$monitoradas = 0; $atualizadas = 0; $mudaram = 0; $expiradas = 0; $falhas = 0
$alterou = $false

foreach ($o in $ofertas) {
    if (-not [bool](Get-Prop $o 'monitorar' $false)) { continue }
    if ([bool](Get-Prop $o 'exemplo' $false)) { continue }
    $monitoradas++
    $r = $null
    try { $r = Get-PrecoOferta $o }
    catch { Write-Log ("  Falha ao consultar '{0}': {1}" -f $o.titulo, $_.Exception.Message); $falhas++ }

    # Preço válido, ou a loja informou que o livro está indisponível (nesse caso o preço vem zerado)
    if ($null -ne $r -and ($r.Preco -gt 0 -or -not $r.Disponivel)) {
        $anterior = [double]$o.precoAtual
        if (-not $r.Disponivel) {
            if (-not [bool](Get-Prop $o 'expirado' $false)) { $expiradas++ }
            Set-Prop $o 'expirado' $true
            Write-Log ("  '{0}': indisponível na loja, oculto do site." -f $o.titulo)
        } else {
            Set-Prop $o 'precoAtual' ([double]$r.Preco)
            if ($r.PrecoCapa -gt $r.Preco) { Set-Prop $o 'precoCapa' ([double]$r.PrecoCapa) }
            $menor = [double](Get-Prop $o 'menorPreco' $r.Preco)
            Set-Prop $o 'menorPreco' ([math]::Min($menor, [double]$r.Preco))
            Set-Prop $o 'atualizadoEm' (Get-AgoraIso)
            Set-Prop $o 'expirado' $false
            $atualizadas++
            if ($r.Preco -ne $anterior) {
                $mudaram++
                Write-Log ("  '{0}': {1} -> {2}" -f $o.titulo, (Format-Brl $anterior), (Format-Brl $r.Preco))
            }
        }
        $alterou = $true
    } else {
        # sem preço novo: se ficou tempo demais sem confirmar, esconde do site
        $horas = Get-HorasDesde (Get-Prop $o 'atualizadoEm' '')
        if ($horas -gt $limiteHoras -and -not [bool](Get-Prop $o 'expirado' $false)) {
            Set-Prop $o 'expirado' $true
            $expiradas++
            $alterou = $true
            Write-Log ("  '{0}': {1:N0}h sem confirmação de preço, oculto do site." -f $o.titulo, $horas)
        }
    }
}

# Capas: ofertas do Mercado Livre sem capa (ou com capa de outra edição) recebem a foto oficial do catálogo
$capas = 0
foreach ($o in $ofertas) {
    if ([string](Get-Prop $o 'loja' '') -ne 'Mercado Livre') { continue }
    if ([bool](Get-Prop $o 'exemplo' $false)) { continue }
    if ([bool](Get-Prop $o 'semCapa' $false)) { continue }   # capa apagada de propósito no painel
    $atual = [string](Get-Prop $o 'capaUrl' '')
    if ($atual -and -not [bool](Get-Prop $o 'capaAproximada' $false)) { continue }
    $u = ''
    try { $u = Get-CapaMercadoLivre $o }
    catch { Write-Log ("  Falha ao buscar a capa de '{0}': {1}" -f $o.titulo, $_.Exception.Message) }
    if ($u -and $u -ne $atual) {
        Set-Prop $o 'capaUrl' $u
        Set-Prop $o 'capaAproximada' $false
        $capas++; $alterou = $true
        Write-Log ("  '{0}': capa do catálogo do Mercado Livre adicionada." -f $o.titulo)
    }
}
if ($capas) { Write-Log ("Capas: {0} adicionada(s) pelo Mercado Livre." -f $capas) }

Write-Log ("Preços: {0} monitoradas, {1} atualizadas ({2} com preço novo), {3} ocultadas, {4} falhas." -f $monitoradas, $atualizadas, $mudaram, $expiradas, $falhas)

if ($alterou -and -not $Simular) {
    Write-JsonFile $arqOfertas $ofertas
    Write-Log 'data/ofertas.json atualizado.'
} elseif ($Simular) {
    Write-Log 'Modo simulação: nada foi gravado.'
}
