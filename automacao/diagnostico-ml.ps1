# Diagnóstico: mostra o que o catálogo do Mercado Livre devolve para alguns ISBNs (só leitura, nada é salvo).
param([string]$Isbns = '')
. "$PSScriptRoot\lib.ps1"
. "$PSScriptRoot\providers.ps1"
$token = Get-MlToken
foreach ($isbn in ($Isbns -split '[,\s]+' | Where-Object { $_ })) {
    foreach ($c in @("/products/search?status=active&site_id=MLB&product_identifier=$isbn", "/products/search?status=active&site_id=MLB&q=$isbn")) {
        $r = Invoke-MlGet $c $token
        $res = @(Get-Prop $r.Dados 'results' @())
        Write-Log ("$isbn " + ($c -split '&')[2] + " -> HTTP " + $r.Status + ", " + $res.Count + " resultados")
        foreach ($p in ($res | Select-Object -First 4)) {
            $gtin = (@($p.attributes) | Where-Object { $_.id -eq 'GTIN' } | Select-Object -First 1).value_name
            $foto = (@($p.pictures) | Select-Object -First 1).url
            Write-Log ("   " + $p.id + " | " + $p.name + " | GTIN=" + $gtin + " | " + $foto)
        }
    }
}
