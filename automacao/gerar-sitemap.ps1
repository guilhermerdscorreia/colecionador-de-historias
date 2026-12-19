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

# O sitemap completo (com /livro/<nome>, autores, séries, editoras, gêneros e comparações de edição, cada um com a data real)
# é montado pelo servidor em /sitemap-paginas.xml. Aqui o sitemap.xml só aponta para ele.
$xml = "<?xml version=`"1.0`" encoding=`"UTF-8`"?>`n<sitemapindex xmlns=`"http://www.sitemaps.org/schemas/sitemap/0.9`">`n  <sitemap><loc>$dominio/sitemap-paginas.xml</loc></sitemap>`n</sitemapindex>`n"
[System.IO.File]::WriteAllText((Join-Path $Raiz 'sitemap.xml'), $xml, $script:Utf8)

$robots = "User-agent: *`nAllow: /`nDisallow: /admin`nDisallow: /automacao/`nDisallow: /hub`$`nDisallow: /hub.html`nDisallow: /colecao`n`nSitemap: $dominio/sitemap-paginas.xml`n"
[System.IO.File]::WriteAllText((Join-Path $Raiz 'robots.txt'), $robots, $script:Utf8)
Write-Log ("Sitemap: índice apontando para {0}/sitemap-paginas.xml ({1} ofertas no site)." -f $dominio, @($ofertas).Count)
