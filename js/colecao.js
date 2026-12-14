/* Minha coleção */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  var $ = function (id) { return document.getElementById(id); };
  var STATUS = { quero: 'Quero ler', lendo: 'Lendo', li: 'Lido' };
  var CORES = {
    'Fantasia': '#2F5D46', 'Romance': '#8A2B43', 'Suspense': '#26354F', 'Ficção científica': '#1F5F6B',
    'Clássicos': '#7A5A2B', 'Autoajuda': '#B5651D', 'Não-ficção': '#4A4A52', 'Infantojuvenil': '#3B7D8C',
    'Box e coleções': '#5B3A6B'
  };
  var filtro = 'todos';

  $('l-genero').innerHTML = C.GENEROS.map(function (g) { return '<option>' + esc(g) + '</option>'; }).join('');

  function mostrar(el, texto, erro) {
    el.textContent = texto;
    el.className = 'msg' + (erro ? ' erro' : '');
    el.hidden = false;
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.hidden = true; }, 5000);
  }

  /* menor preço de oferta ativa para um livro da coleção */
  function ofertaPara(chave) {
    var melhores = C.getOfertasPublicas().filter(function (o) { return !o.preVenda && C.chaveLivro(o) === chave; });
    melhores.sort(function (a, b) { return a.precoAtual - b.precoAtual; });
    return melhores[0] || null;
  }

  function hash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return Math.abs(h);
  }

  function renderStats(lista) {
    var n = function (s) { return lista.filter(function (x) { return x.status === s; }).length; };
    var itens = [
      ['Na estante', lista.length], ['Quero ler', n('quero')], ['Lendo agora', n('lendo')], ['Já li', n('li')]
    ];
    $('stats').innerHTML = itens.map(function (i) {
      return '<div class="stat"><strong>' + i[1] + '</strong><span>' + esc(i[0]) + '</span></div>';
    }).join('');
  }

  function renderMeta(lista) {
    var ano = new Date().getFullYear();
    var lidos = lista.filter(function (x) {
      return x.status === 'li' && x.finalizadoEm && new Date(x.finalizadoEm).getFullYear() === ano;
    }).length;
    var meta = C.getMetaAnual();
    var perc = Math.min(100, Math.round(lidos / meta * 100));
    $('meta-leitura').innerHTML =
      '<div class="meta-topo"><h2>Meta de leitura de ' + ano + '</h2>' +
      '<label class="meta-edit">Meta: <input id="meta-input" type="number" min="1" max="999" value="' + meta + '"> livros</label></div>' +
      '<div class="barra-prog" role="progressbar" aria-valuemin="0" aria-valuemax="' + meta + '" aria-valuenow="' + lidos + '"><span style="width:' + perc + '%"></span></div>' +
      '<p class="meta-txt"><strong>' + lidos + '</strong> de ' + meta + ' livros lidos' +
      (lidos >= meta ? ' · meta batida! 🎉' : ' · faltam ' + (meta - lidos)) + '</p>';
  }

  function renderAviso(lista) {
    var emOferta = lista.filter(function (x) {
      if (x.status !== 'quero') return false;
      var o = ofertaPara(x.chave);
      return o && C.pct(o) > 0;
    });
    var el = $('aviso-ofertas');
    if (!emOferta.length) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = '<strong>' + emOferta.length + (emOferta.length === 1 ? ' livro da sua lista está' : ' livros da sua lista estão') +
      ' em oferta agora!</strong> ' + emOferta.map(function (x) {
        var o = ofertaPara(x.chave);
        return '<a class="chip-oferta" href="livro.html?id=' + encodeURIComponent(o.id) + '">' + esc(x.titulo) +
          ' · ' + C.brl(o.precoAtual) + ' <b>-' + C.pct(o) + '%</b></a>';
      }).join('');
  }

  function renderEstante(lista) {
    var wrap = $('estante-wrap');
    wrap.hidden = !lista.length;
    $('estante').innerHTML = lista.slice(0, 48).map(function (x) {
      var h = 90 + (hash(x.titulo) % 60);
      var cor = CORES[x.genero] || '#4A5A4F';
      return '<div class="lombada" title="' + esc(x.titulo) + '" style="height:' + h + 'px;background:' + cor + '">' +
        '<span>' + esc(x.titulo) + '</span></div>';
    }).join('');
  }

  function renderAbas(lista) {
    var abas = [['todos', 'Todos', lista.length], ['quero', 'Quero ler', 0], ['lendo', 'Lendo', 0], ['li', 'Lidos', 0]];
    abas[1][2] = lista.filter(function (x) { return x.status === 'quero'; }).length;
    abas[2][2] = lista.filter(function (x) { return x.status === 'lendo'; }).length;
    abas[3][2] = lista.filter(function (x) { return x.status === 'li'; }).length;
    $('abas').innerHTML = abas.map(function (a) {
      return '<button type="button" class="chip" data-aba="' + a[0] + '" aria-pressed="' + (filtro === a[0]) + '">' +
        esc(a[1]) + '<small>' + a[2] + '</small></button>';
    }).join('');
  }

  function estrelasHTML(it) {
    var s = '<div class="estrelas" role="group" aria-label="Sua nota">';
    for (var i = 1; i <= 5; i++) {
      s += '<button type="button" class="estrela-btn' + (i <= it.nota ? ' on' : '') + '" data-nota="' + i +
        '" data-chave="' + esc(it.chave) + '" aria-label="' + i + ' estrela' + (i > 1 ? 's' : '') + '">★</button>';
    }
    return s + '</div>';
  }

  function cardHTML(it) {
    var of = ofertaPara(it.chave);
    var p = of ? C.pct(of) : 0;
    var opts = Object.keys(STATUS).map(function (k) {
      return '<option value="' + k + '"' + (it.status === k ? ' selected' : '') + '>' + STATUS[k] + '</option>';
    }).join('');
    return '<article class="card card-colecao">' +
      '<div class="card-capa">' + C.capaHTML(it) + '<span class="tag-status st-' + it.status + '">' + esc(STATUS[it.status]) + '</span></div>' +
      '<div class="card-corpo">' +
      '<h3 class="card-titulo">' + esc(it.titulo) + '</h3>' +
      '<p class="card-autor">' + esc(it.autor || 'Autor não informado') + ' · ' + esc(it.genero) + '</p>' +
      '<select class="sel-status" data-chave="' + esc(it.chave) + '" aria-label="Situação de leitura">' + opts + '</select>' +
      (it.status === 'li' ? estrelasHTML(it) : '') +
      (of && it.status === 'quero'
        ? '<div class="oferta-mini"><span>Em oferta: <strong>' + C.brl(of.precoAtual) + '</strong>' + (p > 0 ? ' <b>-' + p + '%</b>' : '') + ' na ' + esc(of.loja) + '</span>' +
        '<a class="btn btn-verde btn-peq" href="' + esc(C.linkFinal(of)) + '" target="_blank" rel="sponsored nofollow noopener">Ver oferta ↗</a></div>'
        : '') +
      '<button type="button" class="btn btn-perigo btn-peq" data-remover="' + esc(it.chave) + '">Remover</button>' +
      '</div></article>';
  }

  function render() {
    var lista = C.getColecao();
    renderStats(lista);
    renderMeta(lista);
    renderAviso(lista);
    renderEstante(lista);
    renderAbas(lista);
    var vis = lista.filter(function (x) { return filtro === 'todos' || x.status === filtro; });
    if (!vis.length) {
      $('grade-colecao').innerHTML = '<div class="vazio" style="grid-column:1/-1"><strong>' +
        (lista.length ? 'Nada nesta aba ainda' : 'Sua estante está vazia') + '</strong>' +
        (lista.length ? 'Mude a situação de algum livro ou escolha outra aba.' :
          'Toque no botão “＋” em qualquer oferta do site para adicionar livros aqui, ou use “Adicionar livro à mão”.') +
        (lista.length ? '' : '<br><br><a class="btn btn-verde" href="index.html#ofertas">Ver ofertas</a>') + '</div>';
    } else {
      $('grade-colecao').innerHTML = vis.map(cardHTML).join('');
    }
  }

  /* ---------- eventos ---------- */
  $('abas').addEventListener('click', function (e) {
    var b = e.target.closest('[data-aba]');
    if (!b) return;
    filtro = b.getAttribute('data-aba');
    render();
  });

  $('grade-colecao').addEventListener('change', function (e) {
    var s = e.target.closest('.sel-status');
    if (!s) return;
    C.setStatusColecao(s.getAttribute('data-chave'), s.value);
    if (s.value === 'li') C.toast('Marcado como lido ✓');
    render();
  });

  $('grade-colecao').addEventListener('click', function (e) {
    var r = e.target.closest('[data-remover]');
    if (r) {
      var chave = r.getAttribute('data-remover');
      var it = C.getColecao().filter(function (x) { return x.chave === chave; })[0];
      if (it && confirm('Remover "' + it.titulo + '" da sua coleção?')) {
        C.removeColecao(chave);
        C.toast('Removido da sua coleção');
        render();
      }
      return;
    }
    var st = e.target.closest('[data-nota]');
    if (st) {
      var ch = st.getAttribute('data-chave');
      var nota = parseInt(st.getAttribute('data-nota'), 10);
      var lista = C.getColecao();
      lista.forEach(function (x) { if (x.chave === ch) x.nota = (x.nota === nota ? 0 : nota); });
      C.saveColecao(lista);
      render();
    }
  });

  $('meta-leitura').addEventListener('change', function (e) {
    if (e.target.id === 'meta-input') { C.setMetaAnual(e.target.value); render(); }
  });

  $('btn-toggle-form').addEventListener('click', function () {
    $('painel-form').hidden = !$('painel-form').hidden;
    if (!$('painel-form').hidden) $('l-titulo').focus();
  });

  $('form-livro').addEventListener('submit', function (e) {
    e.preventDefault();
    var dados = {
      titulo: $('l-titulo').value.trim(),
      autor: $('l-autor').value.trim(),
      genero: $('l-genero').value,
      isbn: $('l-isbn').value.replace(/[^0-9Xx]/g, ''),
      capaUrl: $('l-capa').value
    };
    if (!dados.titulo) return;
    var antes = C.getColecao().length;
    C.addColecao(dados, $('l-status').value);
    if (C.getColecao().length === antes) { mostrar($('msg-livro'), 'Esse livro já está na sua coleção.', true); return; }
    $('form-livro').reset();
    $('l-capa').value = '';
    mostrar($('msg-livro'), 'Livro adicionado à coleção!');
    render();
  });

  $('l-buscar').addEventListener('click', function () {
    var isbn = $('l-isbn').value.replace(/[^0-9Xx]/g, '');
    if (isbn.length < 10) { mostrar($('msg-livro'), 'Digite um ISBN com 10 ou 13 dígitos.', true); return; }
    var btn = $('l-buscar');
    btn.disabled = true; btn.textContent = '...';
    C.consultarIsbn(isbn)
      .then(function (d) {
        if (!d) { mostrar($('msg-livro'), 'ISBN não encontrado nas bases públicas. Preencha à mão.', true); return; }
        if (d.titulo) $('l-titulo').value = d.titulo;
        if (d.autor) $('l-autor').value = d.autor;
        if (d.capaUrl) $('l-capa').value = d.capaUrl;
        if (d.genero) $('l-genero').value = d.genero;
        mostrar($('msg-livro'), 'Dados preenchidos via ' + (d.fonte || 'API') + '. Confira e adicione.');
      })
      .catch(function () { mostrar($('msg-livro'), 'Não foi possível consultar agora. Preencha à mão.', true); })
      .then(function () { btn.disabled = false; btn.textContent = 'Buscar'; });
  });

  $('btn-exportar').addEventListener('click', function () {
    var blob = new Blob([JSON.stringify({ colecao: C.getColecao(), metaAnual: C.getMetaAnual() }, null, 2)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'minha-colecao-colecionador-de-historias.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  $('arq-importar').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var d = JSON.parse(rd.result);
        var arr = Array.isArray(d) ? d : d.colecao;
        if (!Array.isArray(arr)) throw new Error('formato');
        var ok = arr.filter(function (x) { return x && x.chave && x.titulo && STATUS[x.status]; });
        C.saveColecao(ok);
        if (d.metaAnual) C.setMetaAnual(d.metaAnual);
        C.toast(ok.length + ' livros importados ✓');
        C.marcarBotoes();
        render();
      } catch (err) { C.toast('Arquivo inválido'); }
    };
    rd.readAsText(f);
    e.target.value = '';
  });

  C.ready().then(function () {
    render();
    C.marcarBotoes();
  });
})();
