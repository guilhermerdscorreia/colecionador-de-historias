# Roda a rotina completa: atualizar preços -> gerar sitemap -> postar no Telegram.
# É o que a GitHub Action executa a cada 6 horas. Também pode ser rodado à mão.
# Uso:  ./automacao/rodar-tudo.ps1 [-Simular]
param([switch]$Simular)
. "$PSScriptRoot\lib.ps1"

$passos = @(
    @{ Nome = 'Conferir Mercado Livre'; Script = 'conferir-ml.ps1'; Opcional = $true },
    @{ Nome = 'Atualizar preços'; Script = 'atualizar-precos.ps1' },
    @{ Nome = 'Gerar sitemap';    Script = 'gerar-sitemap.ps1' },
    @{ Nome = 'Postar no Telegram'; Script = 'postar-telegram.ps1' }
)
$erros = 0
foreach ($p in $passos) {
    Write-Log ('=== ' + $p.Nome + ' ===')
    try {
        if ($Simular -and $p.Script -ne 'gerar-sitemap.ps1') { & (Join-Path $PSScriptRoot $p.Script) -Simular }
        else { & (Join-Path $PSScriptRoot $p.Script) }
    } catch {
        # passo opcional (só informa sobre a conexão com o Mercado Livre): não derruba a rotina
        if ($p.Opcional) { Write-Log ('Aviso em "' + $p.Nome + '": ' + $_.Exception.Message); continue }
        $erros++
        Write-Log ('ERRO em "' + $p.Nome + '": ' + $_.Exception.Message)
    }
}
if ($erros -gt 0) { Write-Log "$erros passo(s) com erro."; exit 1 }
Write-Log 'Rotina concluída.'
