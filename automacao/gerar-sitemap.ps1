# Gera sitemap.xml e robots.txt a partir do endereço do site (data/config.json) e das ofertas visíveis.
param([string]$Raiz = '')
. "$PSScriptRoot\lib.ps1"

if (-not $Raiz) { $Raiz = Get-RaizProjeto }
$cfg = Read-JsonFile (Join-Path $Raiz 'data/config.json') ([pscustomobject]@{})
$dominio = ([string](Get-Prop $cfg 'dominio' '')).TrimEnd('/')
if (-not $dominio) { Write-Log 'Sitemap: "dominio" vazio em data/config.json. Nada gerado.'; return }

$ofertas = Read-Ofertas (Join-Path $Raiz 'data/ofertas.json')
$hoje = (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd', $script:Inv)
$esc = [System.Security.SecurityElement]

$paginas = @(
    @('', 'daily', '1.0'), @('colecao.html', 'weekly', '0.8'), @('guias.html', 'weekly', '0.8'), @('series.html', 'weekly', '0.8'),
    @('guia-livro-barato.html', 'monthly', '0.7'), @('guia-onde-comprar.html', 'monthly', '0.7'), @('guia-qual-edicao.html', 'monthly', '0.7'),
    @('sobre.html', 'monthly', '0.5'), @('transparencia.html', 'monthly', '0.5'), @('privacidade.html', 'monthly', '0.5')
)
$xml = New-Object System.Text.StringBuilder
[void]$xml.AppendLine('<?xml version="1.0" encoding="UTF-8"?>')
[void]$xml.AppendLine('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">')
foreach ($p in $paginas) {
    $loc = $esc::Escape(($dominio + '/' + $p[0]))
    [void]$xml.AppendLine(('  <url><loc>{0}</loc><lastmod>{1}</lastmod><changefreq>{2}</changefreq><priority>{3}</priority></url>' -f $loc, $hoje, $p[1], $p[2]))
}
$n = 0
foreach ($o in $ofertas) {
    if ([bool](Get-Prop $o 'expirado' $false) -or [bool](Get-Prop $o 'exemplo' $false)) { continue }
    $loc = $esc::Escape(($dominio + '/livro.html?id=' + [Uri]::EscapeDataString([string]$o.id)))
    $mod = (ConvertTo-DataUtc (Get-Prop $o 'atualizadoEm' '')).ToString('yyyy-MM-dd', $script:Inv)
    [void]$xml.AppendLine(('  <url><loc>{0}</loc><lastmod>{1}</lastmod><changefreq>daily</changefreq><priority>0.6</priority></url>' -f $loc, $mod))
    $n++
}
[void]$xml.AppendLine('</urlset>')
[System.IO.File]::WriteAllText((Join-Path $Raiz 'sitemap.xml'), $xml.ToString(), $script:Utf8)

$robots = "User-agent: *`nAllow: /`nDisallow: /admin.html`nDisallow: /automacao/`n`nSitemap: $dominio/sitemap.xml`n"
[System.IO.File]::WriteAllText((Join-Path $Raiz 'robots.txt'), $robots, $script:Utf8)
Write-Log ("Sitemap gerado: {0} páginas fixas + {1} livros." -f $paginas.Count, $n)
