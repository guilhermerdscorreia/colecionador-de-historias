/* Página inicial */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  var todas = [];
  var estado = { genero: 'Todos', ate30: false, q: '', ordem: 'populares' };

  var elChips = document.getElementById('chips');
  var elGrade = document.getElementById('grade');
  var elContagem = document.getElementById('contagem');
  var elTitulo = document.getElementById('titulo-ofertas');
  var elQ = document.getElementById('q');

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
      '<h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h3>' +
      '<p class="card-autor">' + esc(o.autor) + '</p>' +
      '<div class="preco-linha"><strong class="preco">' + C.brl(o.precoAtual) + '</strong>' +
      (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + C.brl(o.precoCapa) + '</s>' : '') + '</div>' +
      '<p class="card-meta"><span class="loja loja-' + C.slugLoja(o.loja) + '">' + esc(o.loja) + '</span>' +
      '<span>' + esc(C.quando(o.atualizadoEm)) + '</span></p>' +
      '<div class="card-acoes"><a class="btn btn-verde" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener">Ver oferta ↗</a>' +
      C.botaoColecaoHTML(o, false) + '</div>' +
      '</div></article>';
  }

  function ordenar(lista, ordem) {
    var l = lista.slice();
    if (ordem === 'descontos') l.sort(function (a, b) { return C.pct(b) - C.pct(a); });
    else if (ordem === 'menor') l.sort(function (a, b) { return a.precoAtual - b.precoAtual; });
    else if (ordem === 'recentes') l.sort(function (a, b) { return new Date(b.atualizadoEm) - new Date(a.atualizadoEm); });
    else l.sort(function (a, b) {
      return (b.destaque ? 1 : 0) - (a.destaque ? 1 : 0) || C.pct(b) - C.pct(a);
    });
    return l;
  }

  function filtrar() {
    var q = C.semAcento(estado.q.trim());
    return todas.filter(function (o) {
      if (estado.genero !== 'Todos' && o.genero !== estado.genero) return false;
      if (estado.ate30 && !(o.precoAtual <= 30)) return false;
      if (q) {
        var alvo = C.semAcento([o.titulo, o.autor, o.editora, o.isbn, o.genero].join(' '));
        if (alvo.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function renderChips() {
    var itens = [{ k: 'Todos', n: todas.length }, { k: 'ate30', n: todas.filter(function (o) { return o.precoAtual <= 30; }).length }];
    C.GENEROS.forEach(function (g) {
      var n = todas.filter(function (o) { return o.genero === g; }).length;
      if (n > 0) itens.push({ k: g, n: n });
    });
    elChips.innerHTML = itens.map(function (i) {
      var rotulo = i.k === 'ate30' ? 'Até R$ 30' : i.k;
      var ativo = i.k === 'ate30' ? estado.ate30 : (!estado.ate30 && estado.genero === i.k) || (estado.genero === i.k && i.k !== 'Todos');
      if (i.k === 'Todos') ativo = estado.genero === 'Todos' && !estado.ate30;
      return '<button type="button" class="chip" data-k="' + esc(i.k) + '" aria-pressed="' + ativo + '">' +
        esc(rotulo) + '<small>' + i.n + '</small></button>';
    }).join('');
  }

  function renderGrade() {
    var lista = ordenar(filtrar(), estado.ordem);
    var filtrando = estado.genero !== 'Todos' || estado.ate30 || estado.q.trim() !== '';
    elTitulo.textContent = estado.q.trim() ? 'Resultados da busca' : (filtrando ? 'Ofertas filtradas' : 'Todas as ofertas');
    elContagem.textContent = lista.length + (lista.length === 1 ? ' oferta encontrada' : ' ofertas encontradas');
    if (!lista.length) {
      elGrade.innerHTML = todas.length
        ? '<div class="vazio" style="grid-column:1/-1"><strong>Nenhum livro por aqui ainda</strong>Tente outro gênero ou termo de busca.</div>'
        : '<div class="vazio" style="grid-column:1/-1"><strong>Estamos garimpando as primeiras ofertas</strong>Volte em breve ou entre no nosso canal para ser avisado quando elas chegarem.</div>';
    } else {
      elGrade.innerHTML = lista.map(cardHTML).join('');
    }
    C.marcarBotoes(elGrade);
    document.getElementById('destaques').hidden = filtrando || !document.getElementById('grade-destaques').children.length;
  }

  function renderDestaques() {
    var d = ordenar(todas.filter(function (o) { return o.destaque && !o.preVenda; }), 'descontos').slice(0, 4);
    document.getElementById('grade-destaques').innerHTML = d.map(cardHTML).join('');
  }

  function renderLancamentos() {
    var l = todas.filter(function (o) { return o.preVenda; })
      .sort(function (a, b) { return a.preVenda < b.preVenda ? -1 : 1; });
    var sec = document.getElementById('lancamentos');
    sec.hidden = !l.length;
    document.getElementById('lista-lancamentos').innerHTML = l.map(function (o) {
      var href = 'livro.html?id=' + encodeURIComponent(o.id);
      return '<article class="linha">' +
        '<a class="linha-capa" href="' + esc(href) + '" aria-hidden="true" tabindex="-1">' + C.capaHTML(o) + '</a>' +
        '<div class="linha-info"><h3><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h3>' +
        '<p>' + esc(o.autor) + ' · ' + esc(o.editora) + '</p>' +
        '<span class="linha-chegada">Pré-venda · chega ' + esc(C.dataBR(o.preVenda)) + '</span></div>' +
        '<div class="linha-preco"><strong>' + C.brl(o.precoAtual) + '</strong><span>na ' + esc(o.loja) + ' · ' + esc(C.quando(o.atualizadoEm)) + '</span></div>' +
        '<a class="btn btn-vinho" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener">Garantir ↗</a>' +
        '</article>';
    }).join('');
  }

  function renderCanais() {
    var cfg = C.getConfig();
    var html = '';
    html += cfg.whatsapp
      ? '<a class="btn" href="' + esc(cfg.whatsapp) + '" target="_blank" rel="noopener">Canal no WhatsApp</a>'
      : '<a class="btn" href="#" aria-disabled="true">WhatsApp (em breve)</a>';
    html += cfg.telegram
      ? '<a class="btn" href="' + esc(cfg.telegram) + '" target="_blank" rel="noopener">Canal no Telegram</a>'
      : '<a class="btn" href="#" aria-disabled="true">Telegram (em breve)</a>';
    document.getElementById('canais-btns').innerHTML = html;
  }

  elChips.addEventListener('click', function (e) {
    var b = e.target.closest('.chip');
    if (!b) return;
    var k = b.getAttribute('data-k');
    if (k === 'ate30') { estado.ate30 = !estado.ate30; }
    else { estado.genero = k; if (k === 'Todos') estado.ate30 = false; }
    renderChips(); renderGrade();
  });

  document.getElementById('ordem').addEventListener('change', function (e) {
    estado.ordem = e.target.value; renderGrade();
  });

  elQ.addEventListener('input', function () { estado.q = elQ.value; renderGrade(); });

  document.getElementById('form-busca').addEventListener('submit', function (e) {
    e.preventDefault();
    estado.q = elQ.value;
    renderGrade();
    document.getElementById('ofertas').scrollIntoView({ behavior: 'smooth' });
  });

  function renderSpotlight() {
    var candidatos = todas.filter(function (o) { return !o.preVenda && C.pct(o) > 0; });
    var sec = document.getElementById('spotlight');
    if (!candidatos.length) { sec.hidden = true; return; }
    candidatos.sort(function (a, b) {
      return (b.destaque ? 1 : 0) - (a.destaque ? 1 : 0) || C.pct(b) - C.pct(a);
    });
    var o = candidatos[0];
    var p = C.pct(o);
    var href = 'livro.html?id=' + encodeURIComponent(o.id);
    sec.hidden = false;
    document.getElementById('spot-oferta').innerHTML =
      '<a class="spot-capa" href="' + esc(href) + '" aria-label="Ver detalhes de ' + esc(o.titulo) + '">' + C.capaHTML(o) +
      '<svg class="estrela" viewBox="-4 -4 108 108" role="img" aria-label="' + p + ' por cento de desconto">' +
      '<polygon points="98.1,50.0 88.4,57.6 93.8,68.2 81.9,71.3 85.1,85.1 70.8,81.2 68.8,95.5 57.1,85.6 50.0,96.8 42.8,86.2 30.9,96.1 29.0,81.4 16.0,84.0 18.1,71.3 4.9,68.7 13.5,57.3 -0.4,50.0 12.0,42.4 5.9,31.7 18.2,28.7 15.3,15.3 28.1,17.2 30.8,3.7 42.7,13.5 50.0,-1.4 57.1,14.2 68.6,5.1 71.7,17.6 83.4,16.6 81.6,28.9 93.2,32.1 87.9,42.5" fill="#F6D32D"/>' +
      '<text x="50" y="57" text-anchor="middle" font-family="Playfair Display, serif" font-weight="900" font-size="22" fill="#111" transform="rotate(14 50 50)">-' + p + '%</text></svg></a>' +
      '<div class="spot-info">' +
      '<div class="spot-kicker"><span class="spot-badge">OFERTA DO DIA</span><span class="spot-when">' + esc(C.quando(o.atualizadoEm)) + '</span></div>' +
      '<span class="spot-meta">' + esc(o.editora || o.autor) + ' · ' + esc(o.loja) + '</span>' +
      '<h2 class="spot-titulo"><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h2>' +
      '<p class="spot-autor">' + esc(o.autor) + '</p>' +
      '<div class="spot-preco"><strong>' + C.brl(o.precoAtual) + '</strong><span>de <s>' + C.brl(o.precoCapa) + '</s></span></div>' +
      '<div class="spot-acoes"><a class="spot-cta" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener">Ver na ' + esc(o.loja) + ' ↗</a>' +
      C.botaoColecaoHTML(o, true) + '</div></div>';
  }

  function iniciar() {
    todas = C.getOfertasPublicas();
    var vazio = document.getElementById('aviso-vazio');
    if (vazio) vazio.hidden = todas.length > 0 || !C.IS_LOCAL;
    renderSpotlight();
    renderDestaques();
    renderChips();
    renderGrade();
    renderLancamentos();
    renderCanais();
    C.marcarBotoes();
  }

  C.ready().then(iniciar);
})();
