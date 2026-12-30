/* Colecionador de Livros — núcleo compartilhado (dados remotos/locais, helpers, cabeçalho/rodapé, coleção) */
(function () {
  'use strict';

  /* funções que o servidor (Worker) também usa: ficam em js/nucleo.js, uma fonte só */
  var NUCLEO = window.CDHNucleo;
  var EDICOES = NUCLEO.EDICOES, semCaixaAlta = NUCLEO.semCaixaAlta, separarEdicao = NUCLEO.separarEdicao, chaveObra = NUCLEO.chaveObra;
  var SERIES_CONHECIDAS = NUCLEO.SERIES_CONHECIDAS, textoLimpo = NUCLEO.textoLimpo, detectarSerie = NUCLEO.detectarSerie, serieDe = NUCLEO.serieDe;

  /* gêneros do site, inspirados nos departamentos de livros da Amazon (ficção primeiro, depois não-ficção) */
  var GENEROS = [
    'Fantasia', 'Ficção científica', 'Terror', 'Romance', 'Suspense', 'Literatura e ficção', 'Clássicos', 'Poesia',
    'HQs e mangás', 'Infantojuvenil', 'Box e coleções',
    'Autoajuda', 'Biografias', 'História', 'Negócios e economia', 'Política, filosofia e sociedade', 'Ciências',
    'Religião e espiritualidade', 'Saúde e bem-estar', 'Culinária', 'Arte e fotografia', 'Estudos e idiomas', 'Não-ficção'
  ];

  var PALETAS = {
    'Fantasia': ['#2F5D46', '#16301F'],
    'Ficção científica': ['#1F5F6B', '#0C2A31'],
    'Terror': ['#3A1F24', '#120A0C'],
    'Romance': ['#8A2B43', '#4A1223'],
    'Suspense': ['#26354F', '#101826'],
    'Literatura e ficção': ['#6B4A2B', '#33220F'],
    'Clássicos': ['#7A5A2B', '#3D2B10'],
    'Poesia': ['#6E5A8A', '#33284A'],
    'HQs e mangás': ['#B23A2E', '#5C1510'],
    'Infantojuvenil': ['#3B7D8C', '#1B3F4A'],
    'Box e coleções': ['#5B3A6B', '#2A1633'],
    'Autoajuda': ['#B5651D', '#6B3410'],
    'Biografias': ['#5A6B4A', '#2A331F'],
    'História': ['#8A5A3B', '#43281A'],
    'Negócios e economia': ['#2E4A6B', '#132233'],
    'Política, filosofia e sociedade': ['#4A3B5A', '#211A29'],
    'Ciências': ['#2F6B5D', '#12332B'],
    'Religião e espiritualidade': ['#7A6A3B', '#3B3219'],
    'Saúde e bem-estar': ['#3B7A5A', '#173B2A'],
    'Culinária': ['#A8562E', '#552813'],
    'Arte e fotografia': ['#6B2E5A', '#33122A'],
    'Estudos e idiomas': ['#3B5A8A', '#1A2A43'],
    'Não-ficção': ['#4A4A52', '#202024']
  };

  var KEY_OFERTAS = 'cdh_ofertas_v1';
  var KEY_CONFIG = 'cdh_config_v1';
  var KEY_COLECAO = 'cdh_colecao_v1';
  var KEY_META = 'cdh_meta_v1';

  var IS_LOCAL = location.protocol === 'file:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';

  var cacheOfertas = null;
  var cacheConfig = null;
  var origemDados = 'exemplo'; // 'json' | 'local' | 'exemplo'
  var promessaReady = null;

  /* ---------- utilidades ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function semAcento(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  /* tira do campo autor o que é nome de editora ("Editora Garnier", "Camelot Editora, Paulo Houch" etc.) */
  var PADRAO_EDITORA = /\b(editora|editorial|edicoes|edições|publicacoes|livraria|ltda|eireli|s\.?a\.?$|grupo|press|publishing|books|principis|garnier|martin claret|camelot|intrinseca|rocco|sextante|arqueiro|harpercollins|companhia das letras|planeta|suma|aleph|record|darkside|globo livros|nova fronteira|panda books|pandorga|novo seculo)\b/;
  function parteEhEditora(parte, editora) {
    var p = semAcento(parte).trim();
    if (!p) return true;
    if (/^\[.*\]$|not identified|desconhecid|unknown|sem autor/.test(p)) return true;   // "[author not identified]" das bases de ISBN
    var e = semAcento(editora).trim();
    if (e && (p === e || p.replace(/^editora\s+|\s+editora$/g, '') === e.replace(/^editora\s+|\s+editora$/g, ''))) return true;
    return PADRAO_EDITORA.test(p);
  }
  function limparAutor(autor, editora) {
    return String(autor || '').split(/\s*[,;]\s*/).filter(function (a) { return !parteEhEditora(a, editora); }).join(', ');
  }
  /* '' = ok; senão o motivo do alerta */
  function autorSuspeito(autor, editora) {
    if (!String(autor || '').trim() || !limparAutor(autor, '').trim()) return 'sem autor';
    if (limparAutor(autor, editora) !== String(autor).trim()) return 'autor parece editora';
    return '';
  }

  function brl(n) {
    return Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function pct(o) {
    if (o.precoCapa > o.precoAtual && o.precoCapa > 0) {
      return Math.round((1 - o.precoAtual / o.precoCapa) * 100);
    }
    return 0;
  }

  function slugLoja(loja) {
    return semAcento(loja).replace(/[^a-z]+/g, '-');
  }

  /* frescor do preço: "conferido há 25 min" / "há 5 h" / "hoje às 8h10" / "ontem às 22h05" */
  function quando(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var agora = new Date();
    var min = Math.round((agora - d) / 60000);
    if (min >= 0 && min < 60) return 'conferido há ' + Math.max(1, min) + ' min';
    if (min >= 60 && min < 12 * 60) return 'conferido há ' + Math.floor(min / 60) + ' h';
    var hh = d.getHours() + 'h' + String(d.getMinutes()).padStart(2, '0');
    var mesmoDia = d.toDateString() === agora.toDateString();
    var ontem = new Date(agora.getTime() - 86400000).toDateString() === d.toDateString();
    if (mesmoDia) return 'conferido hoje às ' + hh;
    if (ontem) return 'conferido ontem às ' + hh;
    return 'conferido em ' + d.toLocaleDateString('pt-BR') + ' às ' + hh;
  }
  /* preço sem conferência há mais que este prazo não é mostrado (escolha do site: 48 h; mudar também em worker/seo.js, validar.mjs e postar-telegram.ps1) */
  var HORAS_VALIDADE = 48;
  function idadeHoras(o) {
    var t = o && o.atualizadoEm ? new Date(o.atualizadoEm).getTime() : NaN;
    return isFinite(t) ? (Date.now() - t) / 36e5 : Infinity;
  }
  function precoVencido(o) { return !o || idadeHoras(o) > HORAS_VALIDADE; }
  function faixaFrescor(o) {
    var h = idadeHoras(o);
    return h < 1 ? 'menos-1h' : h < 6 ? '1-6h' : h < 12 ? '6-12h' : h <= 24 ? '12-24h' : h <= HORAS_VALIDADE ? '24-48h' : 'vencido';
  }
  /* texto do frescor com atualização sozinha a cada minuto */
  function quandoHTML(o, classe, curto) {
    var t = quando(o.atualizadoEm);
    return '<span class="' + (classe || 'quando') + (idadeHoras(o) < 1 ? ' quando-agora' : '') + '" ' + (curto ? 'data-quando-curto' : 'data-quando') + '="' + esc(o.atualizadoEm || '') + '">' + esc(curto ? t.replace(/^conferido /, '') : t) + '</span>';
  }
  function atualizarQuandos() {
    document.querySelectorAll('[data-quando]').forEach(function (el) {
      var iso = el.getAttribute('data-quando'); if (!iso) return;
      var t = quando(iso); if (t && el.textContent !== t) el.textContent = t;
      el.classList.toggle('quando-agora', (Date.now() - new Date(iso).getTime()) < 36e5);
    });
    document.querySelectorAll('[data-quando-curto]').forEach(function (el) {
      var iso = el.getAttribute('data-quando-curto');
      var t = quando(iso).replace(/^conferido /, '');
      if (t && el.textContent !== t) el.textContent = t;
      if (el.classList.contains("quando")) el.classList.toggle('quando-agora', (Date.now() - new Date(iso).getTime()) < 36e5);
    });
  }
  setInterval(atualizarQuandos, 60000);
  /* texto do botão que leva à loja: diz o destino e o preço */
  function textoBotaoLoja(o, curto) {
    var loja = o.loja || 'loja';
    if (precoVencido(o)) return 'Ver preço atual na ' + loja + ' ↗';
    if (o.preVenda) return (curto ? 'Reservar na ' : 'Reservar por ' + brl(o.precoAtual) + ' na ') + loja + ' ↗';
    return curto ? 'Ver na ' + loja + ' ↗' : brl(o.precoAtual) + ' na ' + loja + ' ↗';
  }
  /* aviso exigido junto do preço da Amazon */
  function avisoPrecoLoja(o) {
    var t = quando(o.atualizadoEm).replace(/^conferido /, '');
    return 'Preço na ' + (o.loja || 'loja') + ' conferido <span data-quando-curto="' + esc(o.atualizadoEm || '') + '">' + esc(t) + '</span>. Preços e disponibilidade poderão sofrer alterações.';
  }

  function dataBR(yyyymmdd) {
    if (!yyyymmdd) return '';
    var p = yyyymmdd.split('-');
    return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : yyyymmdd;
  }

  function isbn13Para10(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length === 10) return limpo.toUpperCase();
    if (limpo.length !== 13 || limpo.indexOf('978') !== 0) return '';
    var base = limpo.slice(3, 12);
    var soma = 0;
    for (var i = 0; i < 9; i++) soma += (10 - i) * parseInt(base.charAt(i), 10);
    var resto = (11 - (soma % 11)) % 11;
    return base + (resto === 10 ? 'X' : String(resto));
  }

  function extrairAsin(url) {
    var m = String(url || '').match(/(?:\/dp\/|\/gp\/product\/|\/product\/|\/ASIN\/)([A-Z0-9]{10})(?:[/?#]|$)/i);
    return m ? m[1].toUpperCase() : '';
  }

  /* ---------- dados de exemplo (fallback local) ---------- */
  function amostras() {
    var agora = Date.now();
    function h(horas) { return new Date(agora - horas * 3600000).toISOString(); }
    function dias(n) {
      var d = new Date(agora + n * 86400000);
      return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function o(id, titulo, autor, editora, genero, isbn, capa, atual, loja, horas, extra) {
      var r = {
        id: id, titulo: titulo, autor: autor, editora: editora, genero: genero, isbn: isbn,
        asin: isbn13Para10(isbn), idLoja: '',
        precoCapa: capa, precoAtual: atual, menorPreco: atual, loja: loja, link: '', capaUrl: '',
        atualizadoEm: h(horas), destaque: false, preVenda: '', monitorar: true, exemplo: true
      };
      for (var k in (extra || {})) r[k] = extra[k];
      return r;
    }
    return [
      o('ex-1', 'O Hobbit', 'J.R.R. Tolkien', 'HarperCollins', 'Fantasia', '9788595084742', 59.90, 34.90, 'Amazon', 2, { destaque: true }),
      o('ex-2', 'Dom Casmurro', 'Machado de Assis', 'Principis', 'Clássicos', '9788594318602', 24.90, 14.90, 'Amazon', 5),
      o('ex-3', 'O Pequeno Príncipe', 'Antoine de Saint-Exupéry', 'Agir', 'Infantojuvenil', '9788522008731', 29.90, 17.90, 'Mercado Livre', 7),
      o('ex-4', 'Hábitos Atômicos', 'James Clear', 'Alta Life', 'Autoajuda', '9788550807560', 69.90, 42.90, 'Amazon', 1, { destaque: true }),
      o('ex-5', 'Sapiens: Uma Breve História da Humanidade', 'Yuval Noah Harari', 'L&PM', 'Não-ficção', '9788525432186', 89.90, 59.90, 'Amazon', 3),
      o('ex-6', 'Duna', 'Frank Herbert', 'Aleph', 'Ficção científica', '9788576573135', 99.90, 69.90, 'Amazon', 4, { destaque: true }),
      o('ex-7', 'Orgulho e Preconceito', 'Jane Austen', 'Martin Claret', 'Romance', '9788572329958', 39.90, 22.90, 'Shopee', 9),
      o('ex-8', 'Garota Exemplar', 'Gillian Flynn', 'Intrínseca', 'Suspense', '9788580576085', 54.90, 29.90, 'Amazon', 6, { destaque: true }),
      o('ex-9', '1984', 'George Orwell', 'Companhia das Letras', 'Ficção científica', '9788535914849', 49.90, 27.90, 'Amazon', 8),
      o('ex-10', 'A Revolução dos Bichos', 'George Orwell', 'Companhia das Letras', 'Clássicos', '9788535909555', 29.90, 18.90, 'Mercado Livre', 10),
      o('ex-11', 'Box O Senhor dos Anéis', 'J.R.R. Tolkien', 'HarperCollins', 'Box e coleções', '9788595084759', 189.90, 129.90, 'Amazon', 12),
      o('ex-12', 'Mindset: A Nova Psicologia do Sucesso', 'Carol S. Dweck', 'Objetiva', 'Autoajuda', '9788539004911', 59.90, 34.90, 'Shopee', 14),
      o('ex-13', 'É Assim que Acaba', 'Colleen Hoover', 'Galera', 'Romance', '9788501117212', 54.90, 33.90, 'Amazon', 11),
      o('ex-14', 'O Código Da Vinci', 'Dan Brown', 'Arqueiro', 'Suspense', '9788575420850', 59.90, 31.90, 'Amazon', 16),
      o('ex-15', 'Lançamento de Exemplo — Fantasia', 'Autor de Exemplo', 'Editora Exemplo', 'Fantasia', '', 79.90, 63.92, 'Amazon', 3, { preVenda: dias(4) }),
      o('ex-16', 'Lançamento de Exemplo — Suspense', 'Autora de Exemplo', 'Editora Exemplo', 'Suspense', '', 64.90, 51.92, 'Amazon', 5, { preVenda: dias(9) })
    ];
  }

  function configPadrao() {
    return {
      nomeSite: 'Colecionador de Livros',
      dominio: '',
      responsavel: 'Colecionador de Livros',
      emailContato: 'contato@colecionadordelivros.com.br',
      githubRepo: '',
      githubBranch: 'main',
      tagAmazon: '',
      mlMattTool: '20762185',            // ID de afiliado do Mercado Livre (matt_tool)
      mlMattWord: 'guilhermerdscorreia', // etiqueta de afiliado do Mercado Livre (matt_word)
      whatsapp: '',
      telegram: '',
      instagram: ''
    };
  }

  /* ---------- carregamento de dados (produção: data/*.json | local: localStorage) ---------- */
  function lerLocalOfertas() {
    try {
      var raw = localStorage.getItem(KEY_OFERTAS);
      if (raw) {
        var arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (e) { /* ignora */ }
    return null;
  }

  function lerLocalConfig() {
    try {
      var raw = localStorage.getItem(KEY_CONFIG);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* ignora */ }
    return null;
  }

  function mesclarConfig(base, extra) {
    var r = configPadrao();
    [base, extra].forEach(function (src) {
      if (!src || typeof src !== 'object') return;
      for (var k in src) {
        if (k === 'mlMattWord' && src[k] === 'colecionador') continue;   // etiqueta provisória antiga: usa a real
        if (src[k] !== undefined && src[k] !== null && src[k] !== '') r[k] = src[k];
      }
    });
    return r;
  }


  /* estatísticas do site (cliques e menor preço em 30 dias), guardadas pelo servidor; carregadas uma vez por página */
  var promessaEst = null;
  function estatisticas() {
    if (promessaEst) return promessaEst;
    promessaEst = (IS_LOCAL || location.protocol === 'file:') ? Promise.resolve(null)
      : fetch('/api/estatisticas', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    return promessaEst;
  }
  /* "menor preço em 30 dias": pelo menos 14 dias de registro e o preço já esteve mais alto no período (preço parado não ganha selo) */
  function menorEm30(o, est) {
    var h = est && est.precos && est.precos[o.id];
    return !!(h && h.dias >= 14 && o.precoAtual > 0 && o.precoAtual <= h.min30 + 0.001 && h.max30 > o.precoAtual + 0.005);
  }

  function ready(opcoes) {
    if (promessaReady && !(opcoes && opcoes.forcar)) return promessaReady;
    var ehAdmin = !!(opcoes && opcoes.admin);

    if (location.protocol === 'file:') {
      var loc = lerLocalOfertas();
      cacheOfertas = loc || amostras();
      origemDados = loc ? 'local' : 'exemplo';
      cacheConfig = mesclarConfig(null, lerLocalConfig());
      document.addEventListener('DOMContentLoaded', aplicarRedes);
      promessaReady = Promise.resolve({ ofertas: cacheOfertas, config: cacheConfig, origem: origemDados });
      return promessaReady;
    }

    var v = '?v=' + Math.floor(Date.now() / 60000);
    promessaReady = Promise.all([
      fetch('data/ofertas.json' + v).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch('data/config.json' + v).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
    ]).then(function (res) {
      var jsonOfertas = Array.isArray(res[0]) ? res[0] : null;
      var jsonConfig = res[1] && typeof res[1] === 'object' ? res[1] : null;
      var locOfertas = lerLocalOfertas();
      var locConfig = lerLocalConfig();

      if (ehAdmin && locOfertas) {
        cacheOfertas = locOfertas;
        origemDados = 'local';
      } else if (IS_LOCAL && locOfertas) {
        cacheOfertas = locOfertas;
        origemDados = 'local';
      } else if (jsonOfertas) {
        cacheOfertas = jsonOfertas;
        origemDados = 'json';
      } else if (locOfertas) {
        cacheOfertas = locOfertas;
        origemDados = 'local';
      } else {
        cacheOfertas = amostras();
        origemDados = 'exemplo';
      }

      cacheConfig = mesclarConfig(jsonConfig, (ehAdmin || IS_LOCAL) ? locConfig : null);
      aplicarRedes();
      if (!ehAdmin) setTimeout(ligarTodasSugestoes, 0);
      return { ofertas: cacheOfertas, config: cacheConfig, origem: origemDados, remotoOfertas: jsonOfertas, remotoConfig: jsonConfig };
    });

    return promessaReady;
  }

  function getOfertas() {
    if (cacheOfertas) return cacheOfertas;
    var loc = lerLocalOfertas();
    return loc || amostras();
  }

  /* ofertas visíveis ao público: a automação marca `expirado` quando não consegue confirmar o preço */
  var DIAS_SEM_CONFERIR = 30;   // oferta manual sem conferência há mais que isso sai do site até ser conferida
  function ofertaParada(o) {
    if (!o || o.monitorar || o.exemplo || !o.atualizadoEm) return false;
    var t = new Date(o.atualizadoEm).getTime();
    return isFinite(t) && (Date.now() - t) > DIAS_SEM_CONFERIR * 864e5;
  }
  function getOfertasPublicas() {
    return getOfertas().filter(function (o) { return !o.expirado && !ofertaParada(o); });
  }

  function saveOfertas(lista) {
    cacheOfertas = lista;
    origemDados = 'local';
    localStorage.setItem(KEY_OFERTAS, JSON.stringify(lista));
  }

  function resetOfertas() {
    localStorage.removeItem(KEY_OFERTAS);
    cacheOfertas = null;
  }

  function getConfig() {
    if (cacheConfig) return cacheConfig;
    return mesclarConfig(null, lerLocalConfig());
  }

  function saveConfig(c) {
    cacheConfig = mesclarConfig(cacheConfig, c);
    localStorage.setItem(KEY_CONFIG, JSON.stringify(cacheConfig));
  }

  function getOrigem() {
    return origemDados;
  }

  /* ---------- links de loja + texto pronto para divulgação ---------- */
  function linkBusca(o) {
    var termo = encodeURIComponent(o.isbn || o.titulo);
    if (o.loja === 'Mercado Livre') {
      return 'https://lista.mercadolivre.com.br/' + encodeURIComponent((o.isbn || o.titulo).toString().replace(/\s+/g, '-'));
    }
    if (o.loja === 'Shopee') return 'https://shopee.com.br/search?keyword=' + termo;
    if (o.asin) return 'https://www.amazon.com.br/dp/' + encodeURIComponent(o.asin);
    return 'https://www.amazon.com.br/s?k=' + termo;
  }

  /* link que aponta para uma imagem (foto do produto colada por engano) não é página de loja */
  function ehLinkDeImagem(u) {
    return /mlstatic\.com|media-amazon\.com|\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i.test(u || '');
  }

  function linkFinal(o) {
    var u = (o.link && !ehLinkDeImagem(o.link)) ? o.link : linkBusca(o);
    var cfg = getConfig();
    if (o.loja === 'Amazon' && cfg.tagAmazon) {
      try {
        var url = new URL(u);
        if (/amazon\.com\.br$/i.test(url.hostname)) {
          url.searchParams.set('tag', cfg.tagAmazon);
          return url.toString();
        }
      } catch (e) { /* mantém u */ }
    }
    if (o.loja === 'Mercado Livre' && cfg.mlMattTool) {
      try {
        var ml = new URL(u);
        if (/mercadolivre\.com\.br$/i.test(ml.hostname)) {
          ml.searchParams.set('matt_tool', cfg.mlMattTool);
          if (cfg.mlMattWord) ml.searchParams.set('matt_word', cfg.mlMattWord);
          return ml.toString();
        }
      } catch (e) { /* mantém u */ }
    }
    return u;
  }


  /* ---------- capa (imagem ou gerada) ---------- */
  /* versão maior da mesma capa: Open Library "-M" vira "-L"; Google Books ganha largura de 800 px */
  function capaGrande(url) {
    if (!url) return '';
    if (/covers\.openlibrary\.org\/b\/(id|isbn)\/[^/]+-[SM]\.jpg/.test(url)) return url.replace(/-[SM]\.jpg/, '-L.jpg');
    // Mercado Livre: a foto "2X" tem 835x1200 (~130 KB). Nas listas basta a versão "-O" (348x500, ~30 KB, 4x mais leve);
    // a página do livro continua com a grande.
    var ml = url.match(/^(https?:\/\/http2\.mlstatic\.com\/)D_(?:NQ_)?(?:NP_)?(?:2X_)?(\d+-ML[A-Z]\d+_\d+)-[A-Z]\.(webp|jpe?g|png)$/);
    if (ml) return /livro(\.html)?$/.test(location.pathname) ? ml[1] + 'D_NQ_NP_2X_' + ml[2] + '-F.webp' : ml[1] + 'D_NQ_NP_' + ml[2] + '-O.webp';
    if (/books\.google\.[a-z.]+\/books\/(content|publisher)/.test(url) && url.indexOf('fife=') === -1) {
      return url.replace(/&edge=curl/, '') + '&fife=w800';
    }
    return url;
  }

  /* no site publicado, as capas passam pela cópia guardada no Cloudflare (/capa): mais rápido e sem baixar duas vezes */
  function viaCache(url) {
    if (!url || IS_LOCAL || location.protocol === 'file:' || /^data:/.test(url)) return url;
    if (!/^https?:\/\/(covers\.openlibrary\.org|books\.google\.com|books\.googleusercontent\.com|http2\.mlstatic\.com|down-[a-z0-9-]+\.img\.susercontent\.com|raw\.githubusercontent\.com)\//.test(url)) return url;
    return '/capa?u=' + encodeURIComponent(url);
  }

  function capaHTML(o) {
    var reserva = urlCapaOpenLibrary(o.isbn);
    var grande = capaGrande(o.capaUrl);
    var src = grande || reserva;
    if (src) {
      var alts = [];
      if (grande && grande !== o.capaUrl) alts.push(o.capaUrl);          // se a versão grande falhar, usa a original
      if (o.capaUrl && reserva && reserva !== o.capaUrl) alts.push(reserva);
      var alt = alts.length ? ' data-alt="' + esc(alts.map(viaCache).join('|')) + '"' : '';
      return '<img class="capa-img" src="' + esc(viaCache(src)) + '"' + alt + ' alt="Capa de ' + esc(o.titulo) +
        '" loading="lazy" referrerpolicy="no-referrer" onload="CDH.capaCarregou(this)" onerror="CDH.capaFalhou(this)">' +
        capaGeradaHTML(o, true);
    }
    return capaGeradaHTML(o, false);
  }

  function capaGeradaHTML(o, escondida) {
    var p = PALETAS[o.genero] || ['#4A5A4F', '#1F2A23'];
    return '<div class="capa-gen"' + (escondida ? ' hidden' : '') +
      ' style="--c1:' + p[0] + ';--c2:' + p[1] + '" role="img" aria-label="Capa de ' + esc(o.titulo) + '">' +
      '<span class="capa-gen-topo">' + esc(o.genero || 'Livro') + '</span>' +
      '<span class="capa-gen-rotulo">' +
      '<span class="capa-gen-orn" aria-hidden="true">❦</span>' +
      '<strong class="capa-gen-titulo">' + esc(o.titulo) + '</strong>' +
      '<span class="capa-gen-fio" aria-hidden="true"></span>' +
      '<span class="capa-gen-autor">' + esc(o.autor) + '</span></span>' +
      '<span class="capa-gen-selo" aria-hidden="true">Colecionador de Livros</span></div>';
  }

  /* imagem que "carrega" mas é um pixel vazio também conta como falha */
  function capaCarregou(img) {
    if (img.naturalWidth && img.naturalWidth < LARGURA_MIN_CAPA) { capaFalhou(img); return; }   // pequena demais: tenta a próxima ou usa a capa gerada
    if (img.getAttribute('data-lento')) {   // chegou depois da capa gerada entrar no lugar: volta a foto
      img.removeAttribute('data-lento'); img.style.display = '';
      var gg = img.parentElement && img.parentElement.querySelector('.capa-gen'); if (gg) gg.hidden = true;
    }
    recortarMargem(img);
  }

  /* Fotos de produto (ex.: Mercado Livre) às vezes trazem o livro com margem branca em volta.
     Detecta a margem lisa e clara e mostra só o livro. Só recorta quando a borda do livro é nítida
     (assim uma capa de fundo branco não é cortada) e quando a imagem permite leitura (CORS). */
  function recortarMargem(img) {
    if (img.getAttribute('data-recorte')) return;
    img.setAttribute('data-recorte', '1');
    var src = img.currentSrc || img.src;
    if (!src || src.indexOf('data:') === 0) return;
    var mesmaOrigem = src.indexOf(location.origin + '/') === 0;
    var t = mesmaOrigem ? img : new Image();
    if (!mesmaOrigem) t.crossOrigin = 'anonymous';
    var analisar = function () {
      try {
        var W = t.naturalWidth, H = t.naturalHeight;
        var esc = Math.min(1, 400 / Math.max(W, H));          // analisa uma versão reduzida (rápido)
        var w = Math.max(1, Math.round(W * esc)), h = Math.max(1, Math.round(H * esc));
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var x = c.getContext('2d'); x.drawImage(t, 0, 0, w, h);
        var d = x.getImageData(0, 0, w, h).data;
        function claro(px, py) { var i = (py * w + px) * 4; return d[i] > 232 && d[i + 1] > 232 && d[i + 2] > 232; }
        function escuros(lin, vert) {          // fração de pixels não claros numa linha (ou coluna)
          var n = 0, tot = vert ? h : w;
          for (var k = 0; k < tot; k++) if (!(vert ? claro(lin, k) : claro(k, lin))) n++;
          return n / tot;
        }
        // anda da borda para dentro até a linha ser "livro" (maioria escura); a faixa pulada tem que ser quase toda margem lisa
        // linha de sombra: cinza neutro e uniforme (a sombra que a foto do produto deixa embaixo/do lado do livro)
        function sombra(lin, vert) {
          var tot = vert ? h : w, soma = 0, soma2 = 0, sat = 0, ini = Math.round(tot * 0.2), fim = Math.round(tot * 0.8);
          for (var k = ini; k < fim; k++) {
            var i = ((vert ? k : lin) * w + (vert ? lin : k)) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
            var l = (r + g + b) / 3; soma += l; soma2 += l * l; sat += Math.max(r, g, b) - Math.min(r, g, b);
          }
          var n = fim - ini, m = soma / n, dp = Math.sqrt(Math.max(0, soma2 / n - m * m));
          return m > 70 && dp < 14 && sat / n < 14;
        }
        function aparar(inicio, passo, limite, vert) {
          var k = inicio, lisas = 0, puladas = 0;
          while (Math.abs(k - inicio) < limite && escuros(k, vert) < 0.6) { if (escuros(k, vert) < 0.02) lisas++; puladas++; k += passo; }
          if (Math.abs(k - inicio) >= limite) return null;              // não achou a borda do livro
          if (puladas && lisas < puladas * 0.6) return null;            // não era margem lisa (ex.: capa de fundo branco)
          if (!puladas) return k;
          var maxSombra = Math.round((vert ? w : h) * 0.06), s = 0;
          while (s < maxSombra && sombra(k, vert)) { k += passo; s++; } // pula a sombra cinza
          return k + passo * Math.max(2, Math.round((vert ? w : h) * 0.01));   // e apara mais ~1% (serrilhado)
        }
        var topo = aparar(0, 1, h * 0.25, false), base = aparar(h - 1, -1, h * 0.25, false);
        var esq = aparar(0, 1, w * 0.25, true), dir = aparar(w - 1, -1, w * 0.25, true);
        if (topo === null || base === null || esq === null || dir === null) return;
        var corta = topo + (h - 1 - base) + esq + (w - 1 - dir);
        if (corta < 4) return;                                  // sem margem
        var prop = (dir - esq + 1) / (base - topo + 1);
        if (prop < 0.5 || prop > 0.85) return;                  // não parece um livro: não mexe
        var sx = Math.round(esq / esc), sy = Math.round(topo / esc);
        var sw = Math.round((dir - esq + 1) / esc), sh = Math.round((base - topo + 1) / esc);
        var c2 = document.createElement('canvas'); c2.width = sw; c2.height = sh;
        c2.getContext('2d').drawImage(t, sx, sy, sw, sh, 0, 0, sw, sh);
        img.src = c2.toDataURL('image/jpeg', 0.9);
      } catch (e) { /* imagem sem permissão de leitura: fica como está */ }
    };
    if (mesmaOrigem) analisar(); else { t.onload = analisar; t.src = src; }
  }

  /* foto que demora demais (fonte lenta, ex.: Open Library): mostra a capa gerada enquanto espera */
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.querySelectorAll) {
    setInterval(function () {
      var agora = Date.now(), alturaTela = window.innerHeight || 800;
      document.querySelectorAll('img.capa-img:not([data-lento])').forEach(function (img) {
        if (img.complete || img.style.display === 'none') return;
        var r = img.getBoundingClientRect();
        if (r.bottom < 0 || r.top > alturaTela) return;            // só as que estão na tela (as outras nem começaram)
        if (!img._t0) { img._t0 = agora; return; }
        if (agora - img._t0 > 7000) {
          img.setAttribute('data-lento', '1'); img.loading = 'eager'; img.style.display = 'none';
          var g = img.parentElement && img.parentElement.querySelector('.capa-gen'); if (g) g.hidden = false;
        }
      });
    }, 1500);
  }

  function capaFalhou(img) {
    var alt = img.getAttribute('data-alt');
    if (alt) {
      var lista = alt.split('|');
      var prox = lista.shift();
      if (lista.length) img.setAttribute('data-alt', lista.join('|')); else img.removeAttribute('data-alt');
      img.src = prox; return;
    }
    img.style.display = 'none';
    var g = img.parentElement && img.parentElement.querySelector('.capa-gen');
    if (g) g.hidden = false;
  }

  /* ---------- cabeçalho / rodapé ---------- */
  var LOGO_SVG =
    '<svg class="logo-ico" viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">' +
    '<rect x="3" y="4" width="26" height="24" rx="3" fill="#1E4D3A"/>' +
    '<path d="M9 9h5v14H9zM16 9h3.5l3.5 14h-3.5z" fill="#F7F0E1"/>' +
    '<circle cx="23.5" cy="8.5" r="2.4" fill="#7B2438"/></svg>';

  var WA = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2zm0 1.67c2.2 0 4.26.86 5.82 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23-1.48 0-2.93-.4-4.2-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.26-8.24zM8.53 7.33c-.16 0-.43.06-.66.31-.22.25-.87.85-.87 2.07 0 1.22.89 2.39 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.46-.6 1.67-1.18.21-.58.21-1.07.15-1.18-.06-.1-.23-.17-.48-.29-.25-.13-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.17.25-.64.81-.78.97-.14.17-.29.19-.54.06-.25-.13-1.05-.39-2-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.12-.15.16-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.42-.56-.43h-.48z"/></svg>';
  var TG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M21.94 4.36a1.1 1.1 0 0 0-1.5-1.03L2.7 10.2c-.9.35-.89 1.64.02 1.97l4.55 1.64 1.76 5.57c.2.62.97.82 1.45.38l2.54-2.35 4.5 3.3c.6.44 1.45.11 1.6-.62l3.12-15.73zM9.3 13.5l8.4-5.2-6.5 6.5-.25 2.6L9.3 13.5z"/></svg>';

  /* no site, links internos usam o endereço final (/guias, e não /guias.html, que redireciona); no computador, o arquivo .html */
  function linksLimpos(html) {
    if (IS_LOCAL) return html;
    return html.replace(/(href|action)="\/?(?!admin)([a-z0-9-]+)\.html(?=["#?])/g, function (m, attr, nome) { return attr + '="/' + (nome === 'index' ? '' : nome); });
  }
  if (IS_LOCAL) document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="/"]') : null;
    var m = a && a.getAttribute('href').match(/^\/([a-z0-9-]*)([?#].*)?$/);
    if (m) { e.preventDefault(); location.href = (m[1] || 'index') + '.html' + (m[2] || ''); }
  });

  function renderHeader(el) {
    if (!el) return;
    el.innerHTML = linksLimpos(
      '<header class="topo"><div class="wrap topo-in">' +
      '<a class="logo" href="index.html" aria-label="Colecionador de Livros — página inicial">' + LOGO_SVG +
      '<span class="logo-txt">Colecionador<br>de Livros</span></a>' +
      '<a class="ao-vivo ao-vivo-topo" href="index.html#ofertas" data-ao-vivo hidden><i aria-hidden="true"></i>AO VIVO · <b class="av-ofertas">0</b><span class="av-pessoas" hidden> · <b>0</b>&nbsp;online</span></a>' +
      '<form class="busca-topo" role="search" action="index.html" method="get">' +
      '<input type="search" name="q" placeholder="Buscar livro, autor…" aria-label="Buscar livro" autocomplete="off">' +
      '<button type="submit" aria-label="Buscar"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></button></form>' +
      '<nav class="nav" aria-label="Principal">' +
      '<a href="index.html#ofertas">Ofertas</a>' +
      '<a href="series.html">Séries</a>' +
      '<a href="index.html#lancamentos">Lançamentos</a>' +
      '<a href="guias.html">Guias</a>' +
      '</nav>' +
      '<div class="topo-redes">' +
      '<a class="rede rede-wa" data-rede="whatsapp" href="#" target="_blank" rel="noopener noreferrer" aria-label="Canal no WhatsApp" title="Canal no WhatsApp" hidden>'+WA+'<span>WhatsApp</span></a>' +
      '<a class="rede rede-tg" data-rede="telegram" href="#" target="_blank" rel="noopener noreferrer" aria-label="Canal no Telegram" title="Canal no Telegram" hidden>'+TG+'<span>Telegram</span></a>' +
      '</div>' +
      '<div class="topo-mob">' +
      '<a class="mob-ico mob-busca" href="index.html?busca=1" aria-label="Buscar livro" title="Buscar">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg></a>' +
      '<a class="mob-ico mob-tg" data-rede="telegram" href="#" target="_blank" rel="noopener noreferrer" aria-label="Canal no Telegram" hidden>' + TG + '</a>' +
      '<a class="mob-ico mob-wa" data-rede="whatsapp" href="#" target="_blank" rel="noopener noreferrer" aria-label="Canal no WhatsApp" hidden>' + WA + '<span>WhatsApp</span></a>' +
      '<details class="menu-mob"><summary aria-label="Abrir menu">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">' +
      '<path d="M4 7h16M4 12h16M4 17h16"/></svg></summary>' +
      '<nav class="menu-mob-painel" aria-label="Menu">' +
      '<a href="index.html#ofertas">Ofertas</a>' +
      '<a href="series.html">Séries</a>' +
      '<a href="index.html#lancamentos">Lançamentos</a>' +
      '<a href="guias.html">Guias</a>' +
      '<a href="sobre.html">Quem somos</a>' +
      '<a href="transparencia.html">Transparência</a>' +
      '</nav></details></div>' +
      '</div></header>');
  }


  function renderFooter(el) {
    if (!el) return;
    var linkAdmin = IS_LOCAL ? '<a href="admin.html">Painel (admin)</a>' : '';
    el.innerHTML = linksLimpos(
      '<footer class="rodape"><div class="wrap">' +
      '<div class="rodape-topo">' +
      '<div><a class="logo logo-claro" href="index.html">' + LOGO_SVG +
      '<span class="logo-txt">Colecionador<br>de Livros</span></a>' +
      '<p class="rodape-desc">Ofertas de livros de todos os gêneros, garimpadas nas maiores lojas do Brasil.</p></div>' +
      '<nav class="rodape-col" aria-label="Rodapé"><span class="rodape-h">Navegue</span>' +
      '<a href="index.html#ofertas">Ofertas</a><a href="series.html">Séries</a>' +
      '<a href="index.html#lancamentos">Lançamentos</a><a href="guias.html">Guias</a>' + linkAdmin + '</nav>' +
      '<nav class="rodape-col" aria-label="Sobre"><span class="rodape-h">Sobre</span>' +
      '<a href="sobre.html">Quem somos</a><a href="como-funciona.html">Como funciona</a><a href="transparencia.html">Transparência</a>' +
      '<a href="privacidade.html">Privacidade</a><a href="termos.html">Termos de uso</a></nav>' +
      '<nav class="rodape-col rodape-canais" aria-label="Canais" data-rodape-canais></nav>' +
      '</div>' +
      '<div class="rodape-legal">' +
      '<p>Como associado da Amazon, o Colecionador de Livros ganha com compras qualificadas. ' +
      'Também podemos participar dos programas de afiliados do Mercado Livre e da Shopee. ' +
      'Você não paga nada a mais por comprar pelos nossos links.</p>' +
      '<p>Os preços e a disponibilidade dos produtos estão corretos na data/horário indicados e poderão sofrer alterações. ' +
      'Quaisquer informações de preço e disponibilidade exibidas no momento da compra serão aplicáveis à compra desse produto.</p>' +
      '<p class="rodape-copy">© ' + new Date().getFullYear() + ' Colecionador de Livros</p>' +
      '</div></div></footer>');
    /* canais (WhatsApp, Telegram, Instagram): os links vêm da configuração, que carrega depois */
    var pintarCanais = function () {
      var c = getConfig(), box = el.querySelector('[data-rodape-canais]');
      if (!box) return;
      var IG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4.2"/><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"/></svg>';
      var itens = [
        [c.whatsapp || 'https://whatsapp.com/channel/0029Vb9OVKlBFLgZH3G6DM2F', 'Canal no WhatsApp', WA, 'rc-wa'],
        [c.telegram || 'https://t.me/colecionadordelivros', 'Telegram', TG, 'rc-tg'],
        [c.instagram || 'https://www.instagram.com/colecionadordelivros.oficial/', 'Instagram', IG, 'rc-ig']
      ];
      box.innerHTML = '<span class="rodape-h">Canais</span>' + itens.map(function (i) {
        return '<a class="' + i[3] + '" href="' + esc(i[0]) + '" target="_blank" rel="noopener">' + i[2] + '<span>' + esc(i[1]) + '</span></a>';
      }).join('');
    };
    pintarCanais();
    ready().then(pintarCanais);
  }

  /* botões de WhatsApp e Telegram no topo: só aparecem quando o link do canal estiver configurado */
  /* ---------- sugestões enquanto digita (busca do topo e busca do banner) ---------- */
  function buscarSugestoes(q, max) {
    var t = semAcento(q).trim(); if (t.length < 1) return [];
    var termos = t.split(/\s+/);
    var lista = getOfertasPublicas().map(function (o) {
      var tit = semAcento(o.titulo), aut = semAcento(o.autor || ''), alvo = tit + ' ' + aut + ' ' + semAcento((o.editora || '') + ' ' + (o.serie || '') + ' ' + (o.isbn || ''));
      // palavras curtas ("os", "a") só contam no começo de uma palavra; as maiores valem em qualquer parte
      var alvoP = ' ' + alvo.replace(/[^a-z0-9 ]+/g, ' ');
      if (!termos.every(function (w) { return w.length <= 3 ? alvoP.indexOf(' ' + w) !== -1 : alvo.indexOf(w) !== -1; })) return null;
      var pontos = 0;
      if (tit.indexOf(t) === 0) pontos += 100;                          // título começa com o que foi digitado
      else if ((' ' + tit).indexOf(' ' + t) !== -1) pontos += 60;     // alguma palavra do título começa assim
      else if (tit.indexOf(t) !== -1) pontos += 40;
      if ((' ' + aut).indexOf(' ' + t) !== -1) pontos += 30;          // autor
      return { o: o, p: pontos + Math.min(20, pct(o) / 5) };
    }).filter(Boolean).sort(function (a, b) { return b.p - a.p; });
    return { itens: lista.slice(0, max || 6).map(function (x) { return x.o; }), total: lista.length };
  }
  function ligarSugestoes(input, aoVerTodos) {
    if (!input || input.getAttribute('data-sug')) return;
    input.setAttribute('data-sug', '1');
    var caixa = document.createElement('div'); caixa.className = 'sugestoes'; caixa.hidden = true; caixa.setAttribute('role', 'listbox');
    var pai = input.closest('form') || input.parentElement; pai.style.position = 'relative'; pai.appendChild(caixa);
    var ativo = -1;
    function fechar() { caixa.hidden = true; ativo = -1; }
    function marcar(i) {
      var itens = caixa.querySelectorAll('.sug-item'); ativo = i;
      itens.forEach(function (el, k) { el.classList.toggle('ativo', k === i); });
    }
    input.addEventListener('input', function () {
      var celular = window.innerWidth <= 760;
      var r = buscarSugestoes(input.value, celular ? 4 : 6);
      if (!r || !r.itens || !r.itens.length) {
        if (input.value.trim().length >= 3) { caixa.innerHTML = '<div class="sug-vazio">Nenhum livro com “' + esc(input.value.trim()) + '”. <a href="index.html#pedir">Peça esse livro</a></div>'; caixa.hidden = false; }
        else fechar();
        return;
      }
      caixa.innerHTML = r.itens.map(function (o) {
        var p = pct(o);
        return '<a class="sug-item" role="option" href="' + urlLivro(o) + '\">' +
          '<span class="sug-capa">' + capaHTML(o) + '</span>' +
          '<span class="sug-txt"><strong>' + esc(o.titulo) + '</strong><small>' + esc(o.autor || '') + (o.edicao ? ' · ' + esc(o.edicao) : '') + '</small></span>' +
          (precoVencido(o) ? '<span class="sug-preco"><small>conferir</small></span></a>' : '<span class="sug-preco">' + brl(o.precoAtual) + (p > 0 ? '<small>-' + p + '%</small>' : '') + '</span></a>');
      }).join('') +
        (r.total > r.itens.length ? '<button type="button" class="sug-todos">Ver todos os ' + r.total + ' resultados para “' + esc(input.value.trim()) + '” →</button>' : '');
      caixa.hidden = false; ativo = -1;
      var todos = caixa.querySelector('.sug-todos');
      if (todos) todos.addEventListener('click', function () { fechar(); aoVerTodos(); });
    });
    input.addEventListener('keydown', function (e) {
      if (caixa.hidden) return;
      var itens = caixa.querySelectorAll('.sug-item');
      if (e.key === 'ArrowDown') { e.preventDefault(); marcar(Math.min(itens.length - 1, ativo + 1)); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(Math.max(-1, ativo - 1)); }
      else if (e.key === 'Escape') fechar();
      else if (e.key === 'Enter' && ativo >= 0 && itens[ativo]) { e.preventDefault(); location.href = itens[ativo].getAttribute('href'); }
    });
    input.addEventListener('focus', function () { if (input.value.trim().length >= 1) input.dispatchEvent(new Event('input')); });
    document.addEventListener('click', function (e) { if (!pai.contains(e.target)) fechar(); });
    pai.addEventListener('submit', fechar);
  }
  function ligarTodasSugestoes() {
    document.querySelectorAll('.busca-topo input').forEach(function (i) {
      ligarSugestoes(i, function () { var f = i.closest('form'); if (f.requestSubmit) f.requestSubmit(); else f.submit(); });
    });
    var q = document.getElementById('q'), fb = document.getElementById('form-busca');
    if (q && fb) ligarSugestoes(q, function () { if (fb.requestSubmit) fb.requestSubmit(); else fb.dispatchEvent(new Event('submit', { cancelable: true })); });
  }

  /* busca do topo: na página inicial filtra na hora; nas outras vai para index.html?q= */
  document.addEventListener('submit', function (e) {
    var f = e.target; if (!f.classList || !f.classList.contains('busca-topo')) return;
    var q = (f.q.value || '').trim(), elQ = document.getElementById('q'), fb = document.getElementById('form-busca');
    if (elQ && fb) {
      e.preventDefault(); elQ.value = q;
      if (fb.requestSubmit) fb.requestSubmit(); else fb.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  /* menu do celular (☰): fecha ao tocar fora dele, ao escolher um item ou com Esc */
  document.addEventListener('click', function (e) {
    document.querySelectorAll('details.menu-mob[open]').forEach(function (d) {
      if (!d.contains(e.target) || (e.target.closest && e.target.closest('.menu-mob-painel a'))) d.removeAttribute('open');
    });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') document.querySelectorAll('details.menu-mob[open]').forEach(function (d) { d.removeAttribute('open'); });
  });

  function outrasEdicoes(o, lista) {
    var k = chaveObra(o); if (!k) return [];
    return (lista || getOfertasPublicas()).filter(function (x) {
      return x.id !== o.id && !(o.isbn && x.isbn === o.isbn) && chaveObra(x) === k;
    }).sort(function (a, b) { return a.precoAtual - b.precoAtual; });
  }

  /* ---------- pedidos de livro: casa o texto pedido com as ofertas ---------- */
  var PALAVRAS_VAZIAS = { de: 1, da: 1, do: 1, das: 1, dos: 1, e: 1, o: 1, a: 1, os: 1, as: 1, um: 1, uma: 1, em: 1, no: 1, na: 1, livro: 1, livros: 1, volume: 1, vol: 1, the: 1, of: 1, por: 1, para: 1, com: 1 };
  function palavrasDe(t) {
    return semAcento(t).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(function (w) { return w.length >= 2 && !PALAVRAS_VAZIAS[w]; });
  }
  /* a oferta que atende um pedido: todas as palavras do pedido aparecem no título, autor ou ISBN */
  function ofertaParaPedido(texto, lista) {
    var ws = palavrasDe(texto);
    if (!ws.length) return null;
    var achadas = (lista || getOfertasPublicas()).filter(function (o) {
      var alvo = ' ' + palavrasDe([o.titulo, o.autor, o.isbn, o.serie].join(' ')).join(' ') + ' ';
      return ws.every(function (w) { return alvo.indexOf(' ' + w + ' ') !== -1; });
    });
    achadas.sort(function (a, b) { return a.precoAtual - b.precoAtual; });
    return achadas[0] || null;
  }
  var KEY_MEUS_PEDIDOS = 'cdh_meus_pedidos_v1';
  function lerMeusPedidos() { try { return JSON.parse(localStorage.getItem(KEY_MEUS_PEDIDOS) || '[]'); } catch (e) { return []; } }
  function guardarMeusPedidos(l) { try { localStorage.setItem(KEY_MEUS_PEDIDOS, JSON.stringify(l.slice(-30))); } catch (e) {} }
  function lembrarPedido(texto) {
    var l = lerMeusPedidos().filter(function (p) { return semAcento(p.texto) !== semAcento(texto); });
    l.push({ texto: texto, em: new Date().toISOString() });
    guardarMeusPedidos(l);
  }
  /* mostra no topo um aviso quando um livro que esta pessoa pediu (neste aparelho) entrou no site */
  function avisarPedidosAtendidos() {
    var l = lerMeusPedidos(); if (!l.length || document.getElementById('aviso-pedido')) return;
    var alvo = null, oferta = null;
    for (var i = 0; i < l.length && !oferta; i++) {
      if (l[i].avisado) continue;
      var o = ofertaParaPedido(l[i].texto);
      if (o) { alvo = l[i]; oferta = o; }
    }
    if (!oferta) return;
    var href = urlLivro(oferta);
    var d = document.createElement('div');
    d.id = 'aviso-pedido'; d.className = 'aviso-pedido'; d.setAttribute('role', 'status');
    d.innerHTML = '<div class="wrap aviso-pedido-in"><span>📚 <strong>O livro que você pediu chegou!</strong> ' + esc(oferta.titulo) + ' por <strong>' + brl(oferta.precoAtual) + '</strong></span>' +
      '<a class="aviso-pedido-ver" href="' + esc(href) + '">Ver oferta →</a><button type="button" class="aviso-pedido-x" aria-label="Fechar aviso">✕</button></div>';
    var marcar = function () { alvo.avisado = new Date().toISOString(); guardarMeusPedidos(l); d.remove(); };
    d.querySelector('.aviso-pedido-x').addEventListener('click', marcar);
    d.querySelector('.aviso-pedido-ver').addEventListener('click', function () { alvo.avisado = new Date().toISOString(); guardarMeusPedidos(l); });
    var topo = document.getElementById('site-header');
    if (topo && topo.parentNode) topo.parentNode.insertBefore(d, topo.nextSibling); else document.body.prepend(d);
  }

  function aplicarRedes() {
    var cfg = getConfig();
    document.querySelectorAll('[data-rede]').forEach(function (a) {
      var url = cfg[a.getAttribute('data-rede')];
      if (/^https:\/\//i.test(url || '')) { a.href = url; a.hidden = false; }
    });
  }

  function aplicarConfigNoDOM() {
    var cfg = getConfig();
    document.querySelectorAll('[data-cfg]').forEach(function (el) {
      var k = el.getAttribute('data-cfg');
      if (cfg[k]) el.textContent = cfg[k];
    });
    aplicarRedes();
  }

  /* ---------- minha coleção ---------- */
  function chaveLivro(o) {
    var isbn = String(o.isbn || '').replace(/[^0-9Xx]/g, '');
    if (isbn) return 'isbn:' + isbn;
    return 'tit:' + semAcento((o.titulo || '') + '|' + (o.autor || '')).replace(/\s+/g, ' ').trim();
  }

  function getColecao() {
    try {
      var arr = JSON.parse(localStorage.getItem(KEY_COLECAO) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (e) { return []; }
  }

  function saveColecao(lista) {
    localStorage.setItem(KEY_COLECAO, JSON.stringify(lista));
  }

  function getMetaAnual() {
    var n = parseInt(localStorage.getItem(KEY_META), 10);
    return n > 0 ? n : 12;
  }

  function setMetaAnual(n) {
    localStorage.setItem(KEY_META, String(Math.max(1, parseInt(n, 10) || 12)));
  }

  function addColecao(o, status) {
    var lista = getColecao();
    var chave = chaveLivro(o);
    var existente = lista.filter(function (x) { return x.chave === chave; })[0];
    if (existente) return existente;
    var item = {
      chave: chave,
      id: o.id || '',
      titulo: o.titulo,
      autor: o.autor || '',
      editora: o.editora || '',
      genero: o.genero || 'Não-ficção',
      isbn: o.isbn || '',
      capaUrl: o.capaUrl || '',
      status: status || 'quero',
      nota: 0,
      adicionadoEm: new Date().toISOString(),
      finalizadoEm: status === 'li' ? new Date().toISOString() : ''
    };
    lista.unshift(item);
    saveColecao(lista);
    return item;
  }

  function removeColecao(chave) {
    saveColecao(getColecao().filter(function (x) { return x.chave !== chave; }));
  }

  function setStatusColecao(chave, status) {
    var lista = getColecao();
    lista.forEach(function (x) {
      if (x.chave === chave) {
        x.status = status;
        if (status === 'li') { if (!x.finalizadoEm) x.finalizadoEm = new Date().toISOString(); }
        else { x.finalizadoEm = ''; }
      }
    });
    saveColecao(lista);
  }

  function toast(msg) {
    var el = document.getElementById('cdh-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cdh-toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('on'); }, 2400);
  }

  function botaoColecaoHTML(o, comTexto) {
    return '';   // "Minha coleção" foi retirada do site (ficava só no aparelho, sem sincronizar)
    // eslint-disable-next-line no-unreachable
    return '<button type="button" class="btn-colecao' + (comTexto ? ' btn-colecao-texto' : '') +
      '" data-colecao="' + esc(o.id) + '" aria-pressed="false" title="Adicionar à minha coleção">' +
      '<span class="ic" aria-hidden="true">＋</span>' +
      (comTexto ? '<span class="tx">Adicionar à minha coleção</span>' : '') +
      '<span class="sr-only">Adicionar à minha coleção</span></button>';
  }

  function marcarBotoes(raiz) {
    var chaves = {};
    getColecao().forEach(function (x) { chaves[x.chave] = true; });
    var mapaId = {};
    getOfertas().forEach(function (o) { mapaId[o.id] = chaveLivro(o); });
    (raiz || document).querySelectorAll('[data-colecao]').forEach(function (b) {
      var tem = !!chaves[mapaId[b.getAttribute('data-colecao')]];
      b.setAttribute('aria-pressed', tem ? 'true' : 'false');
      b.title = tem ? 'Remover da minha coleção' : 'Adicionar à minha coleção';
      var ic = b.querySelector('.ic');
      var tx = b.querySelector('.tx');
      if (ic) ic.textContent = tem ? '✓' : '＋';
      if (tx) tx.textContent = tem ? 'Na minha coleção' : 'Adicionar à minha coleção';
    });
    document.querySelectorAll('[data-colecao-count]').forEach(function (s) {
      var n = getColecao().length;
      s.textContent = n;
      s.hidden = n === 0;
    });
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-colecao]');
    if (!b) return;
    e.preventDefault();
    var id = b.getAttribute('data-colecao');
    var o = getOfertas().filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    var chave = chaveLivro(o);
    var tem = getColecao().some(function (x) { return x.chave === chave; });
    if (tem) {
      removeColecao(chave);
      toast('Removido da sua coleção');
    } else {
      addColecao(o, 'quero');
      toast('Adicionado à sua coleção em "Quero ler" ✓');
    }
    marcarBotoes();
    document.dispatchEvent(new CustomEvent('cdh:colecao'));
  });

  document.addEventListener('DOMContentLoaded', function () { marcarBotoes(); });

  /* capa abaixo disso fica borrada no site: é recusada (o site usa a capa gerada no lugar) */
  var LARGURA_MIN_CAPA = 250;
  var AO_VIVO_PESSOAS = false;       // contador de pessoas online: desligado por enquanto (mude para true para religar)
  var AO_VIVO_MIN = 3;               // abaixo disso a parte "online" fica escondida
  var AO_VIVO_INTERVALO = 60000;     // cada aba avisa que está aberta a cada 60 s (só enquanto visível)
  function urlCapaOpenLibrary(isbn) {
    var l = isbn10Para13(isbn);
    return l ? 'https://covers.openlibrary.org/b/isbn/' + l + '-L.jpg?default=false' : '';
  }
  function isbn10Para13(isbn) {
    var l = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (l.length === 13) return l;
    if (l.length !== 10) return '';
    var base = '978' + l.slice(0, 9), soma = 0;
    for (var i = 0; i < 12; i++) soma += parseInt(base.charAt(i), 10) * (i % 2 ? 3 : 1);
    return base + String((10 - (soma % 10)) % 10);
  }

  function iniciarAoVivo() {
    ready().then(function () {
      var n = getOfertasPublicas().length;
      var els = document.querySelectorAll('[data-ao-vivo]');
      for (var k = 0; k < els.length; k++) {
        var b = els[k].querySelector('.av-ofertas');
        if (b) b.textContent = n.toLocaleString('pt-BR');
        els[k].hidden = !n;
        els[k].title = n + (n === 1 ? ' oferta no ar agora' : ' ofertas no ar agora');
      }
    });
    if (!AO_VIVO_PESSOAS || IS_LOCAL || /admin\.html$/.test(location.pathname)) return;
    var id = '';
    try { id = sessionStorage.getItem('cdh_aba') || ''; } catch (e) { /* sem storage */ }
    if (!id) {
      id = (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).replace(/[^a-z0-9]/g, '');
      try { sessionStorage.setItem('cdh_aba', id); } catch (e) { /* sem storage */ }
    }
    var ultimo = 0;
    function mostrar(n) {
      var els = document.querySelectorAll('[data-ao-vivo] .av-pessoas');
      for (var k = 0; k < els.length; k++) {
        els[k].hidden = !(n >= AO_VIVO_MIN);
        var num = els[k].querySelector('b');
        if (num) num.textContent = n.toLocaleString('pt-BR');
      }
    }
    function avisar() {
      if (document.visibilityState === 'hidden') return;
      if (Date.now() - ultimo < 20000) return;
      ultimo = Date.now();
      fetch('/api/ao-vivo?id=' + id, { method: 'POST', cache: 'no-store', keepalive: true })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (d) { if (d && typeof d.ativos === 'number') mostrar(d.ativos); })
        .catch(function () { /* sem contador: só a parte de ofertas aparece */ });
    }
    avisar();
    setInterval(avisar, AO_VIVO_INTERVALO);
    document.addEventListener('visibilitychange', avisar);
  }
  /* ---------- contagem de cliques em "Ver oferta" (só o código da oferta, sem dado pessoal) ---------- */
  /* endereços legíveis: /livro/o-pequeno-principe-harperkids-capa-dura (montados no servidor para o Google).
     No PC (localhost) não há servidor de páginas: usa o endereço antigo. */
  function urlLivro(o) { return IS_LOCAL ? 'livro.html?id=' + encodeURIComponent(o.id) : '/livro/' + NUCLEO.slugLivro(o); }
  /* oferta cadastrada há menos de 24 h (o id guarda o momento do cadastro: o-<tempo em base 36>...) */
  function ehNovo(o) {
    var m = /^o-([0-9a-z]{8})/.exec(String(o && o.id || ''));
    if (!m) return false;
    var t = parseInt(m[1], 36);
    return t > 1.6e12 && Date.now() - t < 864e5 && Date.now() - t >= 0;
  }
  function urlSerie(nome) { var s = NUCLEO.slugify(nome); return IS_LOCAL ? 'series.html?s=' + encodeURIComponent(s) : '/serie/' + s; }

  /* de onde veio a visita (só o tipo do site: google, instagram...; nada pessoal), guardado até fechar a aba */
  function origemVisita() {
    try { var g = sessionStorage.getItem('cdh_origem'); if (g) return g; } catch (e) {}
    var o = 'direto';
    try {
      var utm = (new URLSearchParams(location.search).get('utm_source') || '').toLowerCase();
      var ref = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : '';
      var t = utm || ref;
      if (ref === location.hostname.replace(/^www\./, '')) t = '';
      var MAPA = [[/gemini\.google/, 'gemini'], [/google\./, 'google'], [/bing\.com/, 'bing'], [/copilot/, 'copilot'], [/duckduckgo/, 'duckduckgo'], [/yahoo/, 'yahoo'], [/ecosia/, 'ecosia'],
        [/chatgpt|openai/, 'chatgpt'], [/perplexity/, 'perplexity'], [/claude\.ai|anthropic/, 'claude'],
        [/instagram|^ig$/, 'instagram'], [/facebook|^fb$/, 'facebook'], [/whatsapp|wa\.me/, 'whatsapp'], [/t\.me|telegram/, 'telegram'],
        [/twitter|^x\.com|t\.co$/, 'twitter'], [/youtube|youtu\.be/, 'youtube'], [/pinterest/, 'pinterest'], [/tiktok/, 'tiktok']];
      if (t) { o = 'outro-site'; for (var i = 0; i < MAPA.length; i++) if (MAPA[i][0].test(t)) { o = MAPA[i][1]; break; } }
    } catch (e) {}
    try { sessionStorage.setItem('cdh_origem', o); } catch (e) {}
    return o;
  }
  /* conta uma visita por aba (por origem), para saber quanto vem do Google, das IAs e dos canais */
  /* aparelho do dono do site: abrir o painel online, ou colecionadordelivros.com.br/?naocontar=1, marca este navegador
     e as visitas e cliques dele deixam de entrar na contagem (?naocontar=0 desfaz) */
  function naoContar() { try { return localStorage.getItem('cdh_nao_contar') === '1'; } catch (e) { return false; } }
  (function () {
    if (IS_LOCAL) return;
    var v = null;
    try { v = new URLSearchParams(location.search).get('naocontar'); } catch (e) { return; }
    if (/^\/admin/.test(location.pathname)) v = v === '0' ? '0' : '1';
    if (v !== '0' && v !== '1') return;
    try { if (v === '1') localStorage.setItem('cdh_nao_contar', '1'); else localStorage.removeItem('cdh_nao_contar'); } catch (e) { return; }
    if (/^\/admin/.test(location.pathname)) return;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}
    var avisar = function () {
      var d = document.createElement('div');
      d.setAttribute('role', 'status');
      d.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:60;background:#163A2C;color:#fff;padding:12px 18px;border-radius:10px;font-size:.95rem;max-width:90vw;text-align:center';
      d.textContent = v === '1' ? '✓ As visitas deste navegador não entram mais na contagem.' : 'As visitas deste navegador voltaram a contar.';
      document.body.appendChild(d); setTimeout(function () { d.remove(); }, 6000);
    };
    if (document.body) avisar(); else document.addEventListener('DOMContentLoaded', avisar);
  })();
  function registrarEntrada() {
    if (IS_LOCAL || naoContar() || /admin/.test(location.pathname)) return;
    try { if (sessionStorage.getItem('cdh_entrada')) return; sessionStorage.setItem('cdh_entrada', '1'); } catch (e) { return; }
    var volta = false;
    try { volta = !!localStorage.getItem('cdh_ja_visitou'); localStorage.setItem('cdh_ja_visitou', new Date().toISOString().slice(0, 10)); } catch (e) {}
    var corpo = JSON.stringify({ origem: origemVisita(), volta: volta });
    try { if (navigator.sendBeacon && navigator.sendBeacon('/api/entrada', new Blob([corpo], { type: 'application/json' }))) return; } catch (e) {}
    fetch('/api/entrada', { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo, keepalive: true }).catch(function () {});
  }
  if (!/^(localhost|127\.)/.test(location.hostname)) registrarEntrada();

  /* eventos de medição: só contagens (nome do evento + lugar), nada pessoal */
  var EVENTOS_ENVIADOS = {};
  function evento(nome, lugar, umaVez) {
    if (IS_LOCAL || naoContar() || /admin/.test(location.pathname)) return;
    var chave = nome + '|' + (lugar || '');
    if (umaVez) {
      if (EVENTOS_ENVIADOS[chave]) return;
      try { if (sessionStorage.getItem('cdh_ev_' + chave)) return; sessionStorage.setItem('cdh_ev_' + chave, '1'); } catch (e) {}
    }
    EVENTOS_ENVIADOS[chave] = true;
    var corpo = JSON.stringify({ nome: nome, lugar: String(lugar || '').slice(0, 40) });
    try { if (navigator.sendBeacon && navigator.sendBeacon('/api/evento', new Blob([corpo], { type: 'application/json' }))) return; } catch (e) {}
    fetch('/api/evento', { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo, keepalive: true }).catch(function () {});
  }
  /* de que parte da página veio o clique: data-lugar no botão ou no bloco; senão, o id da seção */
  function lugarDe(el) {
    var l = el.closest('[data-lugar]');
    if (l) return l.getAttribute('data-lugar');
    var sec = el.closest('section[id], div[id]');
    return sec ? sec.id : 'outro';
  }
  function iniciarCliques() {
    if (IS_LOCAL || naoContar() || /admin\.html$/.test(location.pathname)) return;
    var porLink = null;
    function ofertaDoLink(href) {
      if (!porLink) {
        porLink = {};
        getOfertasPublicas().forEach(function (o) { porLink[linkFinal(o)] = o; });
      }
      return porLink[href];
    }
    function registrar(e) {
      if (e.type === 'auxclick' && e.button !== 1) return;
      var alvo = e.target && e.target.closest ? e.target : null;
      if (!alvo) return;
      var a = alvo.closest('a[rel~="sponsored"]');
      if (!a) {
        // toque na capa ou no título de um card: o leitor quis ler antes de ir à loja
        var d = alvo.closest('.card-capa, .card-titulo a, .spot-capa, .spot-titulo a, .fx-trilho a');
        if (d) evento('clique_detalhe', lugarDe(d));
        return;
      }
      var o = ofertaDoLink(a.getAttribute('href'));
      if (!o) return;
      var corpo = JSON.stringify({ id: o.id, origem: origemVisita(), lugar: lugarDe(a), selo: a.getAttribute('data-selo') || 'nenhum', frescor: faixaFrescor(o) });
      try {
        if (navigator.sendBeacon && navigator.sendBeacon('/api/clique', new Blob([corpo], { type: 'application/json' }))) return;
      } catch (er) { /* usa o fetch abaixo */ }
      fetch('/api/clique', { method: 'POST', headers: { 'content-type': 'application/json' }, body: corpo, keepalive: true }).catch(function () {});
    }
    document.addEventListener('click', registrar, true);
    document.addEventListener('auxclick', registrar, true);
  }
  ready().then(iniciarCliques);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciarAoVivo);
  else iniciarAoVivo();

  window.CDH = {
    GENEROS: GENEROS,
    PALETAS: PALETAS,
    IS_LOCAL: IS_LOCAL,
    esc: esc,
    semAcento: semAcento,
    limparAutor: limparAutor,
    autorSuspeito: autorSuspeito,
    brl: brl,
    pct: pct,
    urlLivro: urlLivro,
    ehNovo: ehNovo,
    urlSerie: urlSerie,
    slugify: NUCLEO.slugify,
    slugLoja: slugLoja,
    quando: quando,
    quandoHTML: quandoHTML,
    evento: evento,
    INICIO: IS_LOCAL ? 'index.html' : '/',
    PAG_SERIES: IS_LOCAL ? 'series.html' : '/series',
    atualizarQuandos: atualizarQuandos,
    idadeHoras: idadeHoras,
    precoVencido: precoVencido,
    faixaFrescor: faixaFrescor,
    textoBotaoLoja: textoBotaoLoja,
    avisoPrecoLoja: avisoPrecoLoja,
    HORAS_VALIDADE: HORAS_VALIDADE,
    dataBR: dataBR,
    isbn13Para10: isbn13Para10,
    extrairAsin: extrairAsin,
    amostras: amostras,
    configPadrao: configPadrao,
    ready: ready,
    estatisticas: estatisticas,
    menorEm30: menorEm30,
    getOrigem: getOrigem,
    getOfertas: getOfertas,
    getOfertasPublicas: getOfertasPublicas,
    ofertaParaPedido: ofertaParaPedido,
    detectarSerie: detectarSerie,
    separarEdicao: separarEdicao,
    outrasEdicoes: outrasEdicoes,
    semCaixaAlta: semCaixaAlta,
    serieDe: serieDe,
    lembrarPedido: lembrarPedido,
    avisarPedidosAtendidos: avisarPedidosAtendidos,
    ofertaParada: ofertaParada,
    DIAS_SEM_CONFERIR: DIAS_SEM_CONFERIR,
    saveOfertas: saveOfertas,
    resetOfertas: resetOfertas,
    getConfig: getConfig,
    saveConfig: saveConfig,
    linkFinal: linkFinal,
    ehLinkDeImagem: ehLinkDeImagem,
    capaHTML: capaHTML,
    capaFalhou: capaFalhou,
    capaCarregou: capaCarregou,
    capaGrande: capaGrande,
    LARGURA_MIN_CAPA: LARGURA_MIN_CAPA,
    isbn10Para13: isbn10Para13,
    urlCapaOpenLibrary: urlCapaOpenLibrary,
    renderHeader: renderHeader,
    renderFooter: renderFooter,
    aplicarConfigNoDOM: aplicarConfigNoDOM,
    ICONE_WA: WA,
    ICONE_TG: TG,
    chaveLivro: chaveLivro,
    getColecao: getColecao,
    saveColecao: saveColecao,
    getMetaAnual: getMetaAnual,
    setMetaAnual: setMetaAnual,
    addColecao: addColecao,
    removeColecao: removeColecao,
    setStatusColecao: setStatusColecao,
    botaoColecaoHTML: botaoColecaoHTML,
    marcarBotoes: marcarBotoes,
    toast: toast
  };
})();
