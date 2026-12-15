/* Colecionador de Livros — núcleo compartilhado (dados remotos/locais, helpers, cabeçalho/rodapé, coleção) */
(function () {
  'use strict';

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

  function quando(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var agora = new Date();
    var hh = d.getHours() + 'h' + String(d.getMinutes()).padStart(2, '0');
    var mesmoDia = d.toDateString() === agora.toDateString();
    var ontem = new Date(agora.getTime() - 86400000).toDateString() === d.toDateString();
    if (mesmoDia) return 'conferido hoje às ' + hh;
    if (ontem) return 'conferido ontem às ' + hh;
    return 'conferido em ' + d.toLocaleDateString('pt-BR');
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

  function ready(opcoes) {
    if (promessaReady && !(opcoes && opcoes.forcar)) return promessaReady;
    var ehAdmin = !!(opcoes && opcoes.admin);

    if (location.protocol === 'file:') {
      var loc = lerLocalOfertas();
      cacheOfertas = loc || amostras();
      origemDados = loc ? 'local' : 'exemplo';
      cacheConfig = mesclarConfig(null, lerLocalConfig());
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
  function getOfertasPublicas() {
    return getOfertas().filter(function (o) { return !o.expirado; });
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

  function linkFinal(o) {
    var u = o.link || linkBusca(o);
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

  function textoDivulgacao(o) {
    var p = pct(o);
    var linhas = [];
    linhas.push((p >= 30 ? '🔥 ' : '📚 ') + o.titulo + (o.autor ? ' — ' + o.autor : ''));
    if (o.precoCapa > o.precoAtual) {
      linhas.push('De ' + brl(o.precoCapa) + ' por ' + brl(o.precoAtual) + (p > 0 ? ' (-' + p + '%)' : ''));
    } else {
      linhas.push('Por ' + brl(o.precoAtual));
    }
    if (o.aviso) linhas.push('⚠️ ' + o.aviso);
    linhas.push('Loja: ' + o.loja);
    linhas.push('👉 ' + linkFinal(o));
    linhas.push('');
    linhas.push('Preço sujeito a alteração na loja.');
    return linhas.join('\n');
  }

  /* ---------- capa (imagem ou gerada) ---------- */
  /* versão maior da mesma capa: Open Library "-M" vira "-L"; Google Books ganha largura de 800 px */
  function capaGrande(url) {
    if (!url) return '';
    if (/covers\.openlibrary\.org\/b\/(id|isbn)\/[^/]+-[SM]\.jpg/.test(url)) return url.replace(/-[SM]\.jpg/, '-L.jpg');
    if (/books\.google\.[a-z.]+\/books\/(content|publisher)/.test(url) && url.indexOf('fife=') === -1) {
      return url.replace(/&edge=curl/, '') + '&fife=w800';
    }
    return url;
  }

  /* no site publicado, as capas passam pela cópia guardada no Cloudflare (/capa): mais rápido e sem baixar duas vezes */
  function viaCache(url) {
    if (!url || IS_LOCAL || location.protocol === 'file:' || /^data:/.test(url)) return url;
    if (!/^https?:\/\/(covers\.openlibrary\.org|books\.google\.com|books\.googleusercontent\.com|http2\.mlstatic\.com|down-[a-z0-9-]+\.img\.susercontent\.com)\//.test(url)) return url;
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

  function renderHeader(el) {
    if (!el) return;
    el.innerHTML =
      '<header class="topo"><div class="wrap topo-in">' +
      '<a class="logo" href="index.html" aria-label="Colecionador de Livros — página inicial">' + LOGO_SVG +
      '<span class="logo-txt">Colecionador<br>de Livros</span></a>' +
      '<a class="ao-vivo ao-vivo-topo" href="index.html#ofertas" data-ao-vivo hidden><i aria-hidden="true"></i>AO VIVO · <b class="av-ofertas">0</b><span class="av-pessoas" hidden> · <b>0</b>&nbsp;online</span></a>' +
      '<nav class="nav" aria-label="Principal">' +
      '<a href="index.html#ofertas">Ofertas</a>' +
      '<a href="series.html">Séries</a>' +
      '<a href="index.html#lancamentos">Lançamentos</a>' +
      '<a href="colecao.html">Minha coleção <span class="nav-badge" data-colecao-count hidden></span></a>' +
      '<a href="guias.html">Guias</a>' +
      '<a href="index.html#canais">Canais</a>' +
      '</nav>' +
      '<div class="topo-mob">' +
      '<a class="mob-colecao" href="colecao.html">Minha coleção <span class="nav-badge" data-colecao-count hidden></span></a>' +
      '<details class="menu-mob"><summary aria-label="Abrir menu">' +
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">' +
      '<path d="M4 7h16M4 12h16M4 17h16"/></svg></summary>' +
      '<nav class="menu-mob-painel" aria-label="Menu">' +
      '<a href="index.html#ofertas">Ofertas</a>' +
      '<a href="series.html">Séries</a>' +
      '<a href="index.html#lancamentos">Lançamentos</a>' +
      '<a href="colecao.html">Minha coleção</a>' +
      '<a href="guias.html">Guias</a>' +
      '<a href="index.html#canais">Canais</a>' +
      '<a href="sobre.html">Quem somos</a>' +
      '<a href="transparencia.html">Transparência</a>' +
      '</nav></details></div>' +
      '</div></header>';
  }

  function renderPrateleira(el) {
    if (!el) return;
    var cores = ['#7B2438', '#1E4D3A', '#B5651D', '#26354F', '#8A6A3A', '#2F5D46', '#5B3A6B', '#A8442E', '#3B7D8C', '#6B4A2B'];
    var html = '';
    var seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 70; i++) {
      var alt = 46 + Math.round(rnd() * 38);
      var larg = 9 + Math.round(rnd() * 11);
      var cor = cores[Math.floor(rnd() * cores.length)];
      var inc = rnd() > 0.93 ? ' style="transform:rotate(' + (rnd() > 0.5 ? 8 : -8) + 'deg);' : ' style="';
      html += '<i' + inc + 'height:' + alt + 'px;width:' + larg + 'px;background:' + cor + '"></i>';
    }
    el.innerHTML = '<div class="prateleira-livros">' + html + '</div><div class="prateleira-base"></div>';
  }

  function renderFooter(el) {
    if (!el) return;
    var linkAdmin = IS_LOCAL ? '<a href="admin.html">Painel (admin)</a>' : '';
    el.innerHTML =
      '<footer class="rodape"><div class="wrap">' +
      '<div class="rodape-topo">' +
      '<div><a class="logo logo-claro" href="index.html">' + LOGO_SVG +
      '<span class="logo-txt">Colecionador<br>de Livros</span></a>' +
      '<p class="rodape-desc">Ofertas de livros de todos os gêneros, garimpadas nas maiores lojas do Brasil.</p></div>' +
      '<nav class="rodape-col" aria-label="Rodapé"><span class="rodape-h">Navegue</span>' +
      '<a href="index.html#ofertas">Ofertas</a><a href="series.html">Séries</a>' +
      '<a href="index.html#lancamentos">Lançamentos</a><a href="colecao.html">Minha coleção</a><a href="guias.html">Guias</a>' + linkAdmin + '</nav>' +
      '<nav class="rodape-col" aria-label="Sobre"><span class="rodape-h">Sobre</span>' +
      '<a href="sobre.html">Quem somos</a><a href="transparencia.html">Transparência</a>' +
      '<a href="privacidade.html">Privacidade</a></nav>' +
      '</div>' +
      '<div class="rodape-legal">' +
      '<p>Como associado da Amazon, o Colecionador de Livros ganha com compras qualificadas. ' +
      'Também podemos participar dos programas de afiliados do Mercado Livre e da Shopee. ' +
      'Você não paga nada a mais por comprar pelos nossos links.</p>' +
      '<p>Os preços e a disponibilidade dos produtos estão corretos na data/horário indicados e poderão sofrer alterações. ' +
      'Quaisquer informações de preço e disponibilidade exibidas no momento da compra serão aplicáveis à compra desse produto.</p>' +
      '<p class="rodape-copy">© ' + new Date().getFullYear() + ' Colecionador de Livros</p>' +
      '</div></div></footer>';
  }

  function aplicarConfigNoDOM() {
    var cfg = getConfig();
    document.querySelectorAll('[data-cfg]').forEach(function (el) {
      var k = el.getAttribute('data-cfg');
      if (cfg[k]) el.textContent = cfg[k];
    });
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

  /* ---------- consulta de ISBN (BrasilAPI -> Open Library -> Google Books) ---------- */
  /* Os assuntos que as bases devolvem costumam vir errados para clássicos (ex.: "Aventura, mar" para Tolstói).
     Autor e editora de clássicos são mais confiáveis, então são conferidos antes. */
  var AUTORES_CLASSICOS = [
    'tolsto', 'dostoi', 'dostoe', 'tchekh', 'chekh', 'gogol', 'puchkin', 'pushkin', 'turgu', 'kafka',
    'machado de assis', 'jose de alencar', 'eca de quei', 'aluisio azevedo', 'lima barreto', 'graciliano',
    'clarice lispector', 'guimaraes rosa', 'monteiro lobato', 'castro alves', 'alvares de azevedo',
    'jane austen', 'bronte', 'dickens', 'shakespeare', 'oscar wilde', 'edgar allan poe', 'victor hugo',
    'flaubert', 'balzac', 'stendhal', 'zola', 'dumas', 'verne', 'cervantes', 'dante alighieri', 'homero',
    'goethe', 'camus', 'hermann hesse', 'thomas mann', 'james joyce', 'virginia woolf', 'scott fitzgerald',
    'hemingway', 'steinbeck', 'melville', 'mark twain', 'joseph conrad', 'stevenson', 'mary shelley',
    'bram stoker', 'kipling', 'maquiavel', 'sun tzu', 'platao', 'aristoteles', 'seneca', 'marco aurelio',
    'nietzsche', 'voltaire', 'rousseau', 'proust', 'swift', 'defoe', 'lewis carroll', 'jack london'
  ];
  var EDITORAS_CLASSICOS = ['principis', 'garnier', 'martin claret', 'via leitura', 'antofagica', 'l&pm'];

  /* regras de alta confiança (box no título, autor ou editora de clássicos); devolve também o motivo */
  function generoForte(titulo, autor, editora) {
    var tit = semAcento(titulo);
    if (/\b(box|trilogia|colecao completa)\b/.test(tit)) return { genero: 'Box e coleções', motivo: 'box/coleção no título' };
    var quem = semAcento((autor || '') + ' ' + (titulo || ''));
    for (var a = 0; a < AUTORES_CLASSICOS.length; a++) {
      if (quem.indexOf(AUTORES_CLASSICOS[a]) !== -1) return { genero: 'Clássicos', motivo: 'autor clássico' };
    }
    var ed = semAcento((editora || '') + ' ' + (autor || ''));   // às vezes a editora vem no lugar do autor
    for (var e = 0; e < EDITORAS_CLASSICOS.length; e++) {
      if (ed.indexOf(EDITORAS_CLASSICOS[e]) !== -1) return { genero: 'Clássicos', motivo: 'editora de clássicos' };
    }
    return null;
  }

  function mapearGenero(categorias, titulo, autor, editora) {
    var forte = generoForte(titulo, autor, editora);
    if (forte) return forte.genero;
    var t = semAcento((categorias || []).join(' ') + ' ' + (titulo || ''));
    // a ordem importa: as regras mais específicas vêm antes ("romance" em português também quer dizer "novel")
    var regras = [
      ['box e colecoes', 'Box e coleções'], ['box ', 'Box e coleções'], ['trilogia', 'Box e coleções'], ['colecao', 'Box e coleções'],
      ['comics', 'HQs e mangás'], ['graphic novel', 'HQs e mangás'], ['manga', 'HQs e mangás'], ['quadrinhos', 'HQs e mangás'], [' hq', 'HQs e mangás'],
      ['horror', 'Terror'], ['terror', 'Terror'],
      ['science fiction', 'Ficção científica'], ['ficcao cientifica', 'Ficção científica'], ['distopia', 'Ficção científica'], ['dystopia', 'Ficção científica'],
      ['fantasy', 'Fantasia'], ['fantasia', 'Fantasia'], ['magia', 'Fantasia'], ['dragao', 'Fantasia'], ['dragoes', 'Fantasia'],
      ['thriller', 'Suspense'], ['mystery', 'Suspense'], ['crime', 'Suspense'], ['suspense', 'Suspense'], ['policial', 'Suspense'], ['misterio', 'Suspense'],
      ['poetry', 'Poesia'], ['poesia', 'Poesia'], ['poemas', 'Poesia'],
      ['juvenile', 'Infantojuvenil'], ['children', 'Infantojuvenil'], ['young adult', 'Infantojuvenil'], ['infantojuvenil', 'Infantojuvenil'], ['infantil', 'Infantojuvenil'], ['juvenil', 'Infantojuvenil'],
      ['self-help', 'Autoajuda'], ['autoajuda', 'Autoajuda'], ['auto-ajuda', 'Autoajuda'], ['desenvolvimento pessoal', 'Autoajuda'], ['habito', 'Autoajuda'],
      ['biography', 'Biografias'], ['autobiography', 'Biografias'], ['biografia', 'Biografias'], ['memorias', 'Biografias'], ['memoir', 'Biografias'],
      ['business', 'Negócios e economia'], ['economics', 'Negócios e economia'], ['negocios', 'Negócios e economia'], ['economia', 'Negócios e economia'],
      ['financas', 'Negócios e economia'], ['finance', 'Negócios e economia'], ['investimento', 'Negócios e economia'], ['empreendedor', 'Negócios e economia'],
      ['religion', 'Religião e espiritualidade'], ['religiao', 'Religião e espiritualidade'], ['espiritualidade', 'Religião e espiritualidade'],
      ['spirituality', 'Religião e espiritualidade'], ['biblia', 'Religião e espiritualidade'], ['bible', 'Religião e espiritualidade'], ['cristianismo', 'Religião e espiritualidade'],
      ['cooking', 'Culinária'], ['culinaria', 'Culinária'], ['receitas', 'Culinária'], ['gastronomia', 'Culinária'],
      ['health', 'Saúde e bem-estar'], ['saude', 'Saúde e bem-estar'], ['medicine', 'Saúde e bem-estar'], ['medicina', 'Saúde e bem-estar'], ['nutricao', 'Saúde e bem-estar'], ['fitness', 'Saúde e bem-estar'],
      ['philosophy', 'Política, filosofia e sociedade'], ['filosofia', 'Política, filosofia e sociedade'], ['political', 'Política, filosofia e sociedade'],
      ['politica', 'Política, filosofia e sociedade'], ['social science', 'Política, filosofia e sociedade'], ['sociologia', 'Política, filosofia e sociedade'],
      ['ciencias sociais', 'Política, filosofia e sociedade'], ['antropologia', 'Política, filosofia e sociedade'],
      ['history', 'História'], ['historia', 'História'],
      ['art', 'Arte e fotografia'], ['photography', 'Arte e fotografia'], ['fotografia', 'Arte e fotografia'], ['music', 'Arte e fotografia'], ['musica', 'Arte e fotografia'], ['cinema', 'Arte e fotografia'], ['design', 'Arte e fotografia'],
      ['language arts', 'Estudos e idiomas'], ['foreign language', 'Estudos e idiomas'], ['education', 'Estudos e idiomas'], ['educacao', 'Estudos e idiomas'],
      ['dicionario', 'Estudos e idiomas'], ['gramatica', 'Estudos e idiomas'], ['idiomas', 'Estudos e idiomas'], ['vestibular', 'Estudos e idiomas'], ['concurso', 'Estudos e idiomas'],
      ['science', 'Ciências'], ['ciencia', 'Ciências'], ['mathematics', 'Ciências'], ['matematica', 'Ciências'], ['nature', 'Ciências'], ['astronomia', 'Ciências'],
      ['romance', 'Romance'], ['love', 'Romance'], ['amor', 'Romance'],
      ['classic', 'Clássicos'], ['classico', 'Clássicos'],
      ['fiction', 'Literatura e ficção'], ['ficcao', 'Literatura e ficção'], ['literatura', 'Literatura e ficção'], ['literary', 'Literatura e ficção'], ['contos', 'Literatura e ficção'], ['short stories', 'Literatura e ficção'],
      ['nonfiction', 'Não-ficção'], ['nao-ficcao', 'Não-ficção'], ['psychology', 'Não-ficção'], ['psicologia', 'Não-ficção']
    ];
    for (var i = 0; i < regras.length; i++) {
      // procura a palavra no começo de uma palavra (evita "art" casar com "heart" ou "party")
      var termo = semAcento(regras[i][0]).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp('(^|[^a-z0-9])' + termo).test(t)) return regras[i][1];
    }
    return '';
  }

  function fetchJsonSeguro(url, timeoutMs) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, timeoutMs || 8000) : null;
    return fetch(url, ctrl ? { signal: ctrl.signal } : {})
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (d) { if (timer) clearTimeout(timer); return d; });
  }

  function buscarBrasilApi(isbn) {
    return fetchJsonSeguro('https://brasilapi.com.br/api/isbn/v1/' + encodeURIComponent(isbn), 9000)
      .then(function (d) {
        if (!d || !d.title) return null;
        var preco = '';
        if (d.retail_price && typeof d.retail_price === 'object' && Number(d.retail_price.amount) > 0) {
          preco = String(Number(d.retail_price.amount).toFixed(2)).replace('.', ',');
        } else if (typeof d.retail_price === 'number' && d.retail_price > 0) {
          preco = String(d.retail_price.toFixed(2)).replace('.', ',');
        }
        var titulo = String(d.title).trim() + (d.subtitle ? ': ' + String(d.subtitle).trim() : '');
        var cats = Array.isArray(d.subjects) ? d.subjects : [];
        var autorBA = Array.isArray(d.authors) ? d.authors.filter(Boolean).join(', ') : '';
        var editoraBA = d.publisher ? String(d.publisher).trim() : '';
        return {
          titulo: titulo,
          autor: autorBA,
          editora: editoraBA,
          capaUrl: d.cover_url ? String(d.cover_url).replace(/^http:/, 'https:') : '',
          genero: mapearGenero(cats, titulo, autorBA, editoraBA),
          precoCapa: preco,
          fonte: 'BrasilAPI'
        };
      });
  }

  function buscarOpenLibrary(isbn) {
    var url = 'https://openlibrary.org/api/books?bibkeys=ISBN:' + encodeURIComponent(isbn) + '&format=json&jscmd=data';
    return fetchJsonSeguro(url, 8000).then(function (d) {
      var b = d && d['ISBN:' + isbn];
      if (!b || !b.title) return null;
      var titulo = String(b.title).trim() + (b.subtitle ? ': ' + String(b.subtitle).trim() : '');
      var autores = (b.authors || []).map(function (a) { return a && a.name; }).filter(Boolean);
      var editoras = (b.publishers || []).map(function (p) { return p && p.name; }).filter(Boolean);
      var cats = (b.subjects || []).map(function (s) { return typeof s === 'string' ? s : (s && s.name); }).filter(Boolean);
      var capa = b.cover && (b.cover.medium || b.cover.large || b.cover.small) || '';
      return {
        titulo: titulo,
        autor: autores.join(', '),
        editora: editoras[0] || '',
        capaUrl: capa ? String(capa).replace(/^http:/, 'https:') : '',
        genero: mapearGenero(cats, titulo, autores.join(', '), editoras[0] || ''),
        precoCapa: '',
        fonte: 'Open Library'
      };
    });
  }

  /* chave gratuita do Google Books (sem ela a cota pública está zerada). Fica só no navegador do painel. */
  var chaveGoogle = '';
  function setChaveGoogle(k) { chaveGoogle = String(k || '').trim(); }
  function comChave(url) { return chaveGoogle ? url + '&key=' + encodeURIComponent(chaveGoogle) : url; }

  function buscarGoogleBooks(isbn) {
    return fetchJsonSeguro(comChave('https://www.googleapis.com/books/v1/volumes?q=isbn:' + encodeURIComponent(isbn)), 8000)
      .then(function (d) {
        if (!d || !d.items || !d.items.length) return null;
        var v = d.items[0].volumeInfo || {};
        if (!v.title) return null;
        var titulo = String(v.title).trim() + (v.subtitle ? ': ' + String(v.subtitle).trim() : '');
        var img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
        return {
          titulo: titulo,
          autor: (v.authors || []).join(', '),
          editora: v.publisher || '',
          capaUrl: img ? img.replace(/^http:/, 'https:').replace('&edge=curl', '') : '',
          genero: mapearGenero(v.categories, titulo, (v.authors || []).join(', '), v.publisher || ''),
          precoCapa: '',
          fonte: 'Google Books'
        };
      });
  }

  function mesclarLivro(base, extra) {
    if (!base) return extra;
    if (!extra) return base;
    return {
      titulo: base.titulo || extra.titulo,
      autor: base.autor || extra.autor,
      editora: base.editora || extra.editora,
      capaUrl: base.capaUrl || extra.capaUrl,
      genero: base.genero || extra.genero,
      precoCapa: base.precoCapa || extra.precoCapa,
      fonte: base.fonte
    };
  }

  /* ---------- capa alternativa (quando as bases do ISBN não trazem capa) ---------- */
  function isbn10Para13(isbn) {
    var l = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (l.length === 13) return l;
    if (l.length !== 10) return '';
    var base = '978' + l.slice(0, 9), soma = 0;
    for (var i = 0; i < 12; i++) soma += parseInt(base.charAt(i), 10) * (i % 2 ? 3 : 1);
    return base + String((10 - (soma % 10)) % 10);
  }

  /* capas da Open Library pelo ISBN (default=false: responde erro em vez de imagem vazia) */
  function urlCapaOpenLibrary(isbn) {
    var l = isbn10Para13(isbn);
    return l ? 'https://covers.openlibrary.org/b/isbn/' + l + '-L.jpg?default=false' : '';
  }

  /* capa abaixo disso fica borrada no site: é recusada (o site usa a capa gerada no lugar) */
  var LARGURA_MIN_CAPA = 250;

  /* testa a versão grande da capa; se ela não existir, testa a original. Devolve a URL aprovada ou ''. */
  function provarCapa(url) {
    if (!url) return Promise.resolve('');
    var g = capaGrande(url);
    return testarImagem(g).then(function (ok) {
      if (ok) return g;
      if (g === url) return '';
      return testarImagem(url).then(function (ok2) { return ok2 ? url : ''; });
    });
  }

  /* carrega a imagem e devolve { carregou, largura } (carregou=false em erro de rede ou tempo esgotado) */
  function medirImagem(url, ms) {
    return new Promise(function (ok) {
      if (!url) { ok({ carregou: false, largura: 0 }); return; }
      var img = new Image();
      var t = setTimeout(function () { img.onload = img.onerror = null; ok({ carregou: false, largura: 0 }); }, ms || 10000);
      img.onload = function () { clearTimeout(t); ok({ carregou: true, largura: img.naturalWidth }); };
      img.onerror = function () { clearTimeout(t); ok({ carregou: false, largura: 0 }); };
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    });
  }

  function testarImagem(url, ms) {
    return new Promise(function (ok) {
      if (!url) { ok(false); return; }
      var img = new Image();
      var t = setTimeout(function () { img.onload = img.onerror = null; ok(false); }, ms || 8000);
      img.onload = function () { clearTimeout(t); ok(img.naturalWidth >= LARGURA_MIN_CAPA && img.naturalHeight > 20); };
      img.onerror = function () { clearTimeout(t); ok(false); };
      img.referrerPolicy = 'no-referrer';
      img.src = url;
    });
  }

  /* Google Books pelo título + autor: pode trazer a capa de OUTRA edição do mesmo livro */
  /* Google Books pelo ISBN: acha a edição exata (mais preciso que o título) */
  function capaGoogleIsbn(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length < 10) return Promise.resolve('');
    var url = 'https://www.googleapis.com/books/v1/volumes?maxResults=5&q=isbn:' + encodeURIComponent(limpo);
    return fetchJsonSeguro(comChave(url), 8000).then(function (d) {
      var itens = (d && d.items) || [];
      for (var i = 0; i < itens.length; i++) {
        var v = itens[i].volumeInfo || {};
        var img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
        if (img) return img.replace(/^http:/, 'https:').replace('&edge=curl', '');
      }
      return '';
    }).catch(function () { return ''; });
  }

  function capaGoogleTitulo(titulo, autor) {
    var lt = limparTitulo(titulo);
    var base = lt.base;
    if (base.length < 3) return Promise.resolve('');
    var sobrenomes = sobrenomesDe(listaAutores(autor, lt.autores));
    var url = 'https://www.googleapis.com/books/v1/volumes?maxResults=20&printType=books&q=' +
      encodeURIComponent('intitle:"' + base + '"');
    return fetchJsonSeguro(comChave(url), 8000).then(function (d) {
      var itens = (d && d.items) || [];
      itens.sort(function (a, b) {   // edições em português primeiro
        return ((b.volumeInfo || {}).language === 'pt') - ((a.volumeInfo || {}).language === 'pt');
      });
      for (var i = 0; i < itens.length; i++) {
        var v = itens[i].volumeInfo || {};
        var img = v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail);
        if (!img) continue;
        var t = semAcento(v.title || '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
        if (t.indexOf(base) !== 0) continue;
        if (!autorConfere(v.authors || [], sobrenomes)) continue;
        return img.replace(/^http:/, 'https:').replace('&edge=curl', '');
      }
      return '';
    });
  }

  /* Procura uma capa: 1) Open Library pelo ISBN (mesma edição); 2) Google Books pelo título (edição aproximada).
     Devolve { url, aproximada } — url vazia se nada for encontrado. */
  /* número da capa na Open Library (endereço por número não tem limite de acessos, ao contrário do por ISBN) */
  function capaOpenLibraryPorId(isbn) {
    var l = isbn10Para13(isbn);
    if (!l) return Promise.resolve('');
    return fetchJsonSeguro('https://openlibrary.org/isbn/' + l + '.json', 8000).then(function (d) {
      var ids = (d && d.covers) || [];
      for (var i = 0; i < ids.length; i++) {
        if (ids[i] > 0) return 'https://covers.openlibrary.org/b/id/' + ids[i] + '-L.jpg';
      }
      return '';
    });
  }

  function normalizar(t) {
    return semAcento(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  var PALAVRAS_EDICAO = /\b(edicao|edição|serie|série|luxo|especial|capa dura|box|volume|vol|livro|colecao|coleção|ouro|classicos|clássicos|pocket|bolso|ilustrad[ao])\b/i;
  var PARECE_EDITORA = /\b(editora|edicoes|edições|editorial|publica|press|livros|grupo)\b/i;

  /* Títulos da Amazon vêm com sobras: "A Arte da Guerra - Sun Tzu - Edição Luxo". Separa o título e os possíveis autores. */
  function limparTitulo(titulo) {
    var partes = String(titulo || '').split(/\s[-–—|]\s|[(\[]/);
    var principal = partes[0].split(':')[0];
    var autoresNoTitulo = partes.slice(1).map(function (x) { return x.replace(/[)\]]/g, '').trim(); })
      .filter(function (x) { return x && !PALAVRAS_EDICAO.test(semAcento(x)) && x.split(/\s+/).length <= 4; });
    return { base: normalizar(principal), autores: autoresNoTitulo };
  }

  function listaAutores(autor, extras) {
    return String(autor || '').split(/,|;| e | & /).concat(extras || []).map(function (x) { return x.trim(); })
      .filter(function (x) { return x && !PARECE_EDITORA.test(semAcento(x)); });
  }

  function sobrenomesDe(autores) {
    return autores.map(function (n) {
      var p = normalizar(n).split(' ');
      return p[p.length - 1] || '';
    }).filter(function (x) { return x.length > 2; });
  }

  /* compara sobrenomes tolerando grafias diferentes (Tolstói/Tolstoy, Dostoiévski/Dostoevsky) */
  function autorConfere(nomesDoc, sobrenomes) {
    if (!sobrenomes.length) return true;
    var nomes = normalizar(nomesDoc.join(' '));
    if (!/[a-z]/.test(nomes)) return true;   // nome só em outro alfabeto (cirílico, chinês): não dá para comparar
    return sobrenomes.some(function (s) { return nomes.indexOf(s.slice(0, Math.min(5, s.length))) !== -1; });
  }

  /* Open Library pelo título e autor (não precisa de chave). Tenta primeiro o título em português,
     depois uma busca geral, que pode trazer a capa de uma edição estrangeira da mesma obra. */
  function capaOpenLibraryBusca(titulo, autor) {
    var t = limparTitulo(titulo);
    var base = t.base;
    if (base.length < 3) return Promise.resolve('');
    var autores = listaAutores(autor, t.autores).slice(0, 4);
    var sobrenomes = sobrenomesDe(autores);
    var campos = '&fields=title,cover_i,author_name&limit=10';
    function primeiraCapa(docs, exigirTitulo) {
      for (var i = 0; i < docs.length; i++) {
        var d = docs[i];
        if (!(d.cover_i > 0)) continue;
        var td = normalizar(d.title);
        if (exigirTitulo && td.indexOf(base) !== 0) continue;
        if (!autorConfere(d.author_name || [], sobrenomes)) continue;
        if (!sobrenomes.length && td !== base) continue;   // sem autor para conferir: só aceita título idêntico
        return 'https://covers.openlibrary.org/b/id/' + d.cover_i + '-L.jpg';
      }
      return '';
    }
    var tentativas = autores.length ? autores : [''];
    var seq = Promise.resolve('');
    tentativas.forEach(function (a) {   // o primeiro nome pode ser do tradutor: tenta cada autor
      seq = seq.then(function (achou) {
        if (achou) return achou;
        var url = 'https://openlibrary.org/search.json?title=' + encodeURIComponent(base) +
          (a ? '&author=' + encodeURIComponent(a) : '') + campos;
        return fetchJsonSeguro(url, 9000).then(function (d) { return primeiraCapa((d && d.docs) || [], true); });
      });
    });
    if (autores.length) {   // título em português, conferindo o autor pelo resultado (pega grafias diferentes)
      seq = seq.then(function (achou) {
        if (achou) return achou;
        return fetchJsonSeguro('https://openlibrary.org/search.json?title=' + encodeURIComponent(base) + campos, 9000)
          .then(function (d) { return primeiraCapa((d && d.docs) || [], true); });
      });
    }
    return seq.then(function (achou) {
      if (achou || !autores.length) return achou;
      var url = 'https://openlibrary.org/search.json?q=' + encodeURIComponent(base + ' ' + autores.join(' ')) + campos;
      return fetchJsonSeguro(url, 9000).then(function (d) { return primeiraCapa((d && d.docs) || [], false); });
    });
  }

  function buscarCapa(isbn, titulo, autor) {
    return capaOpenLibraryPorId(isbn).then(function (ol) {
      return provarCapa(ol);
    }).then(function (ol) {
      if (ol) return { url: ol, aproximada: false };
      return capaGoogleIsbn(isbn).then(function (gi) {
        return provarCapa(gi);
      }).then(function (gi) {
        if (gi) return { url: gi, aproximada: false };
        return buscarPorTitulo();
      });
    }).catch(function () { return { url: '', aproximada: false }; });

    function buscarPorTitulo() {
      return capaOpenLibraryBusca(titulo, autor).then(function (u) {
        return provarCapa(u);
      }).then(function (u) {
        if (u) return u;
        return capaGoogleTitulo(titulo, autor);   // Google Books: só funciona quando a cota sem chave estiver liberada
      }).then(function (g) {
        if (g && g.indexOf('covers.openlibrary.org') !== -1) return { url: g, aproximada: true };
        if (!g) return { url: '', aproximada: false };
        return provarCapa(g).then(function (u2) { return { url: u2, aproximada: !!u2 }; });
      });
    }
  }

  /* gênero sugerido pelas bases de livros a partir do ISBN (Google Books primeiro, depois BrasilAPI) */
  function generoPorIsbn(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length < 10) return Promise.resolve('');
    return buscarGoogleBooks(limpo).then(function (g) {
      if (g && g.genero) return g.genero;
      return buscarBrasilApi(limpo).then(function (b) { return (b && b.genero) || ''; });
    }).catch(function () { return ''; });
  }

  function consultarIsbn(isbn) {
    var limpo = String(isbn || '').replace(/[^0-9Xx]/g, '');
    if (limpo.length < 10) return Promise.resolve(null);
    return buscarBrasilApi(limpo).then(function (res) {
      if (res && res.capaUrl && res.autor) return res;
      return buscarOpenLibrary(limpo).then(function (ol) {
        var comb = mesclarLivro(res, ol);
        if (comb && comb.capaUrl && comb.autor) return comb;
        return buscarGoogleBooks(limpo).then(function (gb) {
          return mesclarLivro(comb, gb);
        });
      });
    }).then(function (d) {
      if (!d || !d.capaUrl) return d;
      return provarCapa(d.capaUrl).then(function (u) { d.capaUrl = u; return d; });   // recusa capa pequena
    }).then(function (d) {
      if (!d || d.capaUrl) return d;
      return buscarCapa(limpo, d.titulo, d.autor).then(function (c) {
        if (c.url) { d.capaUrl = c.url; d.capaAproximada = c.aproximada; }
        return d;
      });
    });
  }

  /* ---------- "ao vivo": ofertas no ar (sempre) + pessoas navegando agora (só a partir de 3) ----------
     As pessoas são contadas pelo Worker do Cloudflare em /api/ao-vivo, com um código aleatório por aba. */
  var AO_VIVO_PESSOAS = false;       // contador de pessoas online: desligado por enquanto (mude para true para religar)
  var AO_VIVO_MIN = 3;               // abaixo disso a parte "online" fica escondida
  var AO_VIVO_INTERVALO = 60000;     // cada aba avisa que está aberta a cada 60 s (só enquanto visível)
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
  function iniciarCliques() {
    if (IS_LOCAL || /admin\.html$/.test(location.pathname)) return;
    var porLink = null;
    function idDoLink(href) {
      if (!porLink) {
        porLink = {};
        getOfertasPublicas().forEach(function (o) { porLink[linkFinal(o)] = o.id; });
      }
      return porLink[href];
    }
    function registrar(e) {
      if (e.type === 'auxclick' && e.button !== 1) return;
      var a = e.target && e.target.closest ? e.target.closest('a[rel~="sponsored"]') : null;
      if (!a) return;
      var id = idDoLink(a.getAttribute('href'));
      if (!id) return;
      var corpo = JSON.stringify({ id: id });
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
    brl: brl,
    pct: pct,
    slugLoja: slugLoja,
    quando: quando,
    dataBR: dataBR,
    isbn13Para10: isbn13Para10,
    extrairAsin: extrairAsin,
    mapearGenero: mapearGenero,
    generoForte: generoForte,
    consultarIsbn: consultarIsbn,
    generoPorIsbn: generoPorIsbn,
    amostras: amostras,
    configPadrao: configPadrao,
    ready: ready,
    getOrigem: getOrigem,
    getOfertas: getOfertas,
    getOfertasPublicas: getOfertasPublicas,
    saveOfertas: saveOfertas,
    resetOfertas: resetOfertas,
    getConfig: getConfig,
    saveConfig: saveConfig,
    linkFinal: linkFinal,
    textoDivulgacao: textoDivulgacao,
    capaHTML: capaHTML,
    capaGrande: capaGrande,
    capaFalhou: capaFalhou,
    capaCarregou: capaCarregou,
    buscarCapa: buscarCapa,
    setChaveGoogle: setChaveGoogle,
    VERSAO_BUSCA_CAPA: 5,
    provarCapa: provarCapa,
    capaGrande: capaGrande,
    medirImagem: medirImagem,
    LARGURA_MIN_CAPA: LARGURA_MIN_CAPA,
    renderHeader: renderHeader,
    renderPrateleira: renderPrateleira,
    renderFooter: renderFooter,
    aplicarConfigNoDOM: aplicarConfigNoDOM,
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
