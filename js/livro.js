/* Página de detalhe do livro */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  function render() {
    // /livro/<nome>: o servidor informa o id; no PC (livro.html?id=) vem no endereço
    var mId = document.querySelector('meta[name="cdh-id"]');
    var id = mId ? mId.getAttribute('content') : new URLSearchParams(location.search).get('id');
    var todas = C.getOfertasPublicas();
    var o = todas.filter(function (x) { return x.id === id; })[0];
    var el = document.getElementById('conteudo');

    // texto montado pelo servidor (resposta, explore, comentário): fica na página depois do redesenho
    var extra = document.getElementById('ssr-extra');
    if (!o) {
      if (el.getAttribute('data-arquivo')) return;   // livro sem oferta agora: a página do servidor já está completa
      document.title = 'Livro não encontrado · Colecionador de Livros';
      el.innerHTML = '<div class="vazio" style="margin-top:30px"><strong>Livro não encontrado</strong>' +
        'Essa oferta pode ter saído do ar. <a href="index.html">Voltar para as ofertas</a>.</div>';
      return;
    }

    if (!mId) document.title = o.titulo + ' · Colecionador de Livros';   // no site, o título vem do servidor
    var p = C.pct(o);

    /* outras ofertas do mesmo livro (mesmo ISBN) */
    var iguais = o.isbn ? todas.filter(function (x) { return x.isbn === o.isbn && x.id !== o.id; }) : [];
    var comparacao = '';
    if (iguais.length) {
      var todasLojas = [o].concat(iguais).sort(function (a, b) { return a.precoAtual - b.precoAtual; });
      comparacao = '<table class="tabela-comp"><thead><tr><th>Loja</th><th>Preço</th><th></th></tr></thead><tbody>' +
        todasLojas.map(function (x) {
          return '<tr><td>' + esc(x.loja) + '</td><td><strong>' + (C.precoVencido(x) ? 'conferir' : C.brl(x.precoAtual)) + '</strong></td>' +
            '<td><a href="' + esc(C.linkFinal(x)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">Ver ↗</a></td></tr>';
        }).join('') + '</tbody></table>';
    }

    var edicoes = C.outrasEdicoes(o, todas);
    var idsEd = edicoes.map(function (x) { return x.id; });
    // "Você também pode gostar": mesmo autor e mesma série primeiro, depois o mesmo gênero (com mais desconto)
    var autor1 = String(o.autor || '').split(',')[0].trim(), serie = C.serieDe(o);
    var pontos = function (x) { return (serie && C.serieDe(x) === serie ? 4 : 0) + (autor1 && String(x.autor || '').split(',')[0].trim() === autor1 ? 3 : 0) + (x.genero === o.genero ? 1 : 0); };
    var relacionados = todas.filter(function (x) { return x.id !== o.id && !x.preVenda && idsEd.indexOf(x.id) === -1 && pontos(x) > 0; })
      .sort(function (a, b) { return pontos(b) - pontos(a) || C.pct(b) - C.pct(a); }).slice(0, 8);

    function cardEdicao(x) {
      var href = C.urlLivro(x);
      var vx = C.precoVencido(x), pp = vx ? 0 : C.pct(x);
      return '<article class="card"><a class="card-capa" href="' + esc(href) + '">' + C.capaHTML(x) +
        (pp > 0 ? '<span class="fita">-' + pp + '%</span>' : '') + '</a>' +
        '<div class="card-corpo">' + (x.edicao ? '<span class="selo-edicao">' + esc(x.edicao) + '</span>' : '') +
        '<h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(x.titulo) + '</a></h3>' +
        '<p class="card-autor">' + esc([x.editora, x.loja].filter(Boolean).join(' · ')) + '</p>' +
        (vx ? '<p class="preco-vencido">Preço a conferir na loja</p>' : '<div class="preco-linha"><strong class="preco">' + C.brl(x.precoAtual) + '</strong>' +
        (x.precoCapa > x.precoAtual ? '<s class="preco-velho">' + C.brl(x.precoCapa) + '</s>' : '') + '</div>') +
        '<div class="card-acoes"><a class="btn ' + (C.precoVencido(x) ? 'btn-claro' : 'btn-verde') + '" href="' + esc(C.linkFinal(x)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + esc(C.textoBotaoLoja(x, true)) + '</a></div>' +
        '</div></article>';
    }

    function cardMini(x) {
      var href = C.urlLivro(x);
      var vx = C.precoVencido(x), pp = vx ? 0 : C.pct(x);
      return '<article class="card"><a class="card-capa" href="' + esc(href) + '">' + C.capaHTML(x) +
        (pp > 0 ? '<span class="fita">-' + pp + '%</span>' : '') + '</a>' +
        '<div class="card-corpo"><h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(x.titulo) + '</a></h3>' +
        '<p class="card-autor">' + esc(x.autor) + '</p>' +
        (vx ? '<p class="preco-vencido">Preço a conferir</p>' : '<div class="preco-linha"><strong class="preco">' + C.brl(x.precoAtual) + '</strong></div>') + '</div></article>';
    }

    var bot = String(C.getConfig().telegramBot || '').replace(/^@/, '');
    var venc = C.precoVencido(o);
    var caixa = venc
      ? '<div class="caixa-preco" data-lugar="livro"><p class="preco-vencido">O preço deste livro não foi conferido nas últimas 24 horas.</p>' +
        '<a class="btn btn-verde btn-loja" id="cta-loja" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + esc(C.textoBotaoLoja(o)) + '</a>'
      : '<div class="caixa-preco" data-lugar="livro">' +
        '<div class="preco-linha"><strong class="preco">' + C.brl(o.precoAtual) + '</strong>' +
        (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + C.brl(o.precoCapa) + '</s>' : '') +
        (p > 0 ? '<span class="desc" title="sobre o preço de capa">-' + p + '%</span>' : '') + '</div>' +
        '<span class="selo-preco" id="selo-preco" hidden></span>' +
        (o.aviso ? '<p class="aviso-oferta">⚠ ' + esc(o.aviso) + '</p>' : '') +
        '<p class="aviso-loja">' + C.avisoPrecoLoja(o) + '</p>' +
        '<a class="btn ' + (o.preVenda ? 'btn-vinho' : 'btn-verde') + ' btn-loja" id="cta-loja" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' +
        esc(o.preVenda ? C.textoBotaoLoja(o) : 'Comprar por ' + C.brl(o.precoAtual) + ' na ' + o.loja + ' ↗') + '</a>';
    caixa += C.botaoColecaoHTML(o, true) +
      (bot ? '<a class="link-aviso" href="https://t.me/' + esc(bot) + '?start=a_' + esc(o.id) + '" target="_blank" rel="noopener" data-aviso-tg>🔔 Avisar quando baixar (pelo Telegram)</a>' : '') +
      '<p class="nota">Você não paga nada a mais por comprar pelo nosso link.</p>' +
      '</div>';

    el.innerHTML =
      '<nav class="migalha" aria-label="Você está em"><a href="index.html">Início</a> › ' +
      '<a href="index.html#ofertas">Ofertas</a> › ' + esc(o.titulo) + '</nav>' +
      '<section class="livro">' +
      '<div class="livro-capa">' + C.capaHTML(o) + '</div>' +
      '<div class="livro-info">' +
      '<div class="livro-cabeca">' +
      '<span class="livro-genero">' + esc(o.genero) + (o.preVenda ? ' · Pré-venda' : '') + '</span>' +
      (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h1>' + esc(o.titulo) + '</h1>' +
      '<p class="livro-autor">por ' + esc(o.autor) + '</p>' +
      (C.serieDe(o) ? '<p class="serie-livro">📚 Série <a href="' + C.urlSerie(C.serieDe(o)) + '">' + esc(C.serieDe(o)) + '</a> · ver todos os volumes</p>' : '') +
      '</div>' +
      caixa +
      '<dl class="ficha">' +
      '<dt>Autor</dt><dd>' + esc(o.autor) + '</dd>' +
      (o.editora ? '<dt>Editora</dt><dd>' + esc(o.editora) + '</dd>' : '') +
      '<dt>Gênero</dt><dd>' + esc(o.genero) + '</dd>' +
      (o.isbn ? '<dt>ISBN</dt><dd>' + esc(o.isbn) + '</dd>' : '') +
      (o.preVenda ? '<dt>Chegada prevista</dt><dd>' + esc(C.dataBR(o.preVenda)) + '</dd>' : '') +
      '</dl>' + comparacao +
      '<p class="avisar-preco"><button type="button" class="link-btn" data-preco-errado>Preço diferente na loja? Avise a gente</button><span class="avisar-preco-ok" hidden>Obrigado! Vamos conferir este preço.</span></p>' +
      '</div></section>' +
      (edicoes.length
        ? '<section class="secao" id="outras-edicoes"><div class="secao-topo"><div><h2 class="secao-tit">Outras edições deste livro</h2>' +
        '<p class="secao-sub">Mesma obra, com outra capa, editora ou acabamento. Escolha a que combina com a sua estante.</p></div></div>' +
        '<div class="grade">' + edicoes.map(cardEdicao).join('') + '</div></section>'
        : '') +
      (relacionados.length
        ? '<section class="secao" id="voce-tambem"><div class="secao-topo"><div><h2 class="secao-tit">Você também pode gostar</h2><p class="secao-sub">Do mesmo autor, da mesma série e do mesmo gênero, em oferta agora.</p></div></div>' +
        '<div class="grade">' + relacionados.map(cardMini).join('') + '</div></section>'
        : '');

    if (extra) el.appendChild(extra);
    var bErr = el.querySelector('[data-preco-errado]');
    if (bErr) bErr.addEventListener('click', function () {
      bErr.disabled = true;
      fetch('/api/pedidos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: ('[preço] ' + o.titulo + (o.edicao ? ' (' + o.edicao + ')' : '') + ' · ' + C.brl(o.precoAtual)).slice(0, 120) }) })
        .catch(function () {}).then(function () { bErr.hidden = true; bErr.nextElementSibling.hidden = false; });
    });
    C.marcarBotoes(el);
    graficoPreco(o);
    C.evento('ver_livro', venc ? 'vencido' : 'livro');
    var tg = el.querySelector('[data-aviso-tg]');
    if (tg) tg.addEventListener('click', function () { C.evento('aviso_telegram', 'livro'); });
    barraFixa(o, venc);
  }

  /* barra no rodapé (celular): aparece quando o botão principal sai da tela */
  function barraFixa(o, venc) {
    var cta = document.getElementById('cta-loja');
    if (!cta || !('IntersectionObserver' in window)) return;
    var velha = document.getElementById('barra-compra'); if (velha) velha.remove();
    var b = document.createElement('div');
    b.id = 'barra-compra'; b.className = 'barra-compra'; b.setAttribute('data-lugar', 'barra'); b.hidden = true;
    b.innerHTML = (venc ? '<span class="bc-preco"><small>Preço a conferir</small></span>'
      : '<span class="bc-preco"><strong>' + C.brl(o.precoAtual) + '</strong><small>' + C.quandoHTML(o) + '</small></span>') +
      '<a class="btn btn-verde" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + (venc ? 'Ver preço na ' : 'Ver na ') + esc(o.loja) + ' ↗</a>';
    document.body.appendChild(b);
    var celular = window.matchMedia('(max-width: 760px)');
    var visto = false;
    new IntersectionObserver(function (ent) {
      var mostrar = celular.matches && !ent[0].isIntersecting && ent[0].boundingClientRect.top < 0;
      b.hidden = !mostrar;
      document.body.classList.toggle('com-barra-compra', mostrar);
      if (mostrar && !visto) { visto = true; C.evento('barra_fixa_vista', 'livro', false); }
    }).observe(cta);
  }

  /* selo de preço: só quando o histórico prova o que ele diz */
  function seloPreco(o, h) {
    if (C.precoVencido(o) || !(o.precoAtual > 0) || !h.length) return null;
    var atual = o.precoAtual, eps = 0.005;
    var lim = new Date(Date.now() - 3 * 36e5 - 29 * 864e5).toISOString().slice(0, 10);
    var todos = h.map(function (x) { return x.preco; });
    var h30 = h.filter(function (x) { return x.dia >= lim; }).map(function (x) { return x.preco; });
    var minT = Math.min.apply(null, todos), maxT = Math.max.apply(null, todos);
    if (h.length >= 60 && atual <= minT + eps && maxT >= atual * 1.05) return { c: 'historico', t: '🏆 Menor preço histórico' };
    if (h30.length >= 14) {
      if (atual <= Math.min.apply(null, h30) + eps && Math.max.apply(null, h30) > atual + eps) return { c: 'menor30', t: '🔥 Menor preço em 30 dias' };
      var ord = h30.slice().sort(function (a, b) { return a - b; }), m = ord.length >> 1;
      var med = ord.length % 2 ? ord[m] : (ord[m - 1] + ord[m]) / 2;
      if (atual <= med * 0.9) return { c: 'desconto-real', t: 'Desconto real: ' + Math.round((1 - atual / med) * 100) + '% abaixo do preço normal' };
    }
    if (h.length >= 7 && atual <= minT + eps && maxT >= atual * 1.03) return { c: 'menor-desde', t: 'Menor preço desde ' + dataCurta(h[0].dia) };
    return null;
  }

  /* ---------- histórico de preço (registrado pelo servidor, 1 ponto por dia) ---------- */
  function dataCurta(d) { var p = d.split('-'); return p[2] + '/' + p[1]; }
  function graficoPreco(o) {
    if (/^(localhost|127\.)/.test(location.hostname) || location.protocol === 'file:') return;
    fetch('/api/estatisticas?id=' + encodeURIComponent(o.id), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var h = (d && d.historico || []).filter(function (x) { return x.preco > 0; });
        var selo = seloPreco(o, h), elSelo = document.getElementById('selo-preco');
        if (selo && elSelo) {
          elSelo.textContent = selo.t; elSelo.hidden = false; elSelo.className = 'selo-preco selo-' + selo.c;
          document.querySelectorAll('#cta-loja, #barra-compra a').forEach(function (a) { a.setAttribute('data-selo', selo.c); });
        }
        var info = document.querySelector('.livro-info');
        if (!info || !h.length) return;
        if (h.length < 7) {   // poucos dias: o gráfico diria pouco
          var p = document.createElement('p');
          p.className = 'hp-curto';
          p.textContent = 'Acompanhamos o preço deste livro desde ' + dataCurta(h[0].dia) + '. O gráfico aparece com 7 dias de registro.';
          info.appendChild(p);
          return;
        }
        var box = document.createElement('section');
        box.className = 'hist-preco';
        info.appendChild(box);
        desenharGrafico(box, h, o);
      }).catch(function () {});
  }
  function desenharGrafico(box, h, o) {
    // largura real da caixa: no celular o texto do gráfico não encolhe
    var W = Math.max(280, Math.min(720, (box.clientWidth || 560) - 14)), H = W < 420 ? 170 : 190, mE = 58, mD = 18, mT = 16, mB = 30;
    var precos = h.map(function (x) { return x.preco; });
    var min = Math.min.apply(null, precos), max = Math.max.apply(null, precos);
    var iMin = precos.indexOf(min);
    var folga = Math.max((max - min) * 0.15, max * 0.04);
    var y0 = Math.max(0, min - folga), y1 = max + folga;
    var X = function (i) { return mE + (W - mE - mD) * (h.length === 1 ? 0.5 : i / (h.length - 1)); };
    var Y = function (v) { return mT + (H - mT - mB) * (1 - (v - y0) / (y1 - y0)); };
    // degraus: o preço vale do dia em que foi visto até o dia seguinte
    var d = 'M' + X(0) + ' ' + Y(h[0].preco);
    for (var i = 1; i < h.length; i++) d += ' H' + X(i) + ' V' + Y(h[i].preco);
    var area = d + ' V' + (H - mB) + ' H' + X(0) + ' Z';
    var grade = [y0 + (y1 - y0) * 0.25, y0 + (y1 - y0) * 0.75].map(function (v) {
      return '<line x1="' + mE + '" x2="' + (W - mD) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="hp-grade"/>' +
        '<text x="' + (mE - 8) + '" y="' + (Y(v) + 4) + '" class="hp-eixo" text-anchor="end">' + C.brl(v).replace(',00', '') + '</text>';
    }).join('');
    var ult = h[h.length - 1];
    var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="hp-svg" role="img" aria-label="Gráfico do preço de ' + C.esc(o.titulo) +
      ': de ' + C.brl(h[0].preco) + ' em ' + dataCurta(h[0].dia) + ' a ' + C.brl(ult.preco) + ' em ' + dataCurta(ult.dia) + '">' +
      grade +
      '<line x1="' + mE + '" x2="' + (W - mD) + '" y1="' + (H - mB) + '" y2="' + (H - mB) + '" class="hp-base"/>' +
      '<path d="' + area + '" class="hp-area"/>' +
      '<path d="' + d + '" class="hp-linha"/>' +
      '<circle cx="' + X(iMin) + '" cy="' + Y(min) + '" r="5" class="hp-min"/>' +
      '<circle cx="' + X(h.length - 1) + '" cy="' + Y(ult.preco) + '" r="5" class="hp-atual"/>' +
      '<text x="' + mE + '" y="' + (H - 9) + '" class="hp-eixo">' + dataCurta(h[0].dia) + '</text>' +
      '<text x="' + (W - mD) + '" y="' + (H - 9) + '" class="hp-eixo" text-anchor="end">' + dataCurta(ult.dia) + '</text>' +
      '<line class="hp-mira" y1="' + mT + '" y2="' + (H - mB) + '" x1="0" x2="0" visibility="hidden"/>' +
      '<circle class="hp-ponto" r="5" visibility="hidden"/>' +
      '<rect x="' + mE + '" y="' + mT + '" width="' + (W - mE - mD) + '" height="' + (H - mT - mB) + '" fill="transparent" class="hp-alvo"/>' +
      '</svg>';
    var dias = h.length;
    box.innerHTML = '<h2 class="hp-tit">Histórico de preço</h2>' +
      (min === max
        ? '<p class="hp-resumo">Preço estável em <strong>' + C.brl(min) + '</strong> desde ' + dataCurta(h[0].dia) + ' · ' + dias + ' dias registrados</p>'
        : '<p class="hp-resumo">Menor preço: <strong>' + C.brl(min) + '</strong> em ' + dataCurta(h[iMin].dia) +
          ' · Maior: <strong>' + C.brl(max) + '</strong> · ' + dias + ' dias registrados</p>') +
      '<div class="hp-caixa">' + svg + '<div class="hp-dica" hidden></div></div>' +
      '<p class="hp-nota">Preço mais baixo visto em cada dia pelo Colecionador de Livros. O preço final é sempre o da loja.</p>';
    // passar o dedo ou o mouse mostra o preço de cada dia
    var el = box.querySelector('.hp-svg'), dica = box.querySelector('.hp-dica'), mira = box.querySelector('.hp-mira'), ponto = box.querySelector('.hp-ponto');
    function mover(ev) {
      var r = el.getBoundingClientRect();
      var cx = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * (W / r.width);
      var i = Math.max(0, Math.min(h.length - 1, Math.round((cx - mE) / ((W - mE - mD) / Math.max(1, h.length - 1)))));
      var x = X(i), y = Y(h[i].preco);
      mira.setAttribute('x1', x); mira.setAttribute('x2', x); mira.setAttribute('visibility', 'visible');
      ponto.setAttribute('cx', x); ponto.setAttribute('cy', y); ponto.setAttribute('visibility', 'visible');
      dica.innerHTML = '<span>' + dataCurta(h[i].dia) + '</span><strong>' + C.brl(h[i].preco) + '</strong>';
      dica.hidden = false;
      var px = x * (r.width / W), larg = dica.offsetWidth;
      dica.style.left = Math.max(0, Math.min(r.width - larg, px - larg / 2)) + 'px';
      dica.style.top = Math.max(0, y * (r.height / H) - 52) + 'px';
    }
    function sair() { mira.setAttribute('visibility', 'hidden'); ponto.setAttribute('visibility', 'hidden'); dica.hidden = true; }
    var alvo = box.querySelector('.hp-alvo');
    alvo.addEventListener('mousemove', mover); alvo.addEventListener('mouseleave', sair);
    alvo.addEventListener('touchstart', mover, { passive: true }); alvo.addEventListener('touchmove', mover, { passive: true }); alvo.addEventListener('touchend', sair);
  }

  C.ready().then(render);
})();
