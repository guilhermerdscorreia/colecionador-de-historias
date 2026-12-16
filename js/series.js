/* Página de séries */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  function slug(t) { return C.semAcento(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

  function cardHTML(o) {
    var p = C.pct(o);
    var href = 'livro.html?id=' + encodeURIComponent(o.id);
    return '<article class="card">' +
      '<a class="card-capa" href="' + esc(href) + '" aria-label="Ver detalhes de ' + esc(o.titulo) + '">' +
      C.capaHTML(o) +
      (p > 0 ? '<span class="fita">-' + p + '%</span>' : '') +
      (o.preVenda ? '<span class="tag-pre">Pré-venda</span>' : '') +
      '</a>' +
      '<div class="card-corpo">' +
      (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h3>' +
      '<p class="card-autor">' + esc(o.autor) + '</p>' +
      '<div class="preco-linha"><strong class="preco">' + C.brl(o.precoAtual) + '</strong>' +
      (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + C.brl(o.precoCapa) + '</s>' : '') + '</div>' +
      (o.aviso ? '<p class="aviso-oferta">⚠ ' + esc(o.aviso) + '</p>' : '') +
      '<p class="card-meta"><span class="loja loja-' + C.slugLoja(o.loja) + '">' + esc(o.loja) + '</span>' +
      '<span>' + esc(C.quando(o.atualizadoEm)) + '</span></p>' +
      '<div class="card-acoes"><a class="btn btn-verde" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">Ver oferta ↗</a>' +
      C.botaoColecaoHTML(o, false) + '</div>' +
      '</div></article>';
  }

  function iniciar() {
    var grupos = {};
    C.getOfertasPublicas().forEach(function (o) {
      var nome = C.serieDe(o);   // a série digitada no painel ou a reconhecida sozinha
      if (!nome) return;
      (grupos[nome] = grupos[nome] || []).push(o);
    });
    var nomes = Object.keys(grupos).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); });
    var elSeries = document.getElementById('series');
    var elChips = document.getElementById('chips-series');

    if (!nomes.length) {
      elChips.hidden = true;
      elSeries.innerHTML = '<div class="vazio"><strong>Em breve, as séries completas</strong>' +
        'Assim que houver ofertas de livros em série, elas aparecem aqui agrupadas. Veja as <a href="index.html#ofertas">ofertas do momento</a>.</div>';
      return;
    }

    elChips.innerHTML = nomes.map(function (n) {
      return '<a class="chip" href="#s-' + esc(slug(n)) + '">' + esc(n) + '<small>' + grupos[n].length + '</small></a>';
    }).join('');

    elSeries.innerHTML = nomes.map(function (n) {
      var ordem = function (o) { var d = C.detectarSerie(o); return d && d.serie === n ? d.ordem : 999; };
      var lista = grupos[n].slice().sort(function (a, b) { return (ordem(a) - ordem(b)) || a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true }); });
      var menor = Math.min.apply(null, lista.map(function (o) { return o.precoAtual; }));
      return '<section class="secao" id="s-' + esc(slug(n)) + '">' +
        '<div class="secao-topo"><div><h2 class="secao-tit">' + esc(n) + '</h2>' +
        '<p class="secao-sub">' + lista.length + (lista.length === 1 ? ' livro' : ' livros') + ' em oferta · a partir de ' + C.brl(menor) + '</p></div></div>' +
        '<div class="grade">' + lista.map(cardHTML).join('') + '</div></section>';
    }).join('');
    C.marcarBotoes(elSeries);
  }

  C.ready().then(iniciar);
})();
