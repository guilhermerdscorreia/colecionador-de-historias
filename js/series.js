/* Página de séries: catálogo (busca, ordem, gênero, letra) e a página de cada série (?s=nome) */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  function slug(t) { return C.semAcento(t).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function linkSerie(nome) { return C.urlSerie(nome); }

  function cardLivro(o, n) {
    var p = C.precoVencido(o) ? 0 : C.pct(o);
    var href = C.urlLivro(o);
    return '<article class="card">' +
      '<a class="card-capa" href="' + esc(href) + '" aria-label="Ver detalhes de ' + esc(o.titulo) + '">' +
      C.capaHTML(o) +
      (p > 0 ? '<span class="fita">-' + p + '%</span>' : '') +
      (n ? '<span class="ordem-serie" title="Ordem de leitura">#' + n + '</span>' : '') +
      (o.preVenda ? '<span class="tag-pre">Pré-venda</span>' : '') +
      '</a>' +
      '<div class="card-corpo">' +
      (o.edicao ? '<span class="selo-edicao">' + esc(o.edicao) + '</span>' : '') +
      '<h3 class="card-titulo"><a href="' + esc(href) + '">' + esc(o.titulo) + '</a></h3>' +
      '<p class="card-autor">' + esc(o.autor) + '</p>' +
      (C.precoVencido(o) ? '<p class="preco-vencido">Preço a conferir na loja</p>'
        : '<div class="preco-linha"><strong class="preco">' + C.brl(o.precoAtual) + '</strong>' +
          (o.precoCapa > o.precoAtual ? '<s class="preco-velho">' + C.brl(o.precoCapa) + '</s>' : '') + '</div>' +
          (o.aviso ? '<p class="aviso-oferta">⚠ ' + esc(o.aviso) + '</p>' : '') +
          '<p class="card-meta">' + esc(o.loja) + ' · ' + C.quandoHTML(o, 'quando', true) + '</p>') +
      '<div class="card-acoes"><a class="btn ' + (C.precoVencido(o) ? 'btn-claro' : 'btn-verde') + '" href="' + esc(C.linkFinal(o)) + '" target="_blank" rel="sponsored nofollow noopener noreferrer">' + esc(C.textoBotaoLoja(o, true)) + '</a></div>' +
      '</div></article>';
  }

  /* junta as ofertas por série, já na ordem de leitura */
  function montarSeries() {
    var grupos = {};
    C.getOfertasPublicas().forEach(function (o) {
      var nome = C.serieDe(o);
      if (!nome) return;
      (grupos[nome] = grupos[nome] || []).push(o);
    });
    return Object.keys(grupos).map(function (n) {
      var ordem = function (o) { var d = C.detectarSerie(o); return d && d.serie === n ? d.ordem : 999; };
      var livros = grupos[n].slice().sort(function (a, b) { return (ordem(a) - ordem(b)) || a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true }); });
      var generos = {}, autores = {};
      livros.forEach(function (o) { if (o.genero) generos[o.genero] = (generos[o.genero] || 0) + 1; if (o.autor) autores[C.limparAutor ? C.limparAutor(o.autor).split(',')[0] : o.autor.split(',')[0]] = 1; });
      var genero = Object.keys(generos).filter(function (g) { return g !== 'Box e coleções'; }).sort(function (a, b) { return generos[b] - generos[a]; })[0] || Object.keys(generos)[0] || '';
      return {
        nome: n, slug: slug(n), livros: livros, genero: genero,
        autor: Object.keys(autores)[0] || '',
        menor: Math.min.apply(null, livros.map(function (o) { return o.precoAtual; })),
        desconto: Math.max.apply(null, livros.map(function (o) { return C.pct(o); })),
        recente: Math.max.apply(null, livros.map(function (o) { return Date.parse(o.atualizadoEm || o.criadoEm || 0) || 0; })),
        letra: (function () { var l = C.semAcento(n).replace(/^(o|a|os|as)\s+/, '').charAt(0).toUpperCase(); return /[A-Z]/.test(l) ? l : '#'; })()
      };
    });
  }

  var elMain = document.getElementById('series-main');
  var series = [];
  var estado = { q: '', ordem: 'ofertas', genero: '', letra: '' };
  var MAX_CHIPS = 6;   // os gêneros com mais séries viram botões; o resto vai para "Mais gêneros"

  /* ---------- página de uma série ---------- */
  function paginaSerie(s) {
    document.title = s.nome + ' — séries em oferta | Colecionador de Livros';
    elMain.innerHTML =
      '<a class="voltar-series" href="' + C.PAG_SERIES + '">← Todas as séries</a>' +
      '<div class="serie-topo"><span class="rotulo-secao">Série</span>' +
      '<h1>' + esc(s.nome) + '</h1>' +
      '<p class="lede">' + (s.autor ? esc(s.autor) + ' · ' : '') + s.livros.length + (s.livros.length === 1 ? ' livro em oferta' : ' livros em oferta') +
      ' · a partir de <strong>' + C.brl(s.menor) + '</strong>' + (s.livros.length > 1 ? ' · na ordem de leitura' : '') + '</p></div>' +
      '<div class="grade">' + s.livros.map(function (o, i) { return cardLivro(o, s.livros.length > 1 ? i + 1 : 0); }).join('') + '</div>' +
      '<a class="nao-achou" href="' + C.INICIO + '#pedir"><span class="na-ico" aria-hidden="true">📚</span><span>Falta algum volume? <strong>Peça um livro</strong></span><span class="na-seta" aria-hidden="true">→</span></a>';
    C.marcarBotoes && C.marcarBotoes(elMain);
    window.scrollTo(0, 0);
  }

  /* ---------- catálogo ---------- */
  function cardSerie(s) {
    // capa: o primeiro da ordem de leitura que tenha capa de verdade (e não seja HQ)
    var capa = s.livros.filter(function (o) { return o.capaUrl && !o.semCapa && o.genero !== 'HQs e mangás'; })[0] || s.livros.filter(function (o) { return o.capaUrl; })[0] || s.livros[0];
    var n = s.livros.length;
    return '<a class="card-serie" href="' + esc(linkSerie(s.nome)) + '">' +
      '<span class="cs-capa">' + C.capaHTML(capa) +
      (s.desconto > 0 ? '<span class="fita">até -' + s.desconto + '%</span>' : '') +
      (n > 1 ? '<span class="cs-qtd">' + n + ' livros</span>' : '') + '</span>' +
      '<span class="cs-corpo"><strong class="cs-nome">' + esc(s.nome) + '</strong>' +
      (s.autor ? '<span class="cs-autor">' + esc(s.autor) + '</span>' : '') +
      '<span class="cs-preco">a partir de <b>' + C.brl(s.menor) + '</b></span></span></a>';
  }

  function filtrar() {
    var q = C.semAcento(estado.q).trim();
    var lista = series.filter(function (s) {
      if (estado.genero && s.genero !== estado.genero) return false;
      if (estado.letra && s.letra !== estado.letra) return false;
      if (q && C.semAcento([s.nome, s.autor].concat(s.livros.map(function (o) { return o.titulo; })).join(' ')).indexOf(q) === -1) return false;
      return true;
    });
    var cmp = {
      ofertas: function (a, b) { return (b.livros.length - a.livros.length) || (b.desconto - a.desconto); },
      az: function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); },
      desconto: function (a, b) { return b.desconto - a.desconto; },
      preco: function (a, b) { return a.menor - b.menor; },
      recentes: function (a, b) { return b.recente - a.recente; }
    }[estado.ordem];
    return lista.sort(function (a, b) { return cmp(a, b) || a.nome.localeCompare(b.nome, 'pt-BR'); });
  }

  function desenharGrade() {
    var lista = filtrar();
    document.getElementById('cs-contagem').textContent = lista.length === series.length
      ? '' : lista.length + (lista.length === 1 ? ' série encontrada' : ' séries encontradas');
    var grade = document.getElementById('grade-series');
    grade.innerHTML = lista.length ? lista.map(cardSerie).join('')
      : '<div class="vazio"><strong>Nenhuma série encontrada.</strong><p>Tente outro nome, ou <a href="#" id="cs-limpar">limpe os filtros</a>. Não achou a série que queria? <a href="' + C.INICIO + '#pedir">Peça aqui</a>.</p></div>';
    var limpar = document.getElementById('cs-limpar');
    if (limpar) limpar.addEventListener('click', function (e) { e.preventDefault(); estado = { q: '', ordem: estado.ordem, genero: '', letra: '' }; document.getElementById('cs-busca').value = ''; marcarAtivos(); desenharGrade(); });
  }

  function marcarAtivos() {
    var mais = document.getElementById('cs-mais');
    if (mais) { var naLista = Array.prototype.some.call(mais.options, function (op) { return op.value && op.value === estado.genero; }); mais.value = naLista ? estado.genero : ''; mais.classList.toggle('ativo', naLista); }
    Array.prototype.forEach.call(document.querySelectorAll('[data-genero]'), function (b) { var a = b.getAttribute('data-genero') === estado.genero; b.classList.toggle('ativo', a); b.setAttribute('aria-pressed', a); });
    Array.prototype.forEach.call(document.querySelectorAll('[data-letra]'), function (b) { var a = b.getAttribute('data-letra') === estado.letra; b.classList.toggle('ativo', a); b.setAttribute('aria-pressed', a); });
  }

  function catalogo() {
    var generos = {}, letras = {};
    series.forEach(function (s) { if (s.genero) generos[s.genero] = (generos[s.genero] || 0) + 1; letras[s.letra] = 1; });
    var nomesGen = Object.keys(generos).sort(function (a, b) { return generos[b] - generos[a]; });
    var totalLivros = series.reduce(function (t, s) { return t + s.livros.length; }, 0);
    var ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('');

    elMain.innerHTML =
      '<div class="serie-topo"><span class="rotulo-secao">Séries</span><h1>Todas as séries</h1>' +
      '<p class="lede">' + series.length + (series.length === 1 ? ' série' : ' séries') + ' com ' + totalLivros + ' livros em oferta. Escolha uma para ver os volumes na ordem de leitura e o melhor preço de cada um.</p></div>' +
      '<div class="cs-filtros">' +
        '<div class="cs-linha"><input id="cs-busca" type="search" placeholder="Filtrar séries por nome..." aria-label="Filtrar séries por nome" autocomplete="off">' +
        '<select id="cs-ordem" aria-label="Ordenar séries"><option value="ofertas">Mais livros em oferta</option><option value="az">A–Z</option>' +
        '<option value="desconto">Maior desconto</option><option value="preco">Menor preço</option><option value="recentes">Atualizadas agora</option></select></div>' +
        (nomesGen.length > 1 ? '<div class="chips cs-generos" role="group" aria-label="Gênero"><button type="button" class="chip ativo" data-genero="">Todos</button>' +
          nomesGen.slice(0, MAX_CHIPS).map(function (g) { return '<button type="button" class="chip" data-genero="' + esc(g) + '">' + esc(g) + '</button>'; }).join('') +
          (nomesGen.length > MAX_CHIPS ? '<select class="chip cs-mais" id="cs-mais" aria-label="Mais gêneros"><option value="">Mais gêneros ▾</option>' +
            nomesGen.slice(MAX_CHIPS).sort(function (a, b) { return a.localeCompare(b, 'pt-BR'); }).map(function (g) { return '<option value="' + esc(g) + '">' + esc(g) + ' (' + generos[g] + ')</option>'; }).join('') + '</select>' : '') +
          '</div>' : '') +
        (series.length > 8 ? '<div class="cs-abc" role="group" aria-label="Letra inicial"><button type="button" class="ativo" data-letra="">Todas</button>' +
          ABC.map(function (l) { return '<button type="button" data-letra="' + l + '"' + (letras[l] ? '' : ' disabled') + '>' + l + '</button>'; }).join('') + '</div>' : '') +
      '</div>' +
      '<p class="cs-contagem" id="cs-contagem" aria-live="polite"></p>' +
      '<div class="grade-series" id="grade-series"></div>' +
      '<a class="nao-achou" href="' + C.INICIO + '#pedir"><span class="na-ico" aria-hidden="true">📚</span><span>Não achou a série? <strong>Peça um livro</strong></span><span class="na-seta" aria-hidden="true">→</span></a>';

    var busca = document.getElementById('cs-busca'), t;
    busca.addEventListener('input', function () { clearTimeout(t); t = setTimeout(function () { estado.q = busca.value; desenharGrade(); }, 120); });
    document.getElementById('cs-ordem').addEventListener('change', function (e) { estado.ordem = e.target.value; desenharGrade(); });
    var mais = document.getElementById('cs-mais');
    if (mais) mais.addEventListener('change', function () { estado.genero = mais.value; marcarAtivos(); desenharGrade(); });
    elMain.addEventListener('click', function (e) {
      var g = e.target.closest('[data-genero]'), l = e.target.closest('[data-letra]');
      if (g) { estado.genero = g.getAttribute('data-genero'); marcarAtivos(); desenharGrade(); }
      if (l && !l.disabled) { estado.letra = estado.letra === l.getAttribute('data-letra') ? '' : l.getAttribute('data-letra'); marcarAtivos(); desenharGrade(); }
    });
    desenharGrade();
  }

  function iniciar() {
    series = montarSeries();
    if (!series.length) {
      elMain.innerHTML = '<div class="serie-topo"><span class="rotulo-secao">Séries</span><h1>Todas as séries</h1></div>' +
        '<div class="vazio"><strong>Em breve, as séries completas</strong>' +
        'Assim que houver ofertas de livros em série, elas aparecem aqui agrupadas. Veja as <a href="' + C.INICIO + '#ofertas">ofertas do momento</a>.</div>';
      return;
    }
    var params = new URLSearchParams(location.search);
    var pedido = params.get('s') || (location.hash.indexOf('#s-') === 0 ? location.hash.slice(3) : '');
    var s = pedido && series.filter(function (x) { return x.slug === slug(decodeURIComponent(pedido)); })[0];
    if (s) paginaSerie(s); else catalogo();
  }

  C.ready().then(iniciar);
})();
