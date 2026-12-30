/* Página inicial */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  var todas = [];
  var estado = { genero: 'Todos', teto: 0, ultimoTeto: 30, q: '', ordem: 'populares', formato: '', descMin: 0 };
  /* formato pela edição, pelo título e pela categoria: capa dura, luxo, box, bolso, especial */
  var FORMATOS = {
    'capa-dura': function (t, o) { return /capa dura/.test(t); },
    'luxo': function (t, o) { return /luxo/.test(t); },
    'box': function (t, o) { return o.genero === 'Box e coleções' || /\bbox\b|colecao completa|kit /.test(t); },
    'bolso': function (t, o) { return /bolso|pocket/.test(t); },
    'especial': function (t, o) { return /especial|comemorativa|colecionador|ilustrad/.test(t); }
  };
  function textoFormato(o) { return C.semAcento([o.edicao, o.titulo].join(' ')); }   // teto 0 = sem limite de preço

  var elChips = document.getElementById('chips');
  var elGrade = document.getElementById('grade');
  var elContagem = document.getElementById('contagem');
  var elTitulo = document.getElementById('titulo-ofertas');
  var elQ = document.getElementById('q');

  var est = null;   // estatísticas do servidor (chegam depois das ofertas)
  function cardHTML(o) {
    var venc = C.precoVencido(o);
    var p = venc ? 0 : C.pct(o);
    var href = C.urlLivro(o);
    var menor = !venc && C.menorEm30(o, est);
    return '<article class="card' + (venc ? ' card-vencido' : '') + '">' +
      '<a class="card-capa" href="' + esc(href) + '" aria-label="Ver detalhes de ' + esc(o.titulo) + '">' +
      C.capaHTML(o) +
      (p > 0 ? '<span class="fita">-' + p + '%</span>' : '') +
      (o.preVenda ? '<span class="tag-pre">Pré-venda</span>' : (C.ehNovo(o) ? '<span class="tag-pre tag-novo">Novo</span>' : '')) +
      (menor ? '<span class="tag-menor">🔥 Menor preço em 30 dias</span>' : '') +
      '</a>' +
      '<div class="card-corpo">' +
      (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h3>' +
      '<p class="card-autor">' + esc(o.autor) + '</p>' +
      (venc
        ? '<p class="preco-vencido">Preço a conferir na loja</p>'
        : '<div class="preco-linha"><strong class="preco">' + C.brl(o.precoAtual) + '</strong>' +
          (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + C.brl(o.precoCapa) + '</s>' : '') + '</div>' +
          (o.aviso ? '<p class="aviso-oferta">⚠ ' + esc(o.aviso) + '</p>' : '') +
          (est && est.cliques1 && est.cliques1[o.id] >= 5 ? '<p class="cliques-hoje">🔥 ' + est.cliques1[o.id] + ' cliques hoje</p>' : '') +
          '<p class="card-meta">' + esc(o.loja) + ' · ' + C.quandoHTML(o, 'quando', true) + '</p>') +
      '<div class="card-acoes"><a class="btn ' + (venc ? 'btn-claro' : 'btn-verde') + '" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer"' +
      (menor ? ' data-selo="menor30"' : '') + '>' + esc(C.textoBotaoLoja(o, true)) + '</a>' +
      C.botaoColecaoHTML(o, false) + '</div>' +
      '</div></article>';
  }

  function ordenar(lista, ordem) {
    var l = lista.slice();
    var v = function (o) { return C.precoVencido(o) ? 1 : 0; };
    if (ordem === 'descontos') l.sort(function (a, b) { return v(a) - v(b) || C.pct(b) - C.pct(a); });
    else if (ordem === 'menor') l.sort(function (a, b) { return v(a) - v(b) || a.precoAtual - b.precoAtual; });
    else if (ordem === 'recentes') l.sort(function (a, b) { return new Date(b.atualizadoEm) - new Date(a.atualizadoEm); });
    else l.sort(function (a, b) {
      return v(a) - v(b) || (b.destaque ? 1 : 0) - (a.destaque ? 1 : 0) || C.pct(b) - C.pct(a);
    });
    return l;
  }

  function filtrar() {
    var q = C.semAcento(estado.q.trim());
    return todas.filter(function (o) {
      if (estado.genero !== 'Todos' && o.genero !== estado.genero) return false;
      // sem preço na tela (vencido), a oferta não entra nos filtros de preço e de desconto
      if ((estado.teto || estado.descMin) && C.precoVencido(o)) return false;
      if (estado.teto && !(o.precoAtual <= estado.teto)) return false;
      if (estado.formato && !FORMATOS[estado.formato](textoFormato(o), o)) return false;
      if (estado.descMin && C.pct(o) < estado.descMin) return false;
      if (q) {
        var alvo = C.semAcento([o.titulo, o.autor, o.editora, o.isbn, o.genero].join(' '));
        if (alvo.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  /* barra de filtros: "Todos" (limpa tudo), "Até R$ 30" (liga/desliga) e o seletor de categoria; os dois filtros se combinam (E) */
  function rotuloTeto(t) { return 'Até ' + C.brl(t).replace(',00', ''); }

  function renderChips() {
    var noTeto = function (t) { return function (o) { return !C.precoVencido(o) && o.precoAtual <= t; }; };
    var base = estado.teto ? todas.filter(noTeto(estado.teto)) : todas;   // as contagens das categorias respeitam o teto de preço
    var sel = document.getElementById('f-cat');
    var opcoes = ['<option value="Todos">Todas as categorias (' + base.length + ')</option>'];
    C.GENEROS.forEach(function (g) {
      var total = todas.filter(function (o) { return o.genero === g; }).length;
      if (!total) return;                                        // só categorias que existem nas ofertas
      var n = base.filter(function (o) { return o.genero === g; }).length;
      opcoes.push('<option value="' + esc(g) + '">' + esc(g) + ' (' + n + ')</option>');
    });
    sel.innerHTML = opcoes.join('');
    sel.value = estado.genero;
    if (sel.value !== estado.genero) { estado.genero = 'Todos'; sel.value = 'Todos'; }
    sel.classList.toggle('ativo', estado.genero !== 'Todos');
    var noGenero = estado.genero === 'Todos' ? todas : todas.filter(function (o) { return o.genero === estado.genero; });
    // pílula de preço: ativa mostra o teto escolhido; neutra mostra o atalho "Até R$ 30"
    var tetoMostrado = estado.teto || 30;
    var bP = document.getElementById('f-ate30');
    bP.setAttribute('aria-pressed', String(!!estado.teto));
    document.getElementById('chip-preco').setAttribute('aria-pressed', String(!!estado.teto));
    document.getElementById('f-preco-rot').textContent = rotuloTeto(tetoMostrado);
    document.getElementById('f-preco-n').textContent = noGenero.filter(noTeto(tetoMostrado)).length;
    var itens = document.querySelectorAll('#preco-menu [data-teto]');
    for (var i = 0; i < itens.length; i++) {
      var t = Number(itens[i].getAttribute('data-teto'));
      itens[i].setAttribute('aria-checked', String(t === estado.teto));
      var n = t ? noGenero.filter(noTeto(t)).length : noGenero.length;
      itens[i].innerHTML = esc(t ? rotuloTeto(t) : 'Qualquer preço') + '<small>' + n + '</small>';
    }
    var bT = document.getElementById('f-todos');
    bT.setAttribute('aria-pressed', String(estado.genero === 'Todos' && !estado.teto && !estado.formato && !estado.descMin));
    bT.innerHTML = 'Todos<small>' + todas.length + '</small>';
  }

  function limparFiltros() {
    estado.genero = 'Todos'; estado.teto = 0; estado.formato = ''; estado.descMin = 0;
    var ff = document.getElementById('f-formato'), fd = document.getElementById('f-desc');
    if (ff) ff.value = ''; if (fd) fd.value = '0';
    renderChips(); renderGrade();
  }

  /* mostra 12 ofertas por vez (fecha certinho em 4, 3 ou 2 colunas); qualquer mudança de filtro volta para as 12 primeiras */
  var POR_VEZ = 12;
  var mostrando = POR_VEZ;
  function renderGrade(mais) {
    var antes = mostrando;
    mostrando = mais ? mostrando + POR_VEZ : POR_VEZ;
    var lista = ordenar(filtrar(), estado.ordem);
    var filtrando = estado.genero !== 'Todos' || !!estado.teto || !!estado.formato || !!estado.descMin || estado.q.trim() !== '';
    elTitulo.textContent = estado.q.trim() ? 'Resultados da busca' : (filtrando ? 'Ofertas filtradas' : 'Todas as ofertas');
    elContagem.textContent = lista.length + (lista.length === 1 ? ' oferta encontrada' : ' ofertas encontradas');
    if (!lista.length) {
      var partes = [];
      if (estado.genero !== 'Todos') partes.push('em ' + estado.genero);
      if (estado.teto) partes.push(rotuloTeto(estado.teto).toLowerCase());
      var msgVazio = estado.q.trim()
        ? 'Nenhuma oferta encontrada para "' + esc(estado.q.trim()) + '"' + (partes.length ? ' ' + esc(partes.join(' ')) : '') + '.'
        : 'Nenhuma oferta encontrada' + (partes.length ? ' ' + esc(partes.join(' ')) : '') + ' agora.';
      elGrade.innerHTML = todas.length
        ? '<div class="vazio" style="grid-column:1/-1"><strong>' + msgVazio + '</strong>' +
          (filtrando ? '<button type="button" class="btn btn-verde" id="btn-limpar-filtros" style="margin-top:12px">Limpar filtros</button>' : 'Tente outro termo de busca.') + '</div>'
        : '<div class="vazio" style="grid-column:1/-1"><strong>Estamos garimpando as primeiras ofertas</strong>Volte em breve ou entre no nosso canal para ser avisado quando elas chegarem.</div>';
    } else {
      elGrade.innerHTML = lista.slice(0, mostrando).map(cardHTML).join('');
    }
    var restantes = Math.max(0, lista.length - mostrando);
    document.getElementById('ver-mais').hidden = !restantes;
    document.getElementById('btn-ver-mais').textContent = 'Ver mais ofertas (' + restantes + (restantes === 1 ? ' restante)' : ' restantes)');
    if (mais) {   // leva o foco para a primeira oferta nova (teclado e leitor de tela)
      var novo = elGrade.children[antes] && elGrade.children[antes].querySelector('a');
      if (novo) novo.focus({ preventScroll: true });
    }
    C.marcarBotoes(elGrade);
    document.getElementById('destaques').hidden = filtrando || !document.getElementById('grade-destaques').children.length;
  }

  function renderDestaques() {
    var d = ordenar(todas.filter(function (o) { return o.destaque && !o.preVenda && !C.precoVencido(o); }), 'descontos').slice(0, 4);
    document.getElementById('grade-destaques').innerHTML = d.map(cardHTML).join('');
  }

  function renderLancamentos() {
    var l = todas.filter(function (o) { return o.preVenda; })
      .sort(function (a, b) { return a.preVenda < b.preVenda ? -1 : 1; });
    var sec = document.getElementById('lancamentos');
    sec.hidden = false;
    if (!l.length) {   // sem pré-venda agora: a seção continua lá (o menu leva até ela) com um aviso útil
      document.getElementById('lista-lancamentos').innerHTML =
        '<div class="vazio lanc-vazio"><strong>Nenhuma pré-venda com bom preço agora.</strong>' +
        '<p>Quando um lançamento entrar em pré-venda com desconto, ele aparece aqui e avisamos nos canais. ' +
        'Quer um lançamento específico? <a href="#pedir">Peça aqui</a> ou siga o <a href="#canais">WhatsApp e o Telegram</a>.</p></div>';
    } else
    document.getElementById('lista-lancamentos').innerHTML = l.map(function (o) {
      var href = C.urlLivro(o);
      return '<article class="linha">' +
        '<a class="linha-capa" href="' + esc(href) + '" aria-hidden="true" tabindex="-1">' + C.capaHTML(o) + '</a>' +
        '<div class="linha-info"><h3><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h3>' +
        '<p>' + esc(o.autor) + ' · ' + esc(o.editora) + '</p>' +
        '<span class="linha-chegada">Pré-venda · chega ' + esc(C.dataBR(o.preVenda)) + '</span></div>' +
        (C.precoVencido(o) ? '<div class="linha-preco"><span>preço a conferir na ' + esc(o.loja) + '</span></div>'
          : '<div class="linha-preco"><strong>' + C.brl(o.precoAtual) + '</strong><span>na ' + esc(o.loja) + ' · ' + C.quandoHTML(o) + '</span></div>') +
        '<a class="btn btn-vinho" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + (C.precoVencido(o) ? 'Ver na ' + esc(o.loja) + ' ↗' : 'Reservar ↗') + '</a>' +
        '</article>';
    }).join('');
  }

  function renderCanais() {
    var cfg = C.getConfig();
    function botao(url, classe, icone, texto, breve) {
      if (url) return '<a class="canal-btn ' + classe + '" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer"><span class="canal-ico">' + icone + '</span>' + texto + '</a>';
      return '<span class="canal-btn canal-breve" aria-disabled="true"><span class="canal-ico">' + icone + '</span>' + breve + '</span>';
    }
    document.getElementById('canais-btns').innerHTML =
      botao(cfg.whatsapp, 'canal-wa', C.ICONE_WA, 'Entrar no WhatsApp', 'WhatsApp em breve') +
      botao(cfg.telegram, 'canal-tg', C.ICONE_TG, 'Entrar no Telegram', 'Telegram em breve');
  }

  // medição: a grade de ofertas apareceu na tela (uma vez por visita)
  if ('IntersectionObserver' in window && elGrade) {
    var obsGrade = new IntersectionObserver(function (ent) {
      if (ent.some(function (e) { return e.isIntersecting; })) { C.evento('ver_grade', 'inicio', true); obsGrade.disconnect(); }
    });
    obsGrade.observe(elGrade);
  }

  document.getElementById('f-todos').addEventListener('click', function () {
    if (estado.q.trim()) { estado.q = ''; elQ.value = ''; }
    limparFiltros();
  });
  /* pílula de preço: o texto liga/desliga (padrão "Até R$ 30"); a seta ▾ abre o menu de faixas */
  var menuPreco = document.getElementById('preco-menu');
  var setaPreco = document.getElementById('f-preco-seta');
  function abrirMenuPreco(abrir) {
    menuPreco.hidden = !abrir;
    setaPreco.setAttribute('aria-expanded', String(abrir));
    if (abrir) { var at = menuPreco.querySelector('[aria-checked="true"]') || menuPreco.querySelector('[data-teto]'); at.focus(); }
  }
  function aplicarTeto(t) {
    estado.teto = t > 0 ? Math.round(t * 100) / 100 : 0;
    if (estado.teto) estado.ultimoTeto = estado.teto;
    abrirMenuPreco(false);
    renderChips(); renderGrade();
  }
  document.getElementById('f-ate30').addEventListener('click', function () {
    aplicarTeto(estado.teto ? 0 : 30);     // liga com "Até R$ 30" (padrão) ou desliga, mantendo a categoria
  });
  setaPreco.addEventListener('click', function () { abrirMenuPreco(menuPreco.hidden); });
  menuPreco.addEventListener('click', function (e) {
    var b = e.target.closest('[data-teto]');
    if (b) aplicarTeto(Number(b.getAttribute('data-teto')));
  });
  document.getElementById('preco-outro').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = parseFloat(String(document.getElementById('preco-outro-v').value).replace(',', '.'));
    if (v > 0) { aplicarTeto(v); document.getElementById('preco-outro-v').value = ''; }
  });
  document.addEventListener('click', function (e) {
    if (!menuPreco.hidden && !e.target.closest('#preco-filtro')) abrirMenuPreco(false);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !menuPreco.hidden) { abrirMenuPreco(false); setaPreco.focus(); }
  });
  document.getElementById('f-cat').addEventListener('change', function (e) {
    estado.genero = e.target.value;        // mantém o teto de preço como estiver
    renderChips(); renderGrade();
  });
  elGrade.addEventListener('click', function (e) {
    if (e.target.id !== 'btn-limpar-filtros') return;
    if (estado.q.trim()) { estado.q = ''; elQ.value = ''; }
    limparFiltros();
  });

  document.getElementById('f-formato').addEventListener('change', function (e) { estado.formato = e.target.value; renderChips(); renderGrade(); });
  document.getElementById('f-desc').addEventListener('change', function (e) { estado.descMin = Number(e.target.value) || 0; renderChips(); renderGrade(); });
  document.getElementById('ordem').addEventListener('change', function (e) {
    estado.ordem = e.target.value; renderGrade();
  });

  elQ.addEventListener('input', function () { estado.q = elQ.value; renderGrade(); });
  document.getElementById('btn-ver-mais').addEventListener('click', function () { renderGrade(true); });

  /* celular: a lupa do topo abre a busca do banner */
  function abrirBusca(e) {
    if (e) e.preventDefault();
    document.body.classList.add('busca-aberta');
    var f = document.getElementById('form-busca');
    if (f) { f.scrollIntoView({ block: 'center' }); setTimeout(function () { elQ && elQ.focus(); }, 50); }
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('.mob-busca');
    if (a) abrirBusca(e);
  });
  if (/[?&]busca=1/.test(location.search)) setTimeout(abrirBusca, 300);
  /* vindo da busca do topo de outra página: index.html?q=duna */
  var qUrl = (location.search.match(/[?&]q=([^&]*)/) || [])[1];
  if (qUrl) {
    try { qUrl = decodeURIComponent(qUrl.replace(/\+/g, ' ')); } catch (e2) {}
    elQ.value = qUrl; estado.q = qUrl;
    setTimeout(function () { renderGrade(); document.getElementById('ofertas').scrollIntoView(); }, 50);
  }

  document.getElementById('form-busca').addEventListener('submit', function (e) {
    e.preventDefault();
    estado.q = elQ.value;
    renderGrade();
    document.getElementById('ofertas').scrollIntoView({ behavior: 'smooth' });
  });

  function renderSpotlight() {
    var sec = document.getElementById('spotlight');
    var elOferta = document.getElementById('spot-oferta');
    var elBalao = document.getElementById('spot-balao');
    sec.hidden = false;

    // Oferta do dia: só com preço conferido há pouco (12 h; se não houver, até o prazo de validade)
    var frescas = function (h) { return todas.filter(function (o) { return !o.preVenda && C.idadeHoras(o) <= h; }); };
    var candidatos = frescas(12);
    if (!candidatos.length) candidatos = frescas(C.HORAS_VALIDADE);

    if (!candidatos.length) {
      elOferta.className = 'spot-oferta spot-vazio';
      if (elBalao) elBalao.innerHTML = '<small>TÔ DE OLHO!</small><strong>Garimpando descontos!!</strong>';
      elOferta.innerHTML =
        '<div class="spot-info">' +
        '<div class="spot-kicker"><span class="spot-badge">OFERTA DO DIA</span><span class="spot-when">preço conferido</span></div>' +
        '<h2 class="spot-titulo" style="margin-top:12px">Garimpando as melhores promoções de hoje</h2>' +
        '<p class="spot-autor" style="margin-top:8px">As próximas ofertas de livros verificadas entram aqui em instantes. Entre nos nossos canais para receber o aviso na hora!</p>' +
        '<div class="spot-acoes" style="margin-top:18px">' +
        '<a class="spot-cta" href="#canais">Entrar nos canais ↓</a>' +
        (C.IS_LOCAL ? '<a class="btn btn-claro" style="color:#fff;border-color:#666" href="admin.html">Cadastrar ofertas no painel →</a>' : '') +
        '</div></div>';
      return;
    }

    elOferta.className = 'spot-oferta';
    if (elBalao) elBalao.innerHTML = '<small>ACHEI!</small><strong>Tá barato demais!!</strong>';
    candidatos.sort(function (a, b) {
      return (b.destaque ? 1 : 0) - (a.destaque ? 1 : 0) || C.pct(b) - C.pct(a);
    });
    var o = candidatos[0];
    idSpot = o.id;
    var p = C.pct(o);
    var href = C.urlLivro(o);
    var estrela = p > 0
      ? '<svg class="estrela" viewBox="-4 -4 108 108" role="img" aria-label="' + p + ' por cento de desconto">' +
        '<polygon points="98.1,50.0 88.4,57.6 93.8,68.2 81.9,71.3 85.1,85.1 70.8,81.2 68.8,95.5 57.1,85.6 50.0,96.8 42.8,86.2 30.9,96.1 29.0,81.4 16.0,84.0 18.1,71.3 4.9,68.7 13.5,57.3 -0.4,50.0 12.0,42.4 5.9,31.7 18.2,28.7 15.3,15.3 28.1,17.2 30.8,3.7 42.7,13.5 50.0,-1.4 57.1,14.2 68.6,5.1 71.7,17.6 83.4,16.6 81.6,28.9 93.2,32.1 87.9,42.5" fill="#F6D32D"/>' +
        '<text x="50" y="57" text-anchor="middle" font-family="Playfair Display, serif" font-weight="900" font-size="22" fill="#111" transform="rotate(14 50 50)">-' + p + '%</text></svg>'
      : '';
    var precoAntigo = o.precoCapa > o.precoAtual ? '<span>de <s>' + C.brl(o.precoCapa) + '</s></span>' : '';
    elOferta.innerHTML =
      '<a class="spot-capa" href="' + esc(href) + '" aria-label="Ver detalhes de ' + esc(o.titulo) + '">' + C.capaHTML(o) + estrela + '</a>' +
      '<div class="spot-info">' +
      '<div class="spot-kicker"><span class="spot-badge">' + (o.preVenda ? 'PRÉ-VENDA EM DESTAQUE' : 'OFERTA DO DIA') + '</span><span class="spot-when">' + esc(C.quando(o.atualizadoEm)) + '</span></div>' +
      '<span class="spot-meta">' + esc(o.editora || o.autor) + ' · ' + esc(o.loja) + '</span>' +
      (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h2 class="spot-titulo"><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h2>' +
      '<p class="spot-autor">' + esc(o.autor) + '</p>' +
      '<div class="spot-preco"><strong>' + C.brl(o.precoAtual) + '</strong>' + precoAntigo + '</div>' +
      (C.menorEm30(o, est) ? '<span class="tag-menor tag-menor-spot">🔥 Menor preço dos últimos 30 dias</span>' : '') +
      (o.aviso ? '<p class="aviso-oferta aviso-escuro">⚠ ' + esc(o.aviso) + '</p>' : '') +
      '<div class="spot-acoes"><a class="spot-cta" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer"' + (C.menorEm30(o, est) ? ' data-selo="menor30"' : '') + '>' + esc(C.textoBotaoLoja(o)) + '</a>' +
      C.botaoColecaoHTML(o, true) + '</div></div>';
  }

  /* faixa que corre com os maiores descontos do momento */
  function renderFaixa() {
    var el = document.getElementById('faixa-ofertas');
    if (!el) return;
    var l = todas.filter(function (o) { return C.pct(o) >= 30 && !o.preVenda && !C.precoVencido(o); })
      .sort(function (a, b) { return C.pct(b) - C.pct(a); }).slice(0, 14);
    el.hidden = l.length < 4;
    if (el.hidden) return;
    var itens = l.map(function (o) {
      return '<a href="' + C.urlLivro(o) + '\"><span class="fx-tit">' + esc(o.titulo) + '</span>' +
        '<span class="fx-pct">-' + C.pct(o) + '%</span></a><span class="fx-sep" aria-hidden="true">★</span>';
    }).join('');
    // duas cópias seguidas: a animação anda metade e recomeça sem emenda
    el.innerHTML = '<div class="fx-trilho"><div class="fx-grupo">' + itens + '</div><div class="fx-grupo" aria-hidden="true">' + itens + '</div></div>';
    var dur = Math.max(30, l.length * 5);
    el.querySelector('.fx-trilho').style.animationDuration = dur + 's';
  }

  /* "Em alta agora": os livros mais clicados hoje e ontem (contagem real do site) */
  function renderEmAlta() {
    var sec = document.getElementById('em-alta');
    if (!sec) return;
    var c = est && est.cliques2 || {};
    var l = todas.filter(function (o) { return c[o.id] > 0 && !C.precoVencido(o); })
      .sort(function (a, b) { return c[b.id] - c[a.id] || C.pct(b) - C.pct(a); }).slice(0, 10);
    sec.hidden = l.length < 3;
    if (sec.hidden) return;
    document.getElementById('lista-em-alta').innerHTML = l.map(function (o, i) {
      var href = C.urlLivro(o), p = C.pct(o);
      return '<li><a href="' + esc(href) + '"><span class="ea-n">' + (i + 1) + '</span>' +
        '<span class="ea-capa">' + C.capaHTML(o) + '</span>' +
        '<span class="ea-info"><strong>' + esc(o.titulo) + '</strong><small>' + esc(o.autor) + '</small>' +
        '<span class="ea-preco">' + C.brl(o.precoAtual) + (p > 0 ? ' <em>-' + p + '%</em>' : '') + '</span></span></a></li>';
    }).join('');
  }

  var idSpot = null;
  /* carrossel "Acabaram de chegar": a ordem do arquivo é a de cadastro (as novas entram no começo) */
  function renderRecentes() {
    var sec = document.getElementById('recentes');
    if (!sec) return;
    var l = todas.filter(function (o) { return o.id !== idSpot && !o.preVenda && !C.precoVencido(o); }).slice(0, 10);
    sec.hidden = l.length < 4;
    var el = document.getElementById('carrossel-recentes');
    el.innerHTML = l.map(cardHTML).join('');
    var setas = sec.querySelectorAll('.seta');
    for (var i = 0; i < setas.length; i++) {
      setas[i].onclick = function () {
        var card = el.querySelector('.card');
        var passo = card ? card.getBoundingClientRect().width + 18 : 240;
        el.scrollBy({ left: passo * 2 * Number(this.getAttribute('data-dir')), behavior: 'smooth' });
      };
    }
  }

  /* "Não achou? Peça um livro": envia só o texto, sem dados pessoais */
  (function () {
    var form = document.getElementById('form-pedir');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var campo = document.getElementById('pedir-texto'), msg = document.getElementById('pedir-msg');
      var texto = campo.value.trim();
      if (texto.length < 3) return;
      var btn = form.querySelector('button'); btn.disabled = true;
      var base = C.IS_LOCAL ? (C.getConfig().dominio || '') : '';
      fetch(base + '/api/pedidos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ texto: texto }) })
        .then(function (r) { return r.json().catch(function () { return {}; }); })
        .then(function (d) {
          msg.hidden = false;
          if (d && d.ok) { C.lembrarPedido(texto); msg.textContent = 'Pedido anotado! Quando "' + texto + '" entrar no site, avisamos aqui neste aparelho e nos canais do WhatsApp e do Telegram.'; campo.value = ''; }
          else msg.textContent = (d && d.erro) || 'Não deu para enviar agora. Tente de novo em instantes.';
        })
        .catch(function () { msg.hidden = false; msg.textContent = 'Não deu para enviar agora. Tente de novo em instantes.'; })
        .then(function () { btn.disabled = false; });
    });
  })();

  function iniciar() {
    todas = C.getOfertasPublicas();
    var vazio = document.getElementById('aviso-vazio');
    if (vazio) vazio.hidden = todas.length > 0 || !C.IS_LOCAL;
    renderSpotlight();
    renderFaixa();
    renderRecentes();
    renderDestaques();
    renderChips();
    renderGrade();
    renderLancamentos();
    renderCanais();
    C.marcarBotoes();
    C.avisarPedidosAtendidos();
    // estatísticas chegam depois: aí entram "Em alta agora" e os selos de menor preço em 30 dias
    C.estatisticas().then(function (d) {
      if (!d) return;
      est = d;
      renderEmAlta();
      var temCliques = d.cliques1 && Object.keys(d.cliques1).some(function (k) { return d.cliques1[k] >= 5; });
      if (temCliques || todas.some(function (o) { return C.menorEm30(o, d); })) { renderSpotlight(); renderRecentes(); renderGrade(); C.marcarBotoes(); }
    });
    if (/^#(lancamentos|canais|pedir|ofertas)$/.test(location.hash)) {   // seções que só aparecem depois de carregar
      var alvo = document.querySelector(location.hash); if (alvo) setTimeout(function () { alvo.scrollIntoView(); }, 60);
    }
  }

  C.ready().then(iniciar);
  /* "Não achou? Peça um livro": rola até o formulário e já deixa pronto para digitar */
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-focar-pedido]');
    if (!a) return;
    var campo = document.getElementById('pedir-texto');
    if (!campo) return;
    e.preventDefault();
    document.getElementById('pedir').scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(function () { try { campo.focus({ preventScroll: true }); } catch (x) { campo.focus(); } }, 450);
  });
})();
