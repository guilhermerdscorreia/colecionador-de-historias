/* Página de detalhe do livro */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  function render() {
    var id = new URLSearchParams(location.search).get('id');
    var todas = C.getOfertasPublicas();
    var o = todas.filter(function (x) { return x.id === id; })[0];
    var el = document.getElementById('conteudo');

    if (!o) {
      document.title = 'Livro não encontrado · Colecionador de Livros';
      el.innerHTML = '<div class="vazio" style="margin-top:30px"><strong>Livro não encontrado</strong>' +
        'Essa oferta pode ter saído do ar. <a href="index.html">Voltar para as ofertas</a>.</div>';
      return;
    }

    document.title = o.titulo + ' · Colecionador de Livros';
    var p = C.pct(o);

    /* outras ofertas do mesmo livro (mesmo ISBN) */
    var iguais = o.isbn ? todas.filter(function (x) { return x.isbn === o.isbn && x.id !== o.id; }) : [];
    var comparacao = '';
    if (iguais.length) {
      var todasLojas = [o].concat(iguais).sort(function (a, b) { return a.precoAtual - b.precoAtual; });
      comparacao = '<table class="tabela-comp"><thead><tr><th>Loja</th><th>Preço</th><th></th></tr></thead><tbody>' +
        todasLojas.map(function (x) {
          return '<tr><td>' + esc(x.loja) + '</td><td><strong>' + C.brl(x.precoAtual) + '</strong></td>' +
            '<td><a href="' + esc(C.linkFinal(x)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">Ver ↗</a></td></tr>';
        }).join('') + '</tbody></table>';
    }

    var edicoes = C.outrasEdicoes(o, todas);
    var idsEd = edicoes.map(function (x) { return x.id; });
    var relacionados = todas.filter(function (x) { return x.genero === o.genero && x.id !== o.id && !x.preVenda && idsEd.indexOf(x.id) === -1; }).slice(0, 4);

    function cardEdicao(x) {
      var href = 'livro.html?id=' + encodeURIComponent(x.id);
      var pp = C.pct(x);
      return '<article class="card"><a class="card-capa" href="' + esc(href) + '">' + C.capaHTML(x) +
        (pp > 0 ? '<span class="fita">-' + pp + '%</span>' : '') + '</a>' +
        '<div class="card-corpo">' + (x.edicao ? '<span class="selo-edicao">' + esc(x.edicao) + '</span>' : '') +
        '<h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(x.titulo) + '</a></h3>' +
        '<p class="card-autor">' + esc([x.editora, x.loja].filter(Boolean).join(' · ')) + '</p>' +
        '<div class="preco-linha"><strong class="preco">' + C.brl(x.precoAtual) + '</strong>' +
        (x.precoCapa > x.precoAtual ? '<s class="preco-velho">' + C.brl(x.precoCapa) + '</s>' : '') + '</div>' +
        '<div class="card-acoes"><a class="btn btn-verde" href="' + esc(C.linkFinal(x)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">Ver oferta ↗</a></div>' +
        '</div></article>';
    }

    function cardMini(x) {
      var href = 'livro.html?id=' + encodeURIComponent(x.id);
      var pp = C.pct(x);
      return '<article class="card"><a class="card-capa" href="' + esc(href) + '">' + C.capaHTML(x) +
        (pp > 0 ? '<span class="fita">-' + pp + '%</span>' : '') + '</a>' +
        '<div class="card-corpo"><h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(x.titulo) + '</a></h3>' +
        '<p class="card-autor">' + esc(x.autor) + '</p>' +
        '<div class="preco-linha"><strong class="preco">' + C.brl(x.precoAtual) + '</strong></div></div></article>';
    }

    var menorBadge = (o.menorPreco && o.precoAtual <= o.menorPreco && p > 0)
      ? '<span class="menor-preco-tag">Menor preço registrado</span>'
      : '';

    el.innerHTML =
      '<nav class="migalha" aria-label="Você está em"><a href="index.html">Início</a> › ' +
      '<a href="index.html#ofertas">Ofertas</a> › ' + esc(o.titulo) + '</nav>' +
      '<section class="livro">' +
      '<div class="livro-capa">' + C.capaHTML(o) + '</div>' +
      '<div class="livro-info">' +
      '<span class="livro-genero">' + esc(o.genero) + (o.preVenda ? ' · Pré-venda' : '') + '</span>' +
      (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h1>' + esc(o.titulo) + '</h1>' +
      '<p class="livro-autor">por ' + esc(o.autor) + '</p>' +
      (C.serieDe(o) ? '<p class="serie-livro">📚 Série <a href="series.html?s=' + encodeURIComponent(C.semAcento(C.serieDe(o)).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')) + '">' + esc(C.serieDe(o)) + '</a> · ver todos os volumes</p>' : '') +
      '<div class="caixa-preco">' +
      '<div class="preco-linha"><strong class="preco">' + C.brl(o.precoAtual) + '</strong>' +
      (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + C.brl(o.precoCapa) + '</s>' : '') +
      (p > 0 ? '<span class="desc">-' + p + '%</span>' : '') + '</div>' +
      menorBadge +
      (o.aviso ? '<p class="aviso-oferta">⚠ ' + esc(o.aviso) + '</p>' : '') +
      '<p class="card-meta" style="margin-top:6px"><span class="loja loja-' + C.slugLoja(o.loja) + '">' + esc(o.loja) + '</span>' +
      '<span>' + esc(C.quando(o.atualizadoEm)) + '</span></p>' +
      '<a class="btn ' + (o.preVenda ? 'btn-vinho' : 'btn-verde') + '" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' +
      (o.preVenda ? 'Garantir na ' : 'Ver oferta na ') + esc(o.loja) + ' ↗</a>' +
      C.botaoColecaoHTML(o, true) +
      '<p class="nota">O preço final é sempre o mostrado na loja no momento da compra. Você não paga nada a mais por comprar pelo nosso link.</p>' +
      '</div>' +
      '<dl class="ficha">' +
      '<dt>Autor</dt><dd>' + esc(o.autor) + '</dd>' +
      (o.editora ? '<dt>Editora</dt><dd>' + esc(o.editora) + '</dd>' : '') +
      '<dt>Gênero</dt><dd>' + esc(o.genero) + '</dd>' +
      (o.isbn ? '<dt>ISBN</dt><dd>' + esc(o.isbn) + '</dd>' : '') +
      (o.preVenda ? '<dt>Chegada prevista</dt><dd>' + esc(C.dataBR(o.preVenda)) + '</dd>' : '') +
      '</dl>' + comparacao +
      '</div></section>' +
      (edicoes.length
        ? '<section class="secao" id="outras-edicoes"><div class="secao-topo"><div><h2 class="secao-tit">Outras edições deste livro</h2>' +
        '<p class="secao-sub">Mesma obra, com outra capa, editora ou acabamento. Escolha a que combina com a sua estante.</p></div></div>' +
        '<div class="grade">' + edicoes.map(cardEdicao).join('') + '</div></section>'
        : '') +
      (relacionados.length
        ? '<section class="secao"><div class="secao-topo"><h2 class="secao-tit">Mais em ' + esc(o.genero) + '</h2></div>' +
        '<div class="grade">' + relacionados.map(cardMini).join('') + '</div></section>'
        : '');

    C.marcarBotoes(el);
  }

  C.ready().then(render);
})();
