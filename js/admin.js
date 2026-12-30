/* Painel de ofertas: rascunho local + publicação no GitHub */
(function () {
  'use strict';
  var C = window.CDH;
  var esc = C.esc;

  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));

  var $ = function (id) { return document.getElementById(id); };
  var KEY_TOKEN = 'cdh_gh_token_v1';
  var KEY_AUTOPUB = 'cdh_autopub_v1';
  var KEY_PENDENTE = 'cdh_pendente_v1';
  var ESPERA_AUTO_MS = 2 * 60 * 1000;      // espera 2 min sem mexer antes de publicar (junta várias edições num envio só)
  var VERIFICA_AUTO_MS = 10 * 60 * 1000;   // e confere a cada 10 min se ficou algo para publicar
  var timerAuto = null;
  var KEY_GOOGLE = 'cdh_google_books_key_v1';
  C.setChaveGoogle(localStorage.getItem(KEY_GOOGLE) || '');
  var HORAS_VELHA = 24;   // a partir daqui, reconferir: com 48 h (C.HORAS_VALIDADE) o preço some do site
  var DIAS_NOVA_BUSCA = 7;   // livros sem capa: o painel procura de novo depois desse prazo
  var ofertas = [];
  var lote = [];

  /* ---------- utilidades ---------- */
  function mostrar(el, texto, tipo) {
    el.textContent = texto;
    el.className = 'msg' + (tipo === 'erro' ? ' erro' : '');
    el.hidden = false;
    clearTimeout(el._t);
    if (tipo !== 'fixo') el._t = setTimeout(function () { el.hidden = true; }, tipo === 'erro' ? 12000 : 6000);
  }

  function horasDesde(iso) {
    var t = new Date(iso).getTime();
    return isNaN(t) ? 9999 : (Date.now() - t) / 3600000;
  }

  function salvarSemMarcar() {
    C.saveOfertas(ofertas);
    renderLista();
    renderStatus();
  }

  function persistir() {
    marcarPendente(true);
    C.saveOfertas(ofertas);
    renderLista();
    renderStatus();
  }

  /* aceita "R$ 45,90", "45,90", "45.90", "R$1.234,56", "1,234.56" */
  function numero(v) {
    var t = String(v == null ? '' : v).replace(/r\$|\s|\u00a0/gi, '').replace(/[^0-9.,-]/g, '');
    var iv = t.lastIndexOf(','), ip = t.lastIndexOf('.');
    if (iv > -1 && ip > -1) t = iv > ip ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');   // separador decimal é o último
    else if (iv > -1) t = t.replace(/\./g, '').replace(',', '.');
    else if (ip > -1 && /^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');                       // 1.234 = mil duzentos...
    var n = parseFloat(t);
    return isNaN(n) ? 0 : Math.round(n * 100) / 100;
  }
  function precoCampo(n) { return n ? String(n).replace('.', ',') : ''; }

  function novoId() { return 'o-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  function mapearGenero(categorias, titulo) { return C.mapearGenero(categorias, titulo); }

  /* ---------- status ---------- */
  function renderStatus() {
    var origem = C.getOrigem();
    var tops = idsPrincipais();
    var velhas = ofertas.filter(function (o) { return !o.monitorar && !o.expirado && (!tops || tops[o.id]) && horasDesde(o.atualizadoEm) > HORAS_VELHA; }).length;
    var auto = ofertas.filter(function (o) { return o.monitorar; }).length;
    var partes = [];
    partes.push(origem === 'local'
      ? '<span class="badge alerta">Rascunho local (ainda não publicado)</span>'
      : origem === 'json' ? '<span class="badge ok">Mostrando os dados publicados</span>'
        : '<span class="badge">Nenhum dado cadastrado ainda</span>');
    partes.push('<span><strong>' + ofertas.length + '</strong> ofertas</span>');
    if (auto) partes.push('<span><strong>' + auto + '</strong> na automação</span>');
    var vencidas = ofertas.filter(function (o) { return !o.expirado && (!tops || tops[o.id]) && C.precoVencido(o) && !C.ofertaParada(o); }).length;
    if (velhas) partes.push('<span class="badge alerta" title="Preço conferido há mais de ' + HORAS_VELHA + ' h. Com 48 h, o site esconde o preço até você conferir de novo. Use a ⚡ Conferência rápida.">' + velhas + (tops ? ' dos ' + PRINCIPAIS + ' mais clicados' : '') + ' para conferir' + (vencidas ? ' (' + vencidas + ' já sem preço no site)' : '') + '</span>');
    if (!C.IS_LOCAL) partes.push('<span class="badge erro">Você está no site público: prefira usar o painel no seu computador</span>');
    $('status-barra').innerHTML = partes.join('');
  }

  /* ---------- lista ---------- */
  /* estatísticas do site publicado (cliques e histórico de preços), mostradas como etiquetas na lista */
  var estatisticas = null;
  function carregarEstatisticas() {
    var dom = (C.getConfig().dominio || '').replace(/\/+$/, '');
    if (!dom) return;
    fetch(dom + '/api/estatisticas', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { if (d) { estatisticas = d; renderStatus(); renderLista(); renderTrafego(); } }).catch(function () {});
  }
  setTimeout(carregarEstatisticas, 1500);

  /* ---------- 📈 Tráfego: de onde vêm as visitas e os cliques, e quais robôs (Google, Bing, IAs) leram o site ---------- */
  var NOMES_ORIGEM = { google: 'Google', bing: 'Bing', duckduckgo: 'DuckDuckGo', yahoo: 'Yahoo', ecosia: 'Ecosia', chatgpt: 'ChatGPT', perplexity: 'Perplexity',
    gemini: 'Gemini', copilot: 'Copilot', claude: 'Claude', instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', telegram: 'Telegram',
    twitter: 'X (Twitter)', youtube: 'YouTube', pinterest: 'Pinterest', tiktok: 'TikTok', 'outro-site': 'Outros sites', direto: 'Direto (link salvo, app ou digitado)' };
  var BUSCA = { google: 1, bing: 1, duckduckgo: 1, yahoo: 1, ecosia: 1 }, IAS = { chatgpt: 1, perplexity: 1, gemini: 1, copilot: 1, claude: 1 };
  function renderTrafego() {
    var box = $('trafego'); if (!box || !estatisticas) return;
    var e7 = estatisticas.entradas7 || {}, e30 = estatisticas.entradas30 || {}, c7 = estatisticas.cliquesOrigem7 || {}, c30 = estatisticas.cliquesOrigem30 || {}, r7 = estatisticas.robos7 || {};
    var soma = function (o, f) { return Object.keys(o).filter(f || function () { return true; }).reduce(function (a, k) { return a + o[k]; }, 0); };
    var chaves = Object.keys(Object.assign({}, e30, c30)).sort(function (a, b) { return (e30[b] || 0) - (e30[a] || 0); });
    var resumo = '<div class="traf-resumo">' +
      '<div><strong>' + soma(e7) + '</strong><span>visitas em 7 dias</span></div>' +
      '<div><strong>' + soma(e7, function (k) { return BUSCA[k]; }) + '</strong><span>vindas de buscadores</span></div>' +
      '<div><strong>' + soma(e7, function (k) { return IAS[k]; }) + '</strong><span>vindas de IAs</span></div>' +
      '<div><strong>' + soma(c7) + '</strong><span>cliques em "Ver oferta"</span></div>' +
      '<div><strong>' + (function () { var r = estatisticas.retorno7 || {}, t = (r.nova || 0) + (r.retorno || 0); return t ? Math.round(100 * (r.retorno || 0) / t) + '%' : '—'; })() + '</strong><span>das visitas são de quem já veio antes</span></div>' +
      '<div><strong>' + ((estatisticas.avisos || {}).ativos || 0) + '</strong><span>avisos de preço ativos (' + ((estatisticas.avisos || {}).pessoas || 0) + ' pessoas; ' + ((estatisticas.avisos || {}).enviados7 || 0) + ' enviados em 7 dias)</span></div></div>';
    var tab = chaves.length ? '<table class="tabela-admin"><thead><tr><th>Origem</th><th>Visitas 7 dias</th><th>Visitas 30 dias</th><th>Cliques 7 dias</th><th>Cliques 30 dias</th></tr></thead><tbody>' +
      chaves.map(function (k) { return '<tr><td>' + esc(NOMES_ORIGEM[k] || k) + '</td><td>' + (e7[k] || 0) + '</td><td>' + (e30[k] || 0) + '</td><td>' + (c7[k] || 0) + '</td><td>' + (c30[k] || 0) + '</td></tr>'; }).join('') +
      '</tbody></table>' : '<p class="dica">Ainda sem visitas registradas com a origem (a contagem começou agora; volte amanhã).</p>';
    var robos = Object.keys(r7).sort(function (a, b) { return soma(r7[b]) - soma(r7[a]); });
    var tabR = robos.length ? '<table class="tabela-admin"><thead><tr><th>Robô</th><th>Páginas de livro</th><th>Hubs</th><th>Início</th><th>Sitemap / robots</th><th>Total</th></tr></thead><tbody>' +
      robos.map(function (k) { var x = r7[k]; return '<tr><td>' + esc(k) + '</td><td>' + (x.livro || 0) + '</td><td>' + (x.hub || 0) + '</td><td>' + (x.inicio || 0) + '</td><td>' + ((x.sitemap || 0) + (x.robots || 0)) + '</td><td><strong>' + soma(x) + '</strong></td></tr>'; }).join('') +
      '</tbody></table>' : '<p class="dica">Nenhum robô registrado ainda nos últimos 7 dias.</p>';
    var ev = estatisticas.eventos7 || {};
    var NOMES_LUGAR = { grade: 'Grade de ofertas (início)', 'spot-oferta': 'Oferta do dia', 'carrossel-recentes': 'Acabaram de chegar', 'grade-destaques': 'Destaques', livro: 'Página do livro (botão principal)', barra: 'Página do livro (barra fixa no celular)', 'outras-edicoes': 'Outras edições', 'voce-tambem': 'Você também pode gostar', 'faixa-ofertas': 'Faixa de descontos', 'lista-lancamentos': 'Pré-vendas', conteudo: 'Página do livro', outro: 'Outros' };
    var NOMES_SELO = { nenhum: 'Sem selo', menor30: 'Menor preço em 30 dias', historico: 'Menor preço histórico', 'desconto-real': 'Desconto real', 'menor-desde': 'Menor preço desde...' };
    var linhas = function (o, nomes) { return Object.keys(o || {}).sort(function (a, b) { return o[b] - o[a]; }).map(function (k) { return '<tr><td>' + esc(nomes[k] || k) + '</td><td>' + o[k] + '</td></tr>'; }).join(''); };
    var vl = soma(ev.ver_livro || {}), cl = ((ev.clique_saida || {}).livro || 0) + ((ev.clique_saida || {}).barra || 0);
    var barra = soma(ev.barra_fixa_vista || {}), clB = (ev.clique_saida || {}).barra || 0;
    var cro = '<div class="traf-resumo">' +
      '<div><strong>' + vl + '</strong><span>páginas de livro abertas</span></div>' +
      '<div><strong>' + (vl ? Math.round(100 * cl / vl) + '%' : '—') + '</strong><span>delas terminaram em clique para a loja</span></div>' +
      '<div><strong>' + soma(ev.ver_grade || {}) + '</strong><span>visitas que chegaram à grade de ofertas</span></div>' +
      '<div><strong>' + (barra ? Math.round(100 * clB / barra) + '%' : '—') + '</strong><span>cliques na barra fixa, quando ela aparece (' + barra + ' vezes)</span></div>' +
      '<div><strong>' + soma(ev.clique_detalhe || {}) + '</strong><span>toques na capa ou no título (foram ler antes)</span></div></div>' +
      '<div class="tabela-wrap"><table class="tabela-admin"><thead><tr><th>De onde saiu o clique para a loja (7 dias)</th><th>Cliques</th></tr></thead><tbody>' + (linhas(ev.clique_saida, NOMES_LUGAR) || '<tr><td colspan="2">A contagem por lugar começou agora.</td></tr>') + '</tbody></table></div>' +
      '<div class="tabela-wrap"><table class="tabela-admin"><thead><tr><th>Selo no botão clicado (7 dias)</th><th>Cliques</th></tr></thead><tbody>' + (linhas(ev.clique_selo, NOMES_SELO) || '<tr><td colspan="2">—</td></tr>') + '</tbody></table></div>';
    box.innerHTML = resumo + '<h3 class="posts-sub">Cliques para a loja: onde acontecem</h3><p class="dica">Medição das mudanças de conversão. Compare semanas inteiras antes e depois de cada mudança.</p>' + cro +
      '<h3 class="posts-sub">De onde vêm as visitas</h3><div class="tabela-wrap">' + tab + '</div>' +
      '<h3 class="posts-sub">Robôs que leram o site (7 dias)</h3><p class="dica">Googlebot e Bingbot indexam para a busca; OAI-SearchBot (ChatGPT), Claude-SearchBot e PerplexityBot leem para as respostas de IA.</p><div class="tabela-wrap">' + tabR + '</div>';
  }

  function renderLista() {
    atualizarListaSeries();
    $('total').textContent = '(' + ofertas.length + ')';
    var modo = $('ordem-lista') ? $('ordem-lista').value : 'recentes';
    var t = function (o) { return new Date(o.atualizadoEm || 0).getTime(); };
    var cl = function (o) { return (estatisticas && estatisticas.cliques7 && estatisticas.cliques7[o.id]) || 0; };
    var ORDENS = {
      recentes: function (a, b) { return t(b) - t(a); },
      antigos: function (a, b) { return t(a) - t(b); },
      desconto: function (a, b) { return C.pct(b) - C.pct(a); },
      cliques: function (a, b) { return cl(b) - cl(a) || C.pct(b) - C.pct(a); },
      preco: function (a, b) { return a.precoAtual - b.precoAtual; },
      titulo: function (a, b) { return C.semAcento(a.titulo).localeCompare(C.semAcento(b.titulo)); }
    };
    var ord = ofertas.slice().sort(ORDENS[modo] || ORDENS.recentes);
    // lista de gêneros do filtro (só os que existem nas ofertas)
    var selG = $('genero-lista');
    if (selG) {
      var atualG = selG.value, gens = {};
      ofertas.forEach(function (o) { if (o.genero) gens[o.genero] = (gens[o.genero] || 0) + 1; });
      var htmlG = '<option value="">Todos os gêneros</option>' + Object.keys(gens).sort().map(function (g) { return '<option value="' + esc(g) + '">' + esc(g) + ' (' + gens[g] + ')</option>'; }).join('');
      if (selG.innerHTML !== htmlG) { selG.innerHTML = htmlG; selG.value = atualG; }
      if (selG.value) ord = ord.filter(function (o) { return o.genero === selG.value; });
    }
    var termos = C.semAcento($('busca-lista') ? $('busca-lista').value : '').split(/\s+/).filter(Boolean);
    var soAlerta = $('so-alertas') && $('so-alertas').checked;
    var soCapas = $('so-capas') && $('so-capas').checked;
    var nRev = ofertas.filter(function (o) { return capaParaRevisar(o); }).length;
    if ($('n-capas')) $('n-capas').textContent = nRev ? ' (' + nRev + ')' : '';
    if (termos.length) ord = ord.filter(function (o) {
      var txt = C.semAcento([o.titulo, o.autor, o.editora, o.genero, o.serie, o.loja, o.isbn, o.asin].join(' '));
      return termos.every(function (t) { return txt.indexOf(t) !== -1 || txt.replace(/[^0-9a-z ]/g, '').indexOf(t) !== -1; });
    });
    var filtrando = termos.length || soAlerta || soCapas || ($('genero-lista') && $('genero-lista').value);
    var principais = idsPrincipais();
    $('tbody').innerHTML = ord.length ? ord.map(function (o) {
      var p = C.pct(o);
      var velha = !o.monitorar && horasDesde(o.atualizadoEm) > HORAS_VELHA;
      var badges = [];
      if (o.exemplo) badges.push('<span class="badge erro">exemplo</span>');
      if (o.expirado) badges.push('<span class="badge erro">expirada</span>');
      if (o.monitorar) badges.push('<span class="badge ok">automática</span>');
      if (principais && principais[o.id]) badges.push('<span class="badge ok" title="Está entre os ' + PRINCIPAIS + ' mais clicados do site em 30 dias: mantenha o preço em dia">⭐ entre os ' + PRINCIPAIS + '</span>');
      if (C.ofertaParada(o)) badges.push('<span class="badge erro" title="Sem conferência há mais de ' + C.DIAS_SEM_CONFERIR + ' dias: não aparece no site até você conferir">fora do site</span>');
      else if (velha) badges.push(C.precoVencido(o)
        ? '<span class="badge' + (!principais || principais[o.id] ? ' erro' : '') + '" title="Conferido há mais de 48 h: o site mostra só o botão da loja, sem preço">sem preço no site</span>'
        : '<span class="badge alerta" title="O preço some do site com 48 h sem conferência">conferir hoje (vence em ' + Math.max(1, Math.ceil(C.HORAS_VALIDADE - horasDesde(o.atualizadoEm))) + ' h)</span>');
      if (o.preVenda) badges.push('<span class="badge">pré-venda ' + esc(C.dataBR(o.preVenda)) + '</span>');
      if (o.destaque) badges.push('<span class="badge">destaque</span>');
      if (o.aviso) badges.push('<span class="badge alerta" title="Aviso mostrado no site">⚠ ' + esc(o.aviso) + '</span>');
      if (o.serie) badges.push('<span class="badge" title="Série">' + esc(o.serie) + '</span>');
      var est = estatisticas;
      if (est) {
        var c7 = (est.cliques7 && est.cliques7[o.id]) || 0, c30 = (est.cliques30 && est.cliques30[o.id]) || 0;
        badges.push('<span class="badge" title="Cliques em “Ver oferta” no site: ' + c7 + ' nos últimos 7 dias, ' + c30 + ' nos últimos 30">👆 ' + c7 + ' em 7 dias</span>');
        var hp = est.precos && est.precos[o.id];
        if (hp && hp.dias >= 2) {
          var menor = C.menorEm30(o, estatisticas);
          badges.push('<span class="badge' + (menor ? ' ok' : '') + '" title="Histórico desde ' + esc(C.dataBR(hp.desde)) + ' (' + hp.dias + ' dias com registro)">' +
            (menor ? 'menor preço em 30 dias' : 'mín. ' + (hp.dias >= 14 ? '30 dias' : 'em ' + hp.dias + (hp.dias === 1 ? ' dia' : ' dias')) + ': ' + C.brl(hp.min30)) + '</span>');
        }
      }
      if (!o.capaUrl && o.semCapa) badges.push('<span class="badge" title="Você apagou a capa: o site mostra a capa gerada e nada recoloca outra. Para usar uma imagem, cole a URL em Editar.">capa gerada</span>');
      else if (!o.capaUrl) badges.push(o.capaPequena
        ? '<span class="badge alerta" title="A capa encontrada era pequena demais e ficaria borrada. O site mostra a capa gerada até aparecer uma melhor.">capa recusada (baixa resolução)</span>'
        : '<span class="badge alerta">sem capa</span>');
      else if (o.capaAproximada) badges.push('<span class="badge alerta" title="Capa encontrada pelo título: pode ser de outra edição. Confira e, se precisar, troque a URL da capa.">capa de outra edição?</span>');
      if (o.capaUrl && ofertas.some(function (x) { return x !== o && x.capaUrl === o.capaUrl && x.titulo !== o.titulo; }))
        badges.push('<span class="badge alerta" title="Outro livro usa a mesma imagem de capa. Confira se o link da capa está certo.">capa repetida</span>');
      var rev = capaParaRevisar(o);
      var DICA_REV = { 'faixas brancas': 'A imagem tem faixas brancas dos lados (é uma foto de produto, não a capa recortada). Use ✂️ para cortar ou troque a URL da capa.',
        'imagem da Amazon': 'Imagens copiadas da página da Amazon não podem ser usadas fora das ferramentas da Amazon. Troque por outra capa (✏️ Editar → buscar capa).',
        'não carrega': 'A imagem não abriu agora. Se continuar assim, troque a URL da capa.' };
      if (DICA_REV[rev]) badges.push('<span class="badge alerta" title="' + DICA_REV[rev] + '">capa: ' + rev + '</span>');
      if (soCapas && !rev) return '';
      var sus = C.autorSuspeito(o.autor, o.editora);
      if (sus) badges.push('<span class="badge alerta" title="Confira o autor em Editar: o campo está vazio ou tem nome de editora.">' + sus + '</span>');
      if (soAlerta && !badges.some(function (b) { return /badge (alerta|erro)/.test(b); })) return '';
      if (!badges.length) badges.push('<span class="badge ok">ok</span>');
      var mini = o.capaUrl ? '<img src="' + esc(o.capaUrl) + '" alt="" width="26" height="38" class="mini-capa" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">' : '<span class="mini-capa"></span>';
      return '<tr' + (velha ? ' class="velha"' : '') + '><td><div class="cel-livro">' + mini + '<div class="cel-txt"><strong title="' + esc(o.titulo) + '">' + esc(o.titulo) + '</strong>' +
        '<small title="' + esc(o.autor) + '">' + esc(o.autor) + ' · ' + esc(o.genero) + ' · ' + esc(C.quando(o.atualizadoEm)) + '</small></div></div></td>' +
        '<td>' + esc(o.loja) + '</td>' +
        '<td><strong>' + C.brl(o.precoAtual) + '</strong>' + (p ? ' <small style="color:var(--suave)">-' + p + '%</small>' : '') + '</td>' +
        '<td>' + badges.join(' ') + '</td>' +
        '<td class="acoes-cel"><button class="btn btn-claro btn-peq" data-a="editar" data-id="' + esc(o.id) + '" title="Editar">✏️ Editar</button>' +
        '<button class="btn btn-claro btn-peq btn-ico" data-a="confirmar" data-id="' + esc(o.id) + '" title="Preço confirmado: conferi na loja e o preço continua o mesmo">✓</button>' +
        '<button class="btn btn-claro btn-peq btn-ico btn-wa" data-a="whatsapp" data-id="' + esc(o.id) + '" title="Copiar post para o WhatsApp">📋</button>' +
        '<button class="btn btn-claro btn-peq btn-ico" data-a="capa" data-id="' + esc(o.id) + '" title="Arrumar a capa (endireitar foto 3D, tirar bordas)">✂️</button>' +
        '<button class="btn btn-claro btn-peq btn-ico" data-a="story" data-id="' + esc(o.id) + '" title="Baixar arte para o Story do Instagram">🖼️</button>' +
        '<a class="btn btn-claro btn-peq btn-ico" href="' + esc((C.getConfig().dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '') + '/livro/' + window.CDHNucleo.slugLivro(o)) + '?naocontar=1" target="_blank" rel="noopener" title="Ver a página deste livro no site">🔗</a>' +
        '<button class="btn btn-perigo btn-peq btn-ico" data-a="excluir" data-id="' + esc(o.id) + '" title="Excluir">🗑</button></td></tr>';
    }).join('') : '<tr><td colspan="5" style="text-align:center;color:var(--suave);padding:24px">' + (filtrando ? 'Nenhum livro encontrado nessa busca.' : 'Nenhuma oferta cadastrada. Use o cadastro rápido por ISBN acima.') + '</td></tr>';
    if (filtrando) {
      if (!$('tbody').textContent.trim()) $('tbody').innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--suave);padding:24px">Nenhum livro encontrado nessa busca.</td></tr>';
      $('total').textContent = '(' + $('tbody').querySelectorAll('tr [data-a=editar]').length + ' de ' + ofertas.length + ')';
    }
  }

  $('busca-lista').addEventListener('input', renderLista);
  $('so-alertas').addEventListener('change', renderLista);
  $('so-capas').addEventListener('change', renderLista);
  $('ordem-lista').addEventListener('change', renderLista);
  $('genero-lista').addEventListener('change', renderLista);
  $('tbody').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-a]');
    if (!b) return;
    var id = b.getAttribute('data-id');
    var o = ofertas.filter(function (x) { return x.id === id; })[0];
    if (!o) return;
    var acao = b.getAttribute('data-a');
    if (acao === 'editar') preencher(o);
    else if (acao === 'whatsapp') copiarPostWhatsApp(o, b);
    else if (acao === 'story') gerarStory(o, b);
    else if (acao === 'capa') abrirArrumarCapa(o.capaUrl, o.titulo, function (url) {
      o.capaUrl = url; o.capaAproximada = false; delete o.semCapa; persistir(); renderLista();
      mostrar($('msg-lista'), 'Capa de “' + o.titulo + '” arrumada. Publique para ir ao site.');
    });
    else if (acao === 'confirmar') {
      o.atualizadoEm = new Date().toISOString();
      persistir();
      mostrar($('msg-lista'), 'Preço de "' + o.titulo + '" marcado como conferido agora.');
    } else if (confirm('Excluir "' + o.titulo + '"?')) {
      ofertas = ofertas.filter(function (x) { return x.id !== id; });
      marcarApagados([id]);
      persistir();
      mostrar($('msg-lista'), 'Oferta excluída.');
    }
  });

  /* post pronto para o canal do WhatsApp (formatação do WhatsApp: *negrito*, ~tachado~, _itálico_).
     O link vai para a página do livro no site: a prévia mostra capa e preço, e o clique é contado. */
  function textoWhatsApp(o) {
    var cfg = C.getConfig();
    var dominio = (cfg.dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '');
    var d = C.pct(o);
    var l = [];
    l.push((d >= 40 ? '🔥' : '📚') + ' *' + o.titulo + '*' + (o.autor ? ' — ' + o.autor : ''));
    if (o.edicao) l.push('_' + o.edicao + '_');
    l.push('');
    if (o.precoCapa > o.precoAtual) l.push('De ~' + C.brl(o.precoCapa) + '~ por *' + C.brl(o.precoAtual) + '* (-' + d + '%)');
    else l.push('Por *' + C.brl(o.precoAtual) + '*');
    if (o.aviso) l.push('⚠️ ' + o.aviso);
    l.push('🛒 ' + o.loja);
    l.push('');
    l.push('👉 ' + dominio + '/livro?id=' + encodeURIComponent(o.id));
    l.push('');
    l.push('_Preço sujeito a alteração na loja._');
    return l.join('\n');
  }

  function copiarPostWhatsApp(o, botao) {
    var texto = textoWhatsApp(o);
    var ok = function () {
      var antes = botao.textContent; botao.textContent = '✓ Copiado';
      setTimeout(function () { botao.textContent = antes; }, 1800);
      mostrar($('msg-lista'), 'Post de "' + o.titulo + '" copiado. Cole no canal do WhatsApp (o link gera a prévia com a capa).');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(texto).then(ok, function () { window.prompt('Copie o post:', texto); });
    } else { window.prompt('Copie o post:', texto); }
  }

  /* ---------- conferência rápida: um livro por vez, do preço mais antigo para o mais novo ---------- */
  var conf = { fila: [], i: 0, feitos: 0 };
  function abrirConferencia(resto) {
    var tops = idsPrincipais();
    conf.resto = resto === true;
    conf.fila = ofertas.filter(function (o) { return !o.monitorar && !o.exemplo && !o.expirado && horasDesde(o.atualizadoEm) > HORAS_VELHA; })
      .sort(function (a, b) { return new Date(a.atualizadoEm || 0) - new Date(b.atualizadoEm || 0); })
      .map(function (o) { return o.id; });
    conf.faltam = tops && !conf.resto ? conf.fila.filter(function (id) { return !tops[id]; }).length : 0;
    if (tops && !conf.resto) {
      var cl = estatisticas.cliques30;
      conf.fila = conf.fila.filter(function (id) { return tops[id]; }).sort(function (a, b) { return (cl[b] || 0) - (cl[a] || 0); });
    }
    conf.i = 0; conf.feitos = 0;
    $('conf-rapida').hidden = false;
    mostrarConferencia();
  }
  /* os livros mais clicados no site: são os que valem o trabalho de manter com preço; os outros ficam com "Ver preço atual na loja" */
  var PRINCIPAIS = 40;
  function idsPrincipais() {
    var c = (estatisticas && estatisticas.cliques30) || null, m = {};
    if (!c) return null;   // sem estatísticas (offline): não dá para saber
    ofertas.filter(function (o) { return !o.monitorar && !o.exemplo && !o.expirado; })
      .sort(function (a, b) { return (c[b.id] || 0) - (c[a.id] || 0) || C.pct(b) - C.pct(a); })
      .slice(0, PRINCIPAIS).forEach(function (o) { m[o.id] = true; });
    return m;
  }
  /* endereço da loja SEM a tag de afiliado: conferir preço não pode contar como clique na conta de Associados */
  function linkConferir(o) {
    var m = String(o.link || '').match(/amazon\.com\.br\/(?:.*\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
    if (o.loja === 'Amazon') {
      var asin = m ? m[1] : o.asin;
      return asin ? 'https://www.amazon.com.br/dp/' + encodeURIComponent(asin) : 'https://www.amazon.com.br/s?k=' + encodeURIComponent(o.isbn || o.titulo);
    }
    try {
      var u = new URL(o.link);
      if (u.hostname !== 'meli.la') return u.origin + u.pathname;
    } catch (e) {}
    return o.loja === 'Mercado Livre' ? 'https://lista.mercadolivre.com.br/' + encodeURIComponent(String(o.isbn || o.titulo).replace(/\s+/g, '-'))
      : 'https://shopee.com.br/search?keyword=' + encodeURIComponent(o.isbn || o.titulo);
  }
  function mostrarConferencia() {
    var o = null;
    while (conf.i < conf.fila.length && !(o = ofertas.find(function (x) { return x.id === conf.fila[conf.i]; }))) conf.i++;
    $('conf-resto').hidden = !!o || !conf.faltam;
    $('conf-ajuda').hidden = !o;
    if (!o) {
      $('conf-prog').textContent = (conf.fila.length ? '✓ Pronto! ' + conf.feitos + ' conferido(s). Agora clique em Publicar.' : conf.faltam ? 'Os ' + PRINCIPAIS + ' mais clicados já estão em dia. 🎉' : 'Nenhum livro precisa de conferência agora. 🎉');
      $('conf-resto').textContent = 'Conferir também os outros ' + conf.faltam + ' (opcional)';
      ['conf-capa', 'conf-titulo', 'conf-info', 'conf-abrir', 'conf-preco', 'conf-capa-preco', 'conf-ok', 'conf-esgotou', 'conf-pular'].forEach(function (id) { var e = $(id); if (e.closest('label')) e.closest('label').hidden = true; e.hidden = true; });
      return;
    }
    ['conf-capa', 'conf-titulo', 'conf-info', 'conf-abrir', 'conf-preco', 'conf-capa-preco', 'conf-ok', 'conf-esgotou', 'conf-pular'].forEach(function (id) { var e = $(id); if (e.closest('label')) e.closest('label').hidden = false; e.hidden = false; });
    $('conf-prog').textContent = 'Livro ' + (conf.i + 1) + ' de ' + conf.fila.length + (conf.resto || !idsPrincipais() ? '' : ' · os mais clicados primeiro');
    $('conf-capa').src = o.capaUrl || ''; $('conf-capa').style.visibility = o.capaUrl ? '' : 'hidden';
    $('conf-titulo').textContent = o.titulo;
    var h = horasDesde(o.atualizadoEm);
    $('conf-info').textContent = (o.autor ? o.autor + ' · ' : '') + o.loja + ' · conferido há ' + (h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' dias');
    $('conf-abrir').href = linkConferir(o);
    $('conf-preco').value = String(o.precoAtual || '').replace('.', ',');
    $('conf-capa-preco').value = String(o.precoCapa || '').replace('.', ',');
    $('conf-preco').focus(); $('conf-preco').select();
  }
  function salvarConferencia(esgotou) {
    var o = ofertas.find(function (x) { return x.id === conf.fila[conf.i]; });
    if (o) {
      if (esgotou) { o.expirado = true; }
      else {
        var p = numero($('conf-preco').value), pc = numero($('conf-capa-preco').value);
        if (!(p > 0)) { mostrar($('msg-lista'), 'Digite o preço (ex.: 39,90).', 'erro'); $('conf-preco').focus(); return; }
        o.precoAtual = p; if (pc > 0) o.precoCapa = pc;
        o.menorPreco = o.menorPreco ? Math.min(o.menorPreco, p) : p;
        o.atualizadoEm = new Date().toISOString();
      }
      conf.feitos++;
      persistir();
    }
    proximaConferencia();
  }
  /* passa para o próximo e já abre a página dele na loja (é você quem olha e digita o preço) */
  function proximaConferencia() {
    conf.i++; mostrarConferencia();
    if (conf.i < conf.fila.length && $('conf-auto').checked) window.open($('conf-abrir').href, '_blank', 'noopener,noreferrer');
  }
  $('btn-conf').addEventListener('click', function () { abrirConferencia(false); });
  $('conf-resto').addEventListener('click', function () { abrirConferencia(true); });
  try { $('conf-auto').checked = localStorage.getItem('cdh_conf_auto') !== '0'; } catch (e) {}
  $('conf-auto').addEventListener('change', function () { try { localStorage.setItem('cdh_conf_auto', this.checked ? '1' : '0'); } catch (e) {} });
  $('conf-fechar').addEventListener('click', function () { $('conf-rapida').hidden = true; });
  $('conf-ok').addEventListener('click', function () { salvarConferencia(false); });
  $('conf-esgotou').addEventListener('click', function () { salvarConferencia(true); });
  $('conf-pular').addEventListener('click', proximaConferencia);
  ['conf-preco', 'conf-capa-preco'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); salvarConferencia(false); } });
  });

  /* ---------- arte para Stories (1080x1920) ---------- */
  var COR = { verde: '#1E4D3A', verdeEsc: '#163A2C', creme: '#F7F0E1', vinho: '#7B2438', ouro: '#E6CD96' };
  function carregarImagem(src) {
    return new Promise(function (ok) {
      if (!src) return ok(null);
      var i = new Image(); i.crossOrigin = 'anonymous';
      i.onload = function () { ok(i.naturalWidth > 40 ? i : null); }; i.onerror = function () { ok(null); };
      i.src = src;
    });
  }
  function quebrarLinhas(ctx, texto, largura, max) {
    var palavras = String(texto || '').split(/\s+/), linhas = [], atual = '';
    palavras.forEach(function (p) {
      var t = atual ? atual + ' ' + p : p;
      if (ctx.measureText(t).width > largura && atual) { linhas.push(atual); atual = p; } else atual = t;
    });
    if (atual) linhas.push(atual);
    if (linhas.length > max) { linhas = linhas.slice(0, max); linhas[max - 1] = linhas[max - 1].replace(/\s*\S*$/, '') + '…'; }
    return linhas;
  }
  function retArred(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function desenharLogo(ctx, cx, cy, h) {
    var f = h / 246;
    function P(x, y) { return [cx + (x - 299) * f, cy + (y - 304) * f]; }
    ctx.fillStyle = COR.creme;
    var a = P(176, 181), b = P(266, 427); ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    ctx.beginPath(); [P(299, 181), P(362, 181), P(422, 427), P(360, 427)].forEach(function (q, i) { i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.fill();
    var c = P(430, 181); ctx.fillStyle = COR.vinho; ctx.beginPath(); ctx.arc(c[0], c[1], 43 * f, 0, Math.PI * 2); ctx.fill();
  }
  async function gerarStory(o, botao) {
    var antes = botao.textContent; botao.textContent = 'Gerando…'; botao.disabled = true;
    try {
      var r = await desenharStory(o);
      baixarBlob(r.blob, nomeArte(o));
      try { await navigator.clipboard.writeText(r.link); } catch (e) {}
      mostrar($('msg-lista'), 'Arte de "' + o.titulo + '" baixada' + (r.temFoto ? '' : ' (sem foto da capa: usei a capa desenhada)') + '. O link do livro foi copiado: no Story, use o adesivo "Link" e cole. ' + r.link);
    } catch (e) {
      mostrar($('msg-lista'), 'Não consegui gerar a arte: ' + e.message, 'erro');
    } finally { botao.textContent = antes; botao.disabled = false; }
  }
  function nomeArte(o, n) { return (n ? String(n).padStart(2, '0') + '-' : 'story-') + C.semAcento(o.titulo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) + '.png'; }
  function baixarBlob(blob, nome) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 8000);
  }
  /* desenha a arte do Story (1080x1920) e devolve a imagem + o link da página do livro */
  async function desenharStory(o) {
    {
      try { await Promise.all(['700 64px "Playfair Display"', '900 64px "Playfair Display"', '400 40px Inter', '700 40px Inter'].map(function (f) { return document.fonts.load(f); })); } catch (e) {}
      var cfg = C.getConfig();
      var dominio = (cfg.dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '');
      var W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var ctx = cv.getContext('2d');
      var g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, COR.verde); g.addColorStop(1, COR.verdeEsc);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(247,240,225,.06)'; ctx.lineWidth = 40;
      [[960, 260, 260], [120, 1500, 320]].forEach(function (k) { ctx.beginPath(); ctx.arc(k[0], k[1], k[2], 0, Math.PI * 2); ctx.stroke(); });
      // topo: logo + nome
      desenharLogo(ctx, 200, 170, 90);
      ctx.fillStyle = COR.creme; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      ctx.font = '700 46px "Playfair Display", Georgia, serif'; ctx.fillText('Colecionador de Livros', 280, 152);
      ctx.fillStyle = COR.ouro; ctx.font = 'italic 400 32px "Playfair Display", Georgia, serif';
      ctx.fillText(C.getConfig().slogan || 'Compra, pô! É teu lazer.', 282, 204);
      ctx.fillStyle = COR.creme;
      // capa
      var src = '';
      try { if (o.capaUrl && /^https?:/.test(o.capaUrl)) src = dominio + '/capa?u=' + encodeURIComponent(o.capaUrl); } catch (e) {}
      var img = await carregarImagem(src);
      if (!img && o.isbn) img = await carregarImagem(dominio + '/capa?u=' + encodeURIComponent('https://covers.openlibrary.org/b/isbn/' + o.isbn + '-L.jpg?default=false'));
      var bx = 190, by = 300, bw = 700, bh = 900, cw, ch;
      if (img) { var r = Math.min(bw / img.naturalWidth, bh / img.naturalHeight); cw = img.naturalWidth * r; ch = img.naturalHeight * r; }
      else { cw = 600; ch = 880; }
      var cx = (W - cw) / 2, cy = by + (bh - ch) / 2;
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 20;
      ctx.fillStyle = COR.creme; retArred(ctx, cx, cy, cw, ch, 14); ctx.fill(); ctx.restore();
      ctx.save(); retArred(ctx, cx, cy, cw, ch, 14); ctx.clip();
      if (img) ctx.drawImage(img, cx, cy, cw, ch);
      else {
        ctx.fillStyle = COR.vinho; ctx.fillRect(cx, cy, cw, ch);
        ctx.fillStyle = COR.creme; ctx.textAlign = 'center'; ctx.font = '700 64px "Playfair Display", Georgia, serif';
        quebrarLinhas(ctx, o.titulo, cw - 100, 6).forEach(function (l, i, arr) { ctx.fillText(l, W / 2, cy + ch / 2 - (arr.length - 1) * 40 + i * 80); });
        ctx.font = '400 38px Inter, sans-serif'; ctx.fillStyle = COR.ouro; if (o.autor) ctx.fillText(o.autor, W / 2, cy + ch - 90);
      }
      ctx.restore();
      // selo de desconto
      var d = C.pct(o);
      if (d > 0) {
        ctx.fillStyle = COR.vinho; ctx.beginPath(); ctx.arc(cx + cw - 10, cy + 10, 105, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = COR.creme; ctx.lineWidth = 6; ctx.stroke();
        ctx.fillStyle = COR.creme; ctx.textAlign = 'center'; ctx.font = '900 70px "Playfair Display", Georgia, serif'; ctx.fillText('-' + d + '%', cx + cw - 10, cy + 14);
      }
      // título e autor
      ctx.textAlign = 'center'; ctx.fillStyle = COR.creme;
      ctx.font = '700 60px "Playfair Display", Georgia, serif';
      var y = 1290, lt = quebrarLinhas(ctx, o.titulo, 940, 2);
      lt.forEach(function (l) { ctx.fillText(l, W / 2, y); y += 72; });
      if (o.autor) { ctx.font = '400 38px Inter, sans-serif'; ctx.fillStyle = 'rgba(247,240,225,.8)'; ctx.fillText(quebrarLinhas(ctx, o.autor, 940, 1)[0], W / 2, y + 4); y += 60; }
      // preço
      y += 40;
      if (o.precoCapa > o.precoAtual) {
        ctx.font = '400 44px Inter, sans-serif'; ctx.fillStyle = 'rgba(247,240,225,.7)';
        var de = 'de ' + C.brl(o.precoCapa), wde = ctx.measureText(de).width; ctx.fillText(de, W / 2, y);
        ctx.strokeStyle = 'rgba(247,240,225,.7)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(W / 2 - wde / 2 + 50, y + 2); ctx.lineTo(W / 2 + wde / 2, y + 2); ctx.stroke();
        y += 95;
      }
      ctx.font = '900 120px "Playfair Display", Georgia, serif'; ctx.fillStyle = COR.ouro; ctx.fillText(C.brl(o.precoAtual), W / 2, y);
      // espaço do adesivo de link
      var ly = 1700;
      ctx.setLineDash([16, 12]); ctx.strokeStyle = 'rgba(247,240,225,.55)'; ctx.lineWidth = 4;
      retArred(ctx, 240, ly - 60, 600, 120, 60); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = COR.creme; ctx.font = '700 40px Inter, sans-serif'; ctx.fillText('👆 Toque no link', W / 2, ly);
      ctx.font = '400 28px Inter, sans-serif'; ctx.fillStyle = 'rgba(247,240,225,.65)';
      ctx.fillText(o.loja + ' · preço sujeito a alteração' + (o.loja === 'Amazon' ? ' · link de afiliado' : ''), W / 2, 1830);
      var blob = await new Promise(function (ok) { cv.toBlob(ok, 'image/png'); });
      return { blob: blob, temFoto: !!img, link: dominio + '/livro?id=' + encodeURIComponent(o.id) };
    }
  }

  /* ---------- procurar capas que faltam ---------- */
  var buscandoCapas = false;

  /* capas já salvas que são pequenas demais (ficam borradas) são removidas e entram na busca de novo */
  function verificarCapasPequenas(versao) {
    var alvo = ofertas.filter(function (o) { return o.capaUrl && o.capaVerificada !== versao; });
    if (!alvo.length) return Promise.resolve(0);
    var removidas = 0;
    var seq = Promise.resolve();
    alvo.forEach(function (o) {
      seq = seq.then(function () {
        var original = o.capaUrl;
        var grande = C.capaGrande(original);
        var min = C.LARGURA_MIN_CAPA;
        return C.medirImagem(grande).then(function (mg) {
          // Mercado Livre: guarda sempre a foto grande (a versão leve das listas é escolhida na hora de mostrar)
          if (mg.carregou && mg.largura >= min) return { url: /mlstatic\.com/.test(original) ? original : grande };
          return C.medirImagem(original).then(function (mo) {
            if (mo.carregou && mo.largura >= min) return { url: original };
            if (mo.carregou || mg.carregou) return { pequena: true };   // abriu, mas é pequena
            return {};                                                 // não abriu (rede): tenta outro dia
          });
        }).then(function (r) {
          if (o.capaUrl !== original) return;            // editada enquanto testava
          if (r.url) { o.capaUrl = r.url; o.capaVerificada = versao; }
          else if (r.pequena) { o.capaUrl = ''; o.capaAproximada = false; o.capaPequena = true; delete o.capaVerificada; delete o.capaNaoEncontrada; removidas++; }
        });
      });
    });
    return seq.then(function () { persistir(); return removidas; });
  }

  function procurarCapas(automatico) {
    if (buscandoCapas) return;
    var versaoV = C.VERSAO_BUSCA_CAPA;
    buscandoCapas = true;
    verificarCapasPequenas(versaoV).then(function (n) {
      buscandoCapas = false;
      if (n) mostrar($('msg-lista'), n + ' capa(s) em baixa resolução removida(s). Procurando versões melhores...', 'fixo');
      buscarCapasQueFaltam(automatico);
    });
  }

  function buscarCapasQueFaltam(automatico) {
    var versao = C.VERSAO_BUSCA_CAPA + (localStorage.getItem(KEY_GOOGLE) ? 100 : 0);
    var semCapa = ofertas.filter(function (o) {
      if (o.capaUrl || o.semCapa || !(o.isbn || o.titulo)) return false;
      if (o.capaNaoEncontrada !== versao) return true;
      return horasDesde(o.capaTentativaEm) > 24 * DIAS_NOVA_BUSCA;   // tenta de novo de tempos em tempos
    });
    if (!automatico) semCapa = ofertas.filter(function (o) { return !o.capaUrl && !o.semCapa && (o.isbn || o.titulo); });
    var msg = $('msg-lista');
    if (buscandoCapas) return;
    if (!semCapa.length) { if (!automatico) mostrar(msg, 'Todas as ofertas já têm capa.'); return; }
    buscandoCapas = true;
    var btn = $('btn-capas');
    btn.disabled = true;
    var achou = 0, aprox = 0, feitos = 0;
    var seq = Promise.resolve();
    semCapa.forEach(function (o) {
      seq = seq.then(function () {
        mostrar(msg, 'Procurando capa ' + (feitos + 1) + ' de ' + semCapa.length + ': ' + o.titulo + '...', 'fixo');
        return C.buscarCapa(o.isbn, o.titulo, o.autor).then(function (c) {
          feitos++;
          if (c.url) { o.capaUrl = c.url; o.capaAproximada = c.aproximada; o.capaVerificada = C.VERSAO_BUSCA_CAPA; delete o.capaPequena; delete o.capaNaoEncontrada; delete o.capaTentativaEm; achou++; if (c.aproximada) aprox++; }
          else { o.capaNaoEncontrada = versao; o.capaTentativaEm = new Date().toISOString(); }   // nova tentativa em 7 dias
        });
      });
    });
    seq.then(function () {
      persistir();
      var falta = semCapa.length - achou;
      mostrar(msg, achou + ' capa(s) encontrada(s)' +
        (aprox ? ', ' + aprox + ' pelo título (podem ser de outra edição: confira as marcadas)' : '') + '.' +
        (falta ? ' ' + falta + ' sem capa nas bases públicas: cole a URL da capa em "Editar", ou o site mostra uma capa gerada.' : ''),
        'fixo');
    }).then(function () { btn.disabled = false; buscandoCapas = false; });
  }
  $('btn-capas').addEventListener('click', function () { procurarCapas(false); });

  /* ---------- revisar categorias (só sugere; você escolhe o que aplicar) ---------- */
  var sugestoes = [];
  /* gêneros amplos: se a base de livros indicar um mais específico, o painel sugere a troca */
  var GENEROS_AMPLOS = ['Não-ficção', 'Literatura e ficção', ''];
  var revisando = false;
  $('btn-revisar').addEventListener('click', function () {
    if (revisando) return;
    sugestoes = [];
    var porIsbn = [];
    ofertas.forEach(function (o) {
      var f = C.generoForte(o.titulo, o.autor, o.editora);
      // "Clássicos" (pela editora ou autor) é um selo genérico: não troca um gênero específico que já esteja certo
      if (f && f.genero === 'Clássicos' && o.genero && GENEROS_AMPLOS.indexOf(o.genero) === -1) f = null;
      if (f) {
        if (f.genero !== o.genero && o.sugestaoRecusada !== f.genero) sugestoes.push({ id: o.id, titulo: o.titulo, atual: o.genero, genero: f.genero, motivo: f.motivo });
        return;
      }
      if (o.isbn && (GENEROS_AMPLOS.indexOf(o.genero || '') !== -1 || o.genero === 'Suspense')) porIsbn.push(o);
    });
    var btn = $('btn-revisar'), msg = $('msg-lista'), feitos = 0;
    revisando = true; btn.disabled = true;
    var seq = Promise.resolve();
    porIsbn.forEach(function (o) {
      seq = seq.then(function () {
        mostrar(msg, 'Consultando a categoria nas bases de livros: ' + (++feitos) + ' de ' + porIsbn.length + '...', 'fixo');
        return C.generoPorIsbn(o.isbn).then(function (g) {
          if (!g || g === o.genero || g === o.sugestaoRecusada) return;
          if (o.genero === 'Suspense' && g !== 'Terror') return;          // de Suspense, só separa o que é terror
          if (GENEROS_AMPLOS.indexOf(g) !== -1 && o.genero) return;      // não troca amplo por amplo
          sugestoes.push({ id: o.id, titulo: o.titulo, atual: o.genero, genero: g, motivo: 'categoria nas bases de livros (pelo ISBN)' });
        });
      });
    });
    seq.then(function () {
      revisando = false; btn.disabled = false;
      if (!sugestoes.length) { $('revisao').hidden = true; mostrar(msg, 'Nenhuma mudança de categoria sugerida.'); return; }
      msg.hidden = true;
      $('revisao-corpo').innerHTML = sugestoes.map(function (s, i) {
        return '<tr><td><input type="checkbox" checked data-sug="' + i + '" aria-label="Aplicar"></td>' +
          '<td>' + esc(s.titulo) + '</td><td>' + esc(s.atual || '—') + '</td><td><strong>' + esc(s.genero) + '</strong></td>' +
          '<td><small>' + esc(s.motivo) + '</small></td></tr>';
      }).join('');
      $('revisao').hidden = false;
      $('revisao').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  $('revisao-aplicar').addEventListener('click', function () {
    var n = 0, recusadas = 0;
    Array.prototype.forEach.call(document.querySelectorAll('#revisao-corpo input[data-sug]'), function (cb) {
      var s = sugestoes[+cb.getAttribute('data-sug')];
      var o = ofertas.filter(function (x) { return x.id === s.id; })[0];
      if (!o) return;
      if (cb.checked) { o.genero = s.genero; delete o.sugestaoRecusada; n++; }
      else { o.sugestaoRecusada = s.genero; recusadas++; }   // não sugere de novo
    });
    $('revisao').hidden = true;
    if (n || recusadas) persistir();
    mostrar($('msg-lista'), n ? n + ' categoria(s) atualizada(s). Clique em “Publicar agora” para levar ao site.' : 'Nada foi alterado.');
  });

  $('revisao-cancelar').addEventListener('click', function () { $('revisao').hidden = true; });

  $('btn-google').addEventListener('click', function () {
    var k = $('c-google').value.trim();
    var msg = $('msg-google');
    if (!k) { localStorage.removeItem(KEY_GOOGLE); C.setChaveGoogle(''); mostrar(msg, 'Chave removida.'); return; }
    mostrar(msg, 'Testando a chave...', 'fixo');
    fetch('https://www.googleapis.com/books/v1/volumes?q=isbn:9788595084742&key=' + encodeURIComponent(k))
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (!res.ok) throw new Error((res.j && res.j.error && res.j.error.message) || 'chave recusada');
        localStorage.setItem(KEY_GOOGLE, k);
        C.setChaveGoogle(k);
        mostrar(msg, 'Chave funcionando. Procurando as capas que faltam...');
        procurarCapas(false);
      })
      .catch(function (e) { mostrar(msg, 'O Google recusou a chave: ' + e.message, 'erro'); });
  });

  /* ---------- formulário individual ---------- */
  $('f-genero').innerHTML = '<option value="">— escolha —</option>' +
    C.GENEROS.map(function (g) { return '<option>' + esc(g) + '</option>'; }).join('');

  function atualizarListaSeries() {
    var nomes = {};
    ofertas.forEach(function (o) { if (o.serie) nomes[o.serie] = 1; });
    $('lista-series').innerHTML = Object.keys(nomes).sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('');
  }
  function limparForm() {
    $('form-oferta').reset();
    $('f-serie').placeholder = 'ex.: Harry Potter';
    setTimeout(marcarChipsEdicao, 0);
    $('f-id').value = '';
    $('form-titulo').textContent = 'Nova oferta';
    $('btn-cancelar').hidden = true;
    $('btn-salvar').textContent = 'Salvar oferta';
  }

  function preencher(o) {
    $('f-id').value = o.id;
    if ($('f-conferido')) $('f-conferido').checked = true;
    $('f-isbn').value = o.isbn || '';
    $('f-titulo').value = o.titulo;
    $('f-autor').value = o.autor;
    $('f-editora').value = o.editora || '';
    $('f-genero').value = o.genero;
    $('f-serie').value = o.semSerie ? '-' : (o.serie || '');
    var auto = C.detectarSerie(o);
    $('f-serie').placeholder = auto ? 'Reconhecida sozinha: ' + auto.serie : 'ex.: Harry Potter';
    $('f-edicao').value = o.edicao || '';
    marcarChipsEdicao();
    $('f-loja').value = o.loja;
    $('f-capa-preco').value = precoCampo(o.precoCapa);
    $('f-preco').value = precoCampo(o.precoAtual);
    $('f-asin').value = o.asin || '';
    $('f-idloja').value = o.idLoja || '';
    $('f-link').value = o.link || '';
    $('f-capa').value = o.capaUrl || '';
    $('f-prevenda').value = o.preVenda || '';
    $('f-aviso').value = o.aviso || '';
    $('f-comentario').value = o.comentario || '';
    $('f-destaque').checked = !!o.destaque;
    $('f-monitorar').checked = !!o.monitorar;
    $('form-titulo').textContent = 'Editar oferta';
    $('btn-cancelar').hidden = false;
    $('btn-salvar').textContent = 'Atualizar oferta';
    abrirAba('sec-oferta');
  }

  $('btn-cancelar').addEventListener('click', function () { var id = $('f-id').value; limparForm(); if (id) { abrirAba('sec-lista'); destacarLinha(id); } });

  /* ---------- edição: botões que ligam/desligam cada opção (pode marcar várias) ---------- */
  function partesEdicao() { return $('f-edicao').value.split(/\s*·\s*/).map(function (x) { return x.trim(); }).filter(Boolean); }
  function marcarChipsEdicao() {
    var tem = partesEdicao().map(function (x) { return C.semAcento(x); });
    document.querySelectorAll('#chips-edicao [data-ed]').forEach(function (b) {
      b.setAttribute('aria-pressed', tem.indexOf(C.semAcento(b.getAttribute('data-ed'))) !== -1 ? 'true' : 'false');
    });
  }
  $('chips-edicao').addEventListener('click', function (e) {
    var b = e.target.closest('[data-ed]'); if (!b) return;
    var v = b.getAttribute('data-ed'), l = partesEdicao();
    var i = l.map(function (x) { return C.semAcento(x); }).indexOf(C.semAcento(v));
    if (i === -1) l.push(v); else l.splice(i, 1);
    $('f-edicao').value = l.join(' · ');
    marcarChipsEdicao();
  });
  $('f-edicao').addEventListener('input', marcarChipsEdicao);

  /* ---------- ✂️ arrumar capa: endireita foto 3D, tira lombada/bordas e guarda no repositório ---------- */
  var mc = { img: null, pts: null, escala: 1, arrasto: -1, destino: null, nome: 'capa' };
  function mcMsg(t, tipo) { mostrar($('mc-msg'), t, tipo); }
  function mcCarregarUrl(url) {
    return new Promise(function (ok, erro) {
      var i = new Image(); i.crossOrigin = 'anonymous';
      i.onload = function () { ok(i); }; i.onerror = function () { erro(new Error('falhou')); };
      i.src = url;
    });
  }
  function mcFonte(url) {
    var dominio = (C.getConfig().dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '');
    try {
      var h = new URL(url).hostname;
      if (/(^|\.)mlstatic\.com$|openlibrary\.org$|books\.google|googleusercontent|susercontent\.com$|raw\.githubusercontent\.com$/.test(h)) return dominio + '/capa?u=' + encodeURIComponent(url);
    } catch (e) {}
    return url;
  }
  function mcCantosAuto() {
    var im = mc.img, w = im.naturalWidth, h = im.naturalHeight;
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    var cx = cv.getContext('2d'); cx.drawImage(im, 0, 0);
    var d = cx.getImageData(0, 0, w, h).data;
    var cheio = function (x, y) { var i = (y * w + x) * 4; return d[i + 3] > 20 && d[i] + d[i + 1] + d[i + 2] < 645; };   // sombra clara não conta
    var corre = function (x, y, dy) { for (var k = 0; k < 10; k++) { var yy = y + k * dy; if (yy < 0 || yy >= h || !cheio(x, yy)) return false; } return true; };
    // largura medida só no meio da altura (a sombra fica embaixo)
    var x0 = w, x1 = 0;
    for (var y = Math.round(h * 0.3); y < h * 0.7; y += 4) for (var x = 0; x < w; x += 2) if (cheio(x, y)) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    if (x1 <= x0) { mc.pts = [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]]; return; }
    var larg = x1 - x0;
    // foto 3D: a lombada fica à esquerda (você ajusta a bolinha se precisar)
    var lomb = 0;
    if (larg > 0.5 * h) {
      // procura a dobra da lombada: a coluna onde a cor muda de repente, em quase toda a altura
      var melhor = 0, xm = 0, difs = [];
      for (var xx = x0 + Math.round(larg * 0.02); xx < x0 + larg * 0.2; xx++) {
        var soma = 0, n = 0;
        for (var yy = Math.round(h * 0.25); yy < h * 0.75; yy += 3) {
          var i1 = (yy * w + xx - 2) * 4, i2 = (yy * w + xx + 2) * 4;
          soma += Math.abs(d[i1] - d[i2]) + Math.abs(d[i1 + 1] - d[i2 + 1]) + Math.abs(d[i1 + 2] - d[i2 + 2]); n++;
        }
        var m = soma / n; difs.push(m); if (m > melhor) { melhor = m; xm = xx; }
      }
      difs.sort(function (a, b) { return a - b; });
      var mediana = difs[Math.floor(difs.length / 2)] || 0;
      lomb = (melhor > 18 && melhor > mediana * 2.2) ? xm - x0 + 1 : Math.round(larg * 0.045);
    }
    var xa = x0 + lomb + Math.round(larg * 0.006), xb = x1 - Math.round(larg * 0.01);
    var algo = function (x, y) { var i = (y * w + x) * 4; return d[i + 3] > 20 && d[i] + d[i + 1] + d[i + 2] < 728; };   // qualquer coisa que não seja branco
    var corre2 = function (x, y, dy, f) { for (var k = 0; k < 10; k++) { var yy = y + k * dy; if (yy < 0 || yy >= h || !f(x, yy)) return false; } return true; };
    // topo: capas claras começam quase brancas, então vale qualquer coisa que não seja branco
    var topo = function (x) { for (var y = 0; y < h; y++) if (corre2(x, y, 1, algo)) return y; return 0; };
    // base: a sombra fica embaixo; usa o critério firme e só cai no leve se o firme parar muito antes
    var base = function (x) {
      var f = h - 1, l = h - 1, y;
      for (y = h - 1; y >= 0; y--) if (corre2(x, y, -1, cheio)) { f = y; break; }
      for (y = h - 1; y >= 0; y--) if (corre2(x, y, -1, algo)) { l = y; break; }
      return (l - f > h * 0.08) ? l : f;
    };
    mc.pts = [[xa, topo(xa)], [xb, topo(xb)], [xb, base(xb)], [xa, base(xa)]];
  }
  function mcDesenhar() {
    var cv = $('mc-canvas'), im = mc.img; if (!im) return;
    var maxH = Math.min(560, window.innerHeight * 0.7), maxW = Math.min(640, window.innerWidth - 340);
    mc.escala = Math.min(maxH / im.naturalHeight, Math.max(260, maxW) / im.naturalWidth, 1.5);
    cv.width = Math.round(im.naturalWidth * mc.escala); cv.height = Math.round(im.naturalHeight * mc.escala);
    var x = cv.getContext('2d'); x.drawImage(im, 0, 0, cv.width, cv.height);
    var p = mc.pts.map(function (q) { return [q[0] * mc.escala, q[1] * mc.escala]; });
    x.fillStyle = 'rgba(30,77,58,.18)'; x.strokeStyle = '#E3B341'; x.lineWidth = 2;
    x.beginPath(); p.forEach(function (q, i) { i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); x.closePath(); x.fill(); x.stroke();
    p.forEach(function (q) { x.beginPath(); x.arc(q[0], q[1], 9, 0, Math.PI * 2); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 3; x.strokeStyle = '#7B2438'; x.stroke(); });
    mcPrevia();
  }
  /* homografia: resolve o sistema 8x8 que leva o retângulo de saída para os 4 cantos da foto */
  function mcHomografia(dst, src) {
    var A = [], b = [];
    for (var i = 0; i < 4; i++) {
      var u = dst[i][0], v = dst[i][1], x = src[i][0], y = src[i][1];
      A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); b.push(x);
      A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); b.push(y);
    }
    for (var c = 0; c < 8; c++) {
      var m = c; for (var r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
      var t = A[c]; A[c] = A[m]; A[m] = t; var tb = b[c]; b[c] = b[m]; b[m] = tb;
      for (var r2 = c + 1; r2 < 8; r2++) { var f = A[r2][c] / A[c][c]; for (var k = c; k < 8; k++) A[r2][k] -= f * A[c][k]; b[r2] -= f * b[c]; }
    }
    var h = new Array(8);
    for (var i2 = 7; i2 >= 0; i2--) { var sm = b[i2]; for (var k2 = i2 + 1; k2 < 8; k2++) sm -= A[i2][k2] * h[k2]; h[i2] = sm / A[i2][i2]; }
    return h;
  }
  function mcEndireitar(larguraMax) {
    var p = mc.pts, im = mc.img;
    var dist = function (a, c) { return Math.hypot(a[0] - c[0], a[1] - c[1]); };
    var W = (dist(p[0], p[1]) + dist(p[3], p[2])) / 2, H = (dist(p[0], p[3]) + dist(p[1], p[2])) / 2;
    var esc = Math.min(1.6, (larguraMax || 700) / W); W = Math.round(W * esc); H = Math.round(H * esc);
    var fonte = document.createElement('canvas'); fonte.width = im.naturalWidth; fonte.height = im.naturalHeight;
    var fx = fonte.getContext('2d'); fx.drawImage(im, 0, 0);
    var sd = fx.getImageData(0, 0, fonte.width, fonte.height).data, sw = fonte.width, sh = fonte.height;
    var h = mcHomografia([[0, 0], [W, 0], [W, H], [0, H]], p);
    var out = document.createElement('canvas'); out.width = W; out.height = H;
    var ox = out.getContext('2d'), od = ox.createImageData(W, H), o = od.data;
    for (var v = 0; v < H; v++) for (var u = 0; u < W; u++) {
      var den = h[6] * u + h[7] * v + 1, x = (h[0] * u + h[1] * v + h[2]) / den, y = (h[3] * u + h[4] * v + h[5]) / den;
      var xi = Math.max(0, Math.min(sw - 2, Math.floor(x))), yi = Math.max(0, Math.min(sh - 2, Math.floor(y))), ax = x - xi, ay = y - yi;
      var i00 = (yi * sw + xi) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4, oi = (v * W + u) * 4;
      for (var ch = 0; ch < 3; ch++) o[oi + ch] = (sd[i00 + ch] * (1 - ax) + sd[i10 + ch] * ax) * (1 - ay) + (sd[i01 + ch] * (1 - ax) + sd[i11 + ch] * ax) * ay;
      o[oi + 3] = 255;
    }
    ox.putImageData(od, 0, 0);
    // corta 0,6% das bordas para sumir com restos de fundo
    var m = Math.round(Math.min(W, H) * 0.006), fin = document.createElement('canvas'); fin.width = W - 2 * m; fin.height = H - 2 * m;
    fin.getContext('2d').drawImage(out, m, m, fin.width, fin.height, 0, 0, fin.width, fin.height);
    return fin;
  }
  var mcTimer = null;
  function mcPrevia() {
    clearTimeout(mcTimer);
    mcTimer = setTimeout(function () {
      try { var c = mcEndireitar(220), pv = $('mc-previa'); pv.width = c.width; pv.height = c.height; pv.getContext('2d').drawImage(c, 0, 0); } catch (e) { /* sem prévia */ }
    }, 60);
  }
  function mcAbrirImagem(im) { mc.img = im; mcCantosAuto(); mcDesenhar(); $('mc-msg').hidden = true; }
  function abrirArrumarCapa(url, nome, destino) {
    mc.destino = destino; mc.nome = nome || 'capa'; mc.img = null;
    $('modal-capa').hidden = false; $('mc-canvas').width = 10; $('mc-canvas').height = 10;
    if (!url) { mcMsg('Este livro ainda não tem imagem de capa. Use "📁 Usar imagem do computador".'); return; }
    mcMsg('Carregando a imagem…');
    mcCarregarUrl(mcFonte(url)).catch(function () { return mcCarregarUrl(url); })
      .then(mcAbrirImagem)
      .catch(function () { mcMsg('Não consegui abrir essa imagem aqui (o site dela não deixa). Salve a imagem no computador e use "📁 Usar imagem do computador".', 'erro'); });
  }
  function mcPonto(e) {
    var r = $('mc-canvas').getBoundingClientRect(), k = $('mc-canvas').width / r.width;
    return [(e.clientX - r.left) * k / mc.escala, (e.clientY - r.top) * k / mc.escala];
  }
  $('mc-canvas').addEventListener('pointerdown', function (e) {
    if (!mc.img) return;
    var q = mcPonto(e), melhor = -1, dm = 1e9;
    mc.pts.forEach(function (p, i) { var d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < dm) { dm = d; melhor = i; } });
    mc.arrasto = melhor; mc.pts[melhor] = q; this.setPointerCapture(e.pointerId); mcDesenhar();
  });
  $('mc-canvas').addEventListener('pointermove', function (e) {
    if (mc.arrasto < 0) return;
    var q = mcPonto(e); q[0] = Math.max(0, Math.min(mc.img.naturalWidth - 1, q[0])); q[1] = Math.max(0, Math.min(mc.img.naturalHeight - 1, q[1]));
    mc.pts[mc.arrasto] = q; mcDesenhar();
  });
  $('mc-canvas').addEventListener('pointerup', function () { mc.arrasto = -1; });
  $('mc-auto').addEventListener('click', function () { if (mc.img) { mcCantosAuto(); mcDesenhar(); } });
  $('mc-fechar').addEventListener('click', function () { $('modal-capa').hidden = true; });
  $('mc-arquivo').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    var u = URL.createObjectURL(f);
    mcCarregarUrl(u).then(mcAbrirImagem).catch(function () { mcMsg('Não consegui abrir esse arquivo.', 'erro'); });
    this.value = '';
  });
  $('mc-salvar').addEventListener('click', function () {
    if (!mc.img) return;
    var gh = lerGh();
    if (!gh.repo || !gh.token) { mcMsg('Para guardar a capa no site, preencha o repositório e o token do GitHub em Configurações/Publicar.', 'erro'); return; }
    var b = this; b.disabled = true; mcMsg('Endireitando e enviando…');
    var c = mcEndireitar(700);
    var b64 = c.toDataURL('image/jpeg', 0.9).split(',')[1];
    var nome = C.semAcento(mc.nome).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) + '-' + Date.now().toString(36) + '.jpg';
    var caminho = 'img/capas/' + nome;
    fetch('https://api.github.com/repos/' + gh.repo + '/contents/' + caminho, {
      method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders(gh.token)),
      body: JSON.stringify({ message: 'Capa arrumada pelo painel: ' + nome, content: b64, branch: gh.branch })
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'o GitHub recusou (confira o token)' : 'erro ' + r.status);
      // o link do próprio GitHub funciona na hora, sem esperar o site atualizar
      var url = 'https://raw.githubusercontent.com/' + gh.repo + '/' + gh.branch + '/' + caminho;
      if (mc.destino) mc.destino(url);
      mcMsg('Capa guardada! Já está no livro. Lembre de publicar.');
      setTimeout(function () { $('modal-capa').hidden = true; }, 1200);
    }).catch(function (e) { mcMsg('Não consegui enviar a capa: ' + e.message, 'erro'); })
      .then(function () { b.disabled = false; });
  });
  $('btn-arrumar-capa').addEventListener('click', function () {
    abrirArrumarCapa($('f-capa').value.trim(), $('f-titulo').value.trim() || 'capa', function (url) { $('f-capa').value = url; });
  });

  /* ---------- abas: uma seção por vez, sem rolar a página inteira ---------- */
  var ABAS = ['sec-lote', 'sec-oferta', 'sec-lista', 'sec-posts', 'sec-trafego', 'sec-pedidos', 'sec-garimpo', 'sec-publicar', 'sec-config'];
  function abrirAba(id) {
    if (ABAS.indexOf(id) === -1) id = 'sec-lista';
    ABAS.forEach(function (a) { var el = $(a); if (el) el.hidden = a !== id; });
    document.querySelectorAll('.abas-admin a').forEach(function (a) {
      if (a.getAttribute('href') === '#' + id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    try { history.replaceState(null, '', '#' + id); } catch (e) {}
    window.scrollTo(0, 0);
  }
  function destacarLinha(id) {
    setTimeout(function () {
      var b = document.querySelector('#tbody [data-a=editar][data-id="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
      var tr = b && b.closest('tr'); if (!tr) return;
      tr.scrollIntoView({ block: 'center' }); tr.classList.remove('linha-destaque'); void tr.offsetWidth; tr.classList.add('linha-destaque');
    }, 60);
  }
  document.querySelectorAll('.abas-admin a').forEach(function (a) {
    a.addEventListener('click', function (e) { e.preventDefault(); abrirAba(a.getAttribute('href').slice(1)); });
  });
  abrirAba((location.hash || '').slice(1) || 'sec-lista');

  $('form-oferta').addEventListener('submit', function (e) {
    e.preventDefault();
    var atual = numero($('f-preco').value);
    if (atual <= 0) { mostrar($('msg-form'), 'Informe um preço atual válido.', 'erro'); return; }
    if (!$('f-genero').value) { mostrar($('msg-form'), 'Escolha o gênero.', 'erro'); return; }
    var id = $('f-id').value;
    var existente = ofertas.filter(function (x) { return x.id === id; })[0];
    var isbn = $('f-isbn').value.replace(/[^0-9Xx]/g, '');
    var link = $('f-link').value.trim();
    // Mercado Livre: o link que conta comissão é o do Gerador de links do painel de afiliados (meli.la)
    if ($('f-loja').value === 'Mercado Livre' && link && !/^https?:\/\/meli\.la\//i.test(link)) {
      mostrar($('msg-form') || $('msg-lista'), 'Dica: para o Mercado Livre, use o link do Gerador de links do painel de afiliados (começa com https://meli.la/). O link comum da página do produto pode não contar comissão.');
    }
    if (C.ehLinkDeImagem(link)) { mostrar($('msg-form'), 'O link da oferta deve ser a página do produto na loja, não o endereço de uma imagem. A imagem vai no campo de capa.', 'erro'); return; }
    var autorDigitado = $('f-autor').value.trim();
    var autorLimpo = C.limparAutor(autorDigitado, $('f-editora').value);
    if (!autorLimpo) { mostrar($('msg-form'), autorDigitado ? 'O campo autor está com o nome da editora (“' + autorDigitado + '”). Coloque o nome de quem escreveu o livro.' : 'Informe o autor.', 'erro'); $('f-autor').focus(); return; }
    $('f-autor').value = autorLimpo;
    var loja = $('f-loja').value;
    var asin = $('f-asin').value.trim().toUpperCase() || C.extrairAsin(link) || (loja === 'Amazon' ? C.isbn13Para10(isbn) : '');
    var dados = {
      id: id || novoId(),
      titulo: C.separarEdicao($('f-titulo').value.trim(), $('f-edicao').value.trim(), $('f-autor').value.trim()).titulo,
      autor: C.semCaixaAlta($('f-autor').value.trim()),
      editora: $('f-editora').value.trim(),
      genero: $('f-genero').value,
      serie: $('f-serie').value.trim() === '-' ? '' : $('f-serie').value.trim(),
      semSerie: $('f-serie').value.trim() === '-' || undefined,
      edicao: C.separarEdicao($('f-titulo').value.trim(), $('f-edicao').value.trim(), $('f-autor').value.trim()).edicao,
      isbn: isbn,
      asin: asin,
      idLoja: $('f-idloja').value.trim(),
      precoCapa: numero($('f-capa-preco').value),
      precoAtual: atual,
      menorPreco: existente && existente.menorPreco ? Math.min(existente.menorPreco, atual) : atual,
      loja: loja,
      link: link,
      capaUrl: $('f-capa').value.trim(),
      capaAproximada: capaEhAproximada($('f-capa').value.trim(), existente),
      // "conferido em": só muda quando o preço muda (ou com "Preço confirmado"); editar autor, capa, série etc. não conta como conferir
      // salvar com "Conferi este preço na loja agora" marcado conta como conferência (mesmo que o preço não tenha mudado)
      atualizadoEm: (!existente || ($('f-conferido') && $('f-conferido').checked) || existente.precoAtual !== atual || (existente.precoCapa || 0) !== numero($('f-capa-preco').value) || existente.loja !== loja)
        ? new Date().toISOString() : existente.atualizadoEm,
      destaque: $('f-destaque').checked,
      preVenda: $('f-prevenda').value,
      aviso: $('f-aviso').value.trim(),
      comentario: $('f-comentario').value.trim(),
      monitorar: $('f-monitorar').checked
    };
    // capa apagada de propósito: não deixa a busca automática nem a automação recolocar
    if (!dados.capaUrl && existente && (existente.capaUrl || existente.semCapa)) dados.semCapa = true;

    if (!existente && isbn && ofertas.some(function (x) { return x.isbn === isbn && x.loja === loja; })) {
      if (!confirm('Já existe uma oferta deste ISBN na ' + loja + '. Cadastrar mesmo assim?')) return;
    }
    if (existente) ofertas[ofertas.indexOf(existente)] = dados; else ofertas.unshift(dados);
    persistir();
    if (!dados.capaUrl && !dados.semCapa) procurarCapas(true);
    mostrar($('msg-form'), existente ? 'Oferta atualizada!' : 'Oferta cadastrada!');
    limparForm();
    if (existente) { abrirAba('sec-lista'); destacarLinha(dados.id); mostrar($('msg-lista'), '“' + dados.titulo + '” atualizado.'); }
  });

  /* capa preenchida automaticamente a partir do título (pode ser de outra edição) */
  var capaAuto = { url: '', aproximada: false };
  function capaEhAproximada(url, existente) {
    if (!url) return false;
    if (url === capaAuto.url) return capaAuto.aproximada;
    return !!(existente && existente.capaUrl === url && existente.capaAproximada);
  }

  /* ---------- busca por ISBN (BrasilAPI -> Open Library -> Google Books) ---------- */
  function consultarIsbn(isbn) {
    return C.consultarIsbn(isbn);
  }

  $('btn-isbn').addEventListener('click', function () {
    var isbn = $('f-isbn').value.replace(/[^0-9Xx]/g, '');
    if (isbn.length < 10) { mostrar($('msg-form'), 'Digite um ISBN com 10 ou 13 dígitos.', 'erro'); return; }
    var btn = $('btn-isbn');
    btn.disabled = true; btn.textContent = '...';
    consultarIsbn(isbn)
      .then(function (d) {
        if (!d) { mostrar($('msg-form'), 'ISBN não encontrado nas 3 bases (BrasilAPI, Open Library e Google Books). Preencha à mão.', 'erro'); return; }
        if (d.titulo) $('f-titulo').value = d.titulo;
        if (d.edicao && !$('f-edicao').value.trim()) { $('f-edicao').value = d.edicao; marcarChipsEdicao(); }
        if (d.autor) $('f-autor').value = d.autor;
        if (d.editora) $('f-editora').value = d.editora;
        if (d.capaUrl) { $('f-capa').value = d.capaUrl; capaAuto = { url: d.capaUrl, aproximada: !!d.capaAproximada }; }
        if (d.genero && !$('f-genero').value) $('f-genero').value = d.genero;
        if (d.precoCapa && !$('f-capa-preco').value) $('f-capa-preco').value = String(d.precoCapa);
        mostrar($('msg-form'), 'Dados preenchidos via ' + (d.fonte || 'API') + (d.avisoMl ? ' (Mercado Livre não usado: ' + d.avisoMl + ')' : '') + '. Confira e informe preço e link.' +
          (!d.capaUrl ? ' Nenhuma capa encontrada: o site vai mostrar uma capa gerada.' :
            d.capaAproximada ? ' A capa foi encontrada pelo título e pode ser de outra edição: confira.' : ''));
      })
      .catch(function () { mostrar($('msg-form'), 'Não foi possível consultar agora. Preencha à mão.', 'erro'); })
      .then(function () { btn.disabled = false; btn.textContent = 'Buscar'; });
  });

  /* ---------- cadastro em lote ---------- */
  function renderLote() {
    $('lote-wrap').hidden = !lote.length;
    $('lote-limpar').hidden = !lote.length;
    $('lote-corpo').innerHTML = lote.map(function (r, i) {
      var generos = '<option value="">— escolha —</option>' + C.GENEROS.map(function (g) {
        return '<option' + (r.genero === g ? ' selected' : '') + '>' + esc(g) + '</option>';
      }).join('');
      var lojas = ['Amazon', 'Mercado Livre', 'Shopee'].map(function (l) {
        return '<option' + (r.loja === l ? ' selected' : '') + '>' + l + '</option>';
      }).join('');
      var capa = r.capaUrl ? '<img src="' + esc(r.capaUrl) + '" alt="" width="40" style="border-radius:3px" referrerpolicy="no-referrer">' : '';
      return '<tr><td>' + capa + '<br><small>' + esc(r.isbn) + '</small><br><button type="button" class="btn btn-perigo btn-peq" data-rm="' + i + '">✕</button>' +
        (r.achou ? (r.fonte ? '<br><small style="color:var(--verde)">' + esc(r.fonte) + '</small>' : '') : '<br><small style="color:var(--vinho)">não encontrado</small>') + '</td>' +
        '<td><input data-i="' + i + '" data-k="titulo" value="' + esc(r.titulo) + '"></td>' +
        '<td><input data-i="' + i + '" data-k="autor" value="' + esc(r.autor) + '"></td>' +
        '<td><select data-i="' + i + '" data-k="genero">' + generos + '</select></td>' +
        '<td><select data-i="' + i + '" data-k="loja">' + lojas + '</select></td>' +
        '<td><input data-i="' + i + '" data-k="precoAtual" inputmode="decimal" placeholder="34,90" value="' + esc(r.precoAtual) + '"></td>' +
        '<td><input data-i="' + i + '" data-k="precoCapa" inputmode="decimal" placeholder="59,90" value="' + esc(r.precoCapa) + '"></td>' +
        '<td><input data-i="' + i + '" data-k="link" placeholder="opcional" value="' + esc(r.link) + '"></td></tr>';
    }).join('');
  }

  $('lote-corpo').addEventListener('input', function (e) {
    var el = e.target;
    var i = el.getAttribute('data-i');
    if (i === null) return;
    lote[+i][el.getAttribute('data-k')] = el.value;
  });
  $('lote-corpo').addEventListener('change', function (e) {
    var el = e.target;
    var i = el.getAttribute('data-i');
    if (i !== null) lote[+i][el.getAttribute('data-k')] = el.value;
  });
  $('lote-corpo').addEventListener('click', function (e) {
    var b = e.target.closest('[data-rm]');
    if (!b) return;
    lote.splice(+b.getAttribute('data-rm'), 1);
    renderLote();
  });
  $('lote-limpar').addEventListener('click', function () { lote = []; renderLote(); });

  $('lote-buscar').addEventListener('click', function () {
    var linhas = $('lote-isbns').value.split(/\r?\n/).map(function (l) { return l.replace(/[^0-9Xx]/g, ''); })
      .filter(function (l) { return l.length === 10 || l.length === 13; });
    var vistos = {};
    linhas = linhas.filter(function (l) { if (vistos[l]) return false; vistos[l] = true; return true; });
    if (!linhas.length) { mostrar($('msg-lote'), 'Cole ao menos um ISBN válido (10 ou 13 dígitos).', 'erro'); return; }
    var btn = $('lote-buscar');
    btn.disabled = true;
    var feitos = 0;
    var seq = Promise.resolve();
    linhas.forEach(function (isbn) {
      seq = seq.then(function () {
        mostrar($('msg-lote'), 'Buscando ' + (feitos + 1) + ' de ' + linhas.length + '...', 'fixo');
        return consultarIsbn(isbn).catch(function () { return null; }).then(function (d) {
          feitos++;
          lote.push({
            isbn: isbn, achou: !!d, fonte: d ? (d.fonte || '') + (d.avisoMl ? ' · ML não usado: ' + d.avisoMl : '') : '',
            titulo: d ? d.titulo : '', autor: d ? d.autor : '', editora: d ? d.editora : '', edicao: d ? (d.edicao || '') : '',
            capaUrl: d ? d.capaUrl : '', capaAproximada: !!(d && d.capaAproximada), genero: d ? d.genero : '',
            loja: 'Amazon', precoAtual: '', precoCapa: d ? (d.precoCapa || '') : '', link: ''
          });
          return new Promise(function (ok) { setTimeout(ok, 250); });
        });
      });
    });
    seq.then(function () {
      renderLote();
      $('lote-isbns').value = '';
      mostrar($('msg-lote'), feitos + ' livros carregados. Escolha o gênero e informe o preço de cada um.');
    }).then(function () { btn.disabled = false; });
  });

  $('lote-adicionar').addEventListener('click', function () {
    var restantes = [];
    var adicionados = 0, atualizados = [], incompletos = 0;
    lote.forEach(function (r) {
      var atual = numero(r.precoAtual);
      if (!r.titulo.trim() || !r.genero || atual <= 0) { restantes.push(r); incompletos++; return; }
      var isbn = r.isbn;
      var existente = ofertas.find(function (x) { return x.isbn === isbn && x.loja === r.loja; });
      if (existente) {   // livro já cadastrado nessa loja: atualiza o preço em vez de duplicar
        existente.precoAtual = atual;
        if (numero(r.precoCapa) > 0) existente.precoCapa = numero(r.precoCapa);
        existente.menorPreco = existente.menorPreco ? Math.min(existente.menorPreco, atual) : atual;
        existente.atualizadoEm = new Date().toISOString();
        existente.expirado = false;
        if ((r.link || '').trim()) existente.link = r.link.trim();
        atualizados.push(existente.titulo);
        return;
      }
      var link = (r.link || '').trim();
      ofertas.unshift({
        id: novoId(), titulo: C.separarEdicao(r.titulo.trim(), r.edicao || '', r.autor).titulo, edicao: C.separarEdicao(r.titulo.trim(), r.edicao || '', r.autor).edicao,
        autor: (r.autor || '').trim(), editora: r.editora || '',
        genero: r.genero, isbn: isbn,
        asin: C.extrairAsin(link) || (r.loja === 'Amazon' ? C.isbn13Para10(isbn) : ''),
        idLoja: '', precoCapa: numero(r.precoCapa), precoAtual: atual, menorPreco: atual,
        loja: r.loja, link: link, capaUrl: r.capaUrl || '', capaAproximada: !!(r.capaUrl && r.capaAproximada),
        atualizadoEm: new Date().toISOString(), destaque: false, preVenda: '', monitorar: false
      });
      adicionados++;
    });
    lote = restantes;
    renderLote();
    if (adicionados || atualizados.length) { persistir(); if (adicionados) procurarCapas(true); }
    var partes = [];
    if (adicionados) partes.push(adicionados + (adicionados === 1 ? ' oferta adicionada.' : ' ofertas adicionadas.'));
    if (atualizados.length) partes.push(atualizados.length === 1 ? '“' + atualizados[0] + '” já estava cadastrado: atualizei o preço.' : atualizados.length + ' livros já estavam cadastrados: atualizei o preço deles.');
    if (incompletos) partes.push(incompletos + (incompletos === 1 ? ' linha ficou na lista: falta gênero ou preço atual.' : ' linhas ficaram na lista: falta gênero ou preço atual.'));
    mostrar($('msg-lote'), partes.join(' ') || 'Nada para adicionar.', (adicionados || atualizados.length) ? '' : 'erro');
  });

  /* ---------- exportar / importar / exemplos / apagar ---------- */
  function baixar(nome, texto) {
    var blob = new Blob([texto], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  $('btn-exportar').addEventListener('click', function () { baixar('ofertas.json', JSON.stringify(ofertas, null, 2) + '\n'); });

  $('arq-importar').addEventListener('change', function (e) {
    var f = e.target.files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var arr = JSON.parse(rd.result);
        if (!Array.isArray(arr)) throw new Error('formato');
        ofertas = arr.filter(function (o) { return o && o.id && o.titulo && o.precoAtual > 0; });
        persistir();
        mostrar($('msg-lista'), ofertas.length + ' ofertas importadas.');
      } catch (err) { mostrar($('msg-lista'), 'Arquivo inválido.', 'erro'); }
    };
    rd.readAsText(f);
    e.target.value = '';
  });

  $('btn-exemplos').addEventListener('click', function () {
    if (!confirm('Substituir a lista pelos livros de exemplo? Eles têm preços inventados e o painel NÃO deixa publicar enquanto existirem.')) return;
    ofertas = C.amostras();
    persistir();
    mostrar($('msg-lista'), 'Exemplos carregados.');
  });

  $('btn-limpar').addEventListener('click', function () {
    if (!confirm('Apagar TODAS as ofertas do rascunho? (O site publicado só muda quando você publicar.)')) return;
    marcarApagados(ofertas.map(function (o) { return o.id; }));
    ofertas = [];
    persistir();
    mostrar($('msg-lista'), 'Rascunho esvaziado.');
  });

  /* ---------- configurações ---------- */
  function preencherConfig() {
    var c = C.getConfig();
    $('c-tag').value = c.tagAmazon || '';
    $('c-matt-tool').value = c.mlMattTool || '';
    if ($('c-telegram-bot')) $('c-telegram-bot').value = c.telegramBot || '';
    $('c-matt-word').value = c.mlMattWord || '';
    $('c-wa').value = c.whatsapp || '';
    $('c-tg').value = c.telegram || '';
    $('c-ig').value = c.instagram || '';
    $('c-email').value = c.emailContato || '';
    $('c-resp').value = c.responsavel || '';
    $('c-dominio').value = c.dominio || '';
    $('gh-repo').value = c.githubRepo || '';
    $('gh-branch').value = c.githubBranch || 'main';
  }

  $('form-config').addEventListener('submit', function (e) {
    e.preventDefault();
    C.saveConfig({
      tagAmazon: $('c-tag').value.trim(), mlMattTool: $('c-matt-tool').value.trim(), telegramBot: ($('c-telegram-bot') ? $('c-telegram-bot').value.trim().replace(/^@/, '') : ''), mlMattWord: $('c-matt-word').value.trim(),
      whatsapp: $('c-wa').value.trim(), telegram: $('c-tg').value.trim(), instagram: $('c-ig').value.trim(),
      emailContato: $('c-email').value.trim(), responsavel: $('c-resp').value.trim(), dominio: $('c-dominio').value.trim().replace(/\/+$/, '')
    });
    marcarPendente(true);
    mostrar($('msg-config'), autoLigado() && lerGh().token
      ? 'Configurações salvas. Vão para o site sozinhas em cerca de 2 minutos (publicação automática).'
      : 'Configurações salvas no rascunho. Clique em “Publicar agora” para enviar ao site.');
  });

  /* ---------- GitHub ---------- */
  function lerGh() {
    return { repo: $('gh-repo').value.trim(), branch: $('gh-branch').value.trim() || 'main', token: $('gh-token').value.trim() };
  }

  function ghHeaders(token) {
    var h = { 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (token) h['Authorization'] = 'Bearer ' + token;
    return h;
  }

  function b64ParaTexto(b64) {
    var bin = atob(String(b64).replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }

  function textoParaB64(texto) {
    var bytes = new TextEncoder().encode(texto);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function ghLer(gh, caminho) {
    var url = 'https://api.github.com/repos/' + gh.repo + '/contents/' + caminho + '?ref=' + encodeURIComponent(gh.branch);
    return fetch(url, { headers: ghHeaders(gh.token), cache: 'no-store' }).then(function (r) {
      if (r.status === 404) return null;
      if (r.status === 401 || r.status === 403) throw new Error('O GitHub recusou o acesso (' + r.status + '). Confira o token e as permissões.');
      if (!r.ok) throw new Error('Erro ' + r.status + ' ao ler ' + caminho + ' no GitHub.');
      return r.json().then(function (j) { return { sha: j.sha, texto: b64ParaTexto(j.content) }; });
    });
  }

  function ghEscrever(gh, caminho, texto, sha, mensagem) {
    var corpo = { message: mensagem, content: textoParaB64(texto), branch: gh.branch };
    if (sha) corpo.sha = sha;
    return fetch('https://api.github.com/repos/' + gh.repo + '/contents/' + caminho, {
      method: 'PUT',
      headers: Object.assign({ 'Content-Type': 'application/json' }, ghHeaders(gh.token)),
      body: JSON.stringify(corpo)
    }).then(function (r) {
      if (r.status === 401 || r.status === 403) throw new Error('O GitHub recusou a gravação (' + r.status + '). O token precisa da permissão "Contents: Read and write" neste repositório.');
      if (r.status === 404) throw new Error('Repositório ou branch não encontrado. Confira "usuário/nome" e o branch.');
      if (r.status === 409 || r.status === 422) throw new Error('Conflito ao gravar (' + r.status + '). Tente novamente em alguns segundos.');
      if (!r.ok) throw new Error('Erro ' + r.status + ' ao gravar ' + caminho + '.');
      return r.json();
    });
  }

  /* preços atualizados pela automação depois do seu último carregamento não podem ser sobrescritos */
  /* correções de dados aplicadas uma vez ao rascunho (só mudam o que ainda estiver com o valor errado) */
  var CORRECOES = {
    'Co-mxowe4jgdgo': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/12369526-L.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/agua-viva-rocco.jpg', capaAproximada: false } },
    'Co-mxnhmcmi3h2': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/15249744-L.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/a-hora-da-estrela-rocco.jpg', capaAproximada: false } },
    'Co-mxq6d6fjqb8': { de: { capaUrl: 'https://m.media-amazon.com/images/W/BW_MEDIAX_AVIF_MEASUREMENT_1306696-T4/images/I/71KUlUAcdLL._SL1500_.jpg' }, para: { capaUrl: 'https://http2.mlstatic.com/D_NQ_NP_604168-MLU78255572143_082024-F.jpg', capaAproximada: false } },
    'Co-mxq6t2v67jc': { de: { capaUrl: 'https://books.google.com/books/content?id=iXXEzwEACAAJ&printsec=frontcover&img=1&zoom=1&source=gbs_api&fife=w800' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/o-alienista-camelot.jpg', capaAproximada: false } },
    'Co-mxnckls75wr': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/15231561-L.jpg' }, para: { capaUrl: 'https://http2.mlstatic.com/D_NQ_NP_2X_894998-MLA113307863247_062026-F.webp', capaAproximada: false } },
    'Co-mxtkspukf3d': [{ de: { capaUrl: 'https://raw.githubusercontent.com/guilhermerdscorreia/colecionador-de-historias/main/img/capas/mistborn-mxtlpvqy.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/mistborn-trama.jpg', capaAproximada: false } }, { de: { capaUrl: 'https://http2.mlstatic.com/D_NQ_NP_614553-MLA84799203293_052025-O.webp' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/mistborn-trama.jpg', capaAproximada: false } }, { de: { capaUrl: 'https://raw.githubusercontent.com/guilhermerdscorreia/colecionador-de-historias/main/img/capas/mistborn-mxtlme7o.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/mistborn-trama.jpg', capaAproximada: false } }],
    "Ao-mxt2h4l253t": { de: { autor: "Charlotte Brontë, Fernanda Abreu" }, para: { autor: "Charlotte Brontë" } },
    "Ao-mxt2ewh05kg": { de: { autor: "Colleen Hoover, Priscila Catão" }, para: { autor: "Colleen Hoover" } },
    "Ao-mxrquh6qdf6": { de: { autor: "Sarah J. Maas, Bruno Galiza, Lia Raposo, Rodrigo Santos, Mariana Kohnert" }, para: { autor: "Sarah J. Maas" } },
    "Ao-mxrqtoto5ds": { de: { autor: "Fernanda Abreu, Freida McFadden" }, para: { autor: "Freida McFadden" } },
    "Ao-mxrqtnlg041": { de: { autor: "Taylor Jenkins Reid, Alexandre Boide" }, para: { autor: "Taylor Jenkins Reid" } },
    "Ao-mxrqr7g9pdi": { de: { autor: "Colleen Hoover, Adriana Fidalgo" }, para: { autor: "Colleen Hoover" } },
    "Ao-mxrqqvtto5d": { de: { autor: "Colleen Hoover, Carolina Simmer" }, para: { autor: "Colleen Hoover" } },
    "Ao-mxrqq0f034x": { de: { autor: "Colleen Hoover, Priscila Catão" }, para: { autor: "Colleen Hoover" } },
    "Ao-mxrq3rhhviv": { de: { autor: "Colleen Hoover, Thaís Britto" }, para: { autor: "Colleen Hoover" } },
    "Ao-mxrn3orc0b8": { de: { autor: "George Orwell, Karla Lima, Baby Abrão, Mauro Barros" }, para: { autor: "George Orwell" } },
    "Ao-mxrn3orcrzk": { de: { autor: "Franz Kafka, Jéssica Alonso" }, para: { autor: "Franz Kafka" } },
    "Ao-mxrn3orc8pk": { de: { autor: "Jennifer L. Armentrout, Gabriela Araújo" }, para: { autor: "Jennifer L. Armentrout" } },
    "Ao-mxrn3orcz0a": { de: { autor: "Júlio Verne, Penélope Martins" }, para: { autor: "Júlio Verne" } },
    "Ao-mxrn3orbcpq": { de: { autor: "Jacqueline Harpman, Diego Grando" }, para: { autor: "Jacqueline Harpman" } },
    "Ao-mxqdqprhg14": { de: { autor: "Arthur Conan Doyle, Monique D Orazio, Stephanie Baudet" }, para: { autor: "Arthur Conan Doyle" } },
    "Ao-mxqdqprh62w": { de: { autor: "Arthur Conan D, Stephanie Baud, Monique D Orazio" }, para: { autor: "Arthur Conan Doyle" } },
    "Ao-mxqd6xjos22": { de: { autor: "Sarah J. Maas, Mariana Kohnert" }, para: { autor: "Sarah J. Maas" } },
    "Ao-mxqd6xjof9e": { de: { autor: "Sarah J. Maas, Mariana Kohnert" }, para: { autor: "Sarah J. Maas" } },
    "Ao-mxqd6xjo3v3": { de: { autor: "Shannon Spann, Marina Vargas" }, para: { autor: "Shannon Spann" } },
    "Ao-mxqd6xjox6h": { de: { autor: "J.R.R. Tolkien, Rosana Rios" }, para: { autor: "J.R.R. Tolkien" } },
    "Ao-mxq8mxcl4st": { de: { autor: "J. R. R. Tolkien, David Wenzel, Eduardo Boheme" }, para: { autor: "J.R.R. Tolkien, David Wenzel" } },
    "Ao-mxq8mxcl0ms": { de: { autor: "Beatriz D' Oliveira, Angélica Andrade, M. L. Wang" }, para: { autor: "M. L. Wang" } },
    "Ao-mxq8mxclks0": { de: { autor: "J.R.R. Tolkien, Christopher Tolkien, ʻImanuʼel Loṭem" }, para: { autor: "J.R.R. Tolkien" } },
    "Ao-mxq8mxcl52f": { de: { autor: "J.R.R. Tolkien, Gabriel Oliva Brum" }, para: { autor: "J.R.R. Tolkien" } },
    "Ao-mxq8mxclwjg": { de: { autor: "J.R.R. Tolkien, Cristina Casagrande" }, para: { autor: "J.R.R. Tolkien" } },
    "Ao-mxq8mxcliwt": { de: { autor: "Carolina Cândido, Gabriela Araújo, Sarah J. Maas" }, para: { autor: "Sarah J. Maas" } },
    "Ao-mxq8mxclzmt": { de: { autor: "J.R.R. Tolkien, Rosana Rios" }, para: { autor: "J.R.R. Tolkien" } },
    "Ao-mxq8mxcl4x1": { de: { autor: "George MacDonald, Cecilia Padovani" }, para: { autor: "George MacDonald" } },
    "Ao-mxq8mxcl5si": { de: { autor: "Fiódor Dostoiévski, Érika Batista, Otacilio Palareti, Nair Hitomi Kayo, Fernanda R. Braga Simon" }, para: { autor: "Fiódor Dostoiévski" } },
    "Ao-mxq8mxcla4r": { de: { autor: "Platão, Vicente Mendonça" }, para: { autor: "Platão" } },
    "Ao-mxq8mxclplg": { de: { autor: "Victor Hugo, Júlio Emílio Braz" }, para: { autor: "Victor Hugo" } },
    "Ao-mxq80lz4znb": { de: { autor: "Camille Jouneaux, Heci Regina Candiani" }, para: { autor: "Camille Jouneaux" } },
    "Ao-mxq80lz43xb": { de: { autor: "Laura Perryman, Joaquim Oliveira, Laura Perryman, Joaquim Oliveira" }, para: { autor: "Laura Perryman" } },
    "Ao-mxq7e5emhfb": { de: { autor: "Fiódor Dostoiévski, Irineu Franco Perpetuo, Yuri Martins de Oliveira, Fernanda R. Braga Simon" }, para: { autor: "Fiódor Dostoiévski" } },
    "Ao-mxq7e5emqaz": { de: { autor: "C. S. Lewis, Ronald Kyrmse, Pauline Baynes" }, para: { autor: "C. S. Lewis" } },
    "Ao-mxq6d6fj7qo": { de: { autor: "Bram Stoker, Karla Lima" }, para: { autor: "Bram Stoker" } },
    "Ao-mxq6d6fj5fn": { de: { autor: "Hannah Nicole Maehrer, Isabela Sampaio" }, para: { autor: "Hannah Nicole Maehrer" } },
    "Ao-mxq6d6fjkdr": { de: { autor: "H.G Wells, Cassius Medauar, Edna Adorno" }, para: { autor: "H. G. Wells" } },
    "Ao-mxq63hfw5u3": { de: { autor: "Caro Claire Burke, Anna Carla Castro" }, para: { autor: "Caro Claire Burke" } },
    "Ao-mxq5q0l8k9c": { de: { autor: "J.R.R. Tolkien, Christopher Tolkien" }, para: { autor: "J.R.R. Tolkien" } },
    "Ao-mxq5q0l82np": { de: { autor: "Lynn Painter, Alessandra Esteche" }, para: { autor: "Lynn Painter" } },
    "Ao-mxq5q0l8muo": { de: { autor: "Rachid Benzine, Sofia Soter" }, para: { autor: "Rachid Benzine" } },
    "Ao-mxp0wf6d5x8": { de: { autor: "Fiódor Dostoiévski, Maria Vragova" }, para: { autor: "Fiódor Dostoiévski" } },
    "Ao-mxowe4jgl1b": { de: { autor: "Andy Weir, Natalie Gerhardt" }, para: { autor: "Andy Weir" } },
    "Ao-mxowe4jgqn6": { de: { autor: "Camila Fernandes Carmocini, Virginia Evans" }, para: { autor: "Virginia Evans" } },
    "Ao-mxowe4jg35r": { de: { autor: "Fiodor Dostoiévski, Yuri Martins" }, para: { autor: "Fiódor Dostoiévski" } },
    "Ao-mxowe4jffet": { de: { autor: "Fernanda Witwytzky, Melissa Garabeli" }, para: { autor: "Fernanda Witwytzky" } },
    "Ao-mxnxtzkm1ax": { de: { autor: "Ryan Holiday, Stephen Hanselman, Maria Luiza X. de A. Borges" }, para: { autor: "Ryan Holiday, Stephen Hanselman" } },
    "Ao-mxnxtzkmuxi": { de: { autor: "Lynn Painter, Alessandra Esteche" }, para: { autor: "Lynn Painter" } },
    "Ao-mxnxtzkm8gm": { de: { autor: "Carolina Selvatici, Valérie Perrin" }, para: { autor: "Valérie Perrin" } },
    "Ao-mxnxl2paltn": { de: { autor: "SenLinYu, Helen Pandolfi, Laura Pohl, Sofia Soter, Ulisses Teixeira" }, para: { autor: "SenLinYu" } },
    "Ao-mxnxl2pawtk": { de: { autor: "Lynn Painter, Lígia Azevedo" }, para: { autor: "Lynn Painter" } },
    "Ao-mxnpwu0u20y": { de: { autor: "Sumiko Arai, Erika Tanaka" }, para: { autor: "Sumiko Arai" } },
    "Ao-mxnpwu0u8zy": { de: { autor: "Morgan Housel, Roberta Clapp, Bruno Fiuza" }, para: { autor: "Morgan Housel" } },
    "Ao-mxnpwu0up0d": { de: { autor: "Vliet, Elma Van" }, para: { autor: "Elma van Vliet" } },
    "Ao-mxnpwu0u1v5": { de: { autor: "Lynn Painter, Alessandra Esteche" }, para: { autor: "Lynn Painter" } },
    "Ao-mxnh4fsk9v6": { de: { autor: "Stephanie Garber, Vanessa Thiago" }, para: { autor: "Stephanie Garber" } },
    "Ao-mxnckls75wr": { de: { autor: "Dom Marcos Barbosa, Antoine de Saint-Exupéry" }, para: { autor: "Antoine de Saint-Exupéry" } },
    "To-mxt2hi9hrio": { de: { titulo: "Os irmão Karamázov: romance em quatro partes com epílogo" }, para: { titulo: "Os irmãos Karamázov" } },
    "Go-mxt2hi9hrio": { de: { genero: "Romance" }, para: { genero: "Clássicos" } },
    "o-mxt5uyvvgyr": { de: { capaUrl: '' }, para: { capaUrl: 'https://http2.mlstatic.com/D_NQ_NP_751479-MLU74094520876_012024-F.jpg', capaAproximada: false } },
    "o-mxt5rwt6tjy": { de: { capaUrl: '' }, para: { capaUrl: 'https://http2.mlstatic.com/D_NQ_NP_649514-MLA112165617970_062026-F.jpg', capaAproximada: false } },
    'To-mxt5rwt6tjy': { de: { titulo: 'É isto um homem?: Nova edição' }, para: { titulo: 'É isto um homem?' } },
    'Ao-mxt5rwt6tjy': { de: { autor: 'Primo Levi, Luigi Del Re.' }, para: { autor: 'Primo Levi' } },
    'Ao-mxt5uyvvgyr': { de: { autor: 'Rick Riordan, Ricardo Gouveia' }, para: { autor: 'Rick Riordan' } },
    "To-mxqd6xjorhu": { de: { titulo: "O Homem Mais Rico da Babilônia: Fantástico..." }, para: { titulo: "O Homem Mais Rico da Babilônia" } },
    "Ao-mxq80lz4hi9": { de: { autor: "Aleksei Tolstói, Junior Caramez, Yuri Martins" }, para: { autor: "Aleksei Tolstói" } },
    'Go-mxt2jbo3ede': { de: { genero: 'HQs e mangás' }, para: { genero: 'Clássicos' } },
    'Go-mxt2htfymx6': { de: { genero: 'HQs e mangás' }, para: { genero: 'Clássicos' } },
    'o-mxt2h4l253t': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/8235363-L.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/jane-eyre-penguin.jpg', capaAproximada: false } },
    'To-mxq80lz384q': { de: { titulo: 'São Bernando' }, para: { titulo: 'São Bernardo' } },
    'o-mxrn3orcowb': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/15156101-L.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/quincas-borba-principis.jpg', capaAproximada: false } },
    'o-mxrn3orc0b8': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/15200524-L.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/revolucao-dos-bichos-principis.jpg', capaAproximada: false } },
    'o-mxq8mxcla4r': { de: { capaUrl: 'https://covers.openlibrary.org/b/id/15167064-L.jpg' }, para: { capaUrl: 'https://colecionadordelivros.com.br/img/capas/mito-da-caverna-principis.jpg', capaAproximada: false } },
    'Go-mxq8mxcla4r': { de: { genero: 'Clássicos' }, para: { genero: 'Política, filosofia e sociedade' } },
    'Go-mxnxtzkmj4h': { de: { genero: 'Clássicos' }, para: { genero: 'Política, filosofia e sociedade' } },
    'Go-mxqdqprgz1g': { de: { genero: 'Clássicos' }, para: { genero: 'Suspense' } },
    'Go-mxqdqprhg4j': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Suspense' } },
    'Go-mxqdqprhssi': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Suspense' } },
    'Go-mxqd6xjn1p5': { de: { genero: 'Clássicos' }, para: { genero: 'Terror' } },
    'Go-mxq6d6fj7qo': { de: { genero: 'Clássicos' }, para: { genero: 'Terror' } },
    'Go-mxq6d6fjkdr': { de: { genero: 'Clássicos' }, para: { genero: 'Ficção científica' } },
    'Go-mxq8mxcky4g': { de: { genero: 'Clássicos' }, para: { genero: 'Ficção científica' } },
    'Go-mxowe4jgl1b': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Ficção científica' } },
    'Go-mxq80lz4hi9': { de: { genero: 'Clássicos' }, para: { genero: 'Infantojuvenil' } },
    'Go-mxqd6xjo1gv': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Infantojuvenil' } },
    'Go-mxq7e5emqaz': { de: { genero: 'Clássicos' }, para: { genero: 'Fantasia' } },
    'Go-mxq5q0l8y3c': { de: { genero: 'Autoajuda' }, para: { genero: 'Fantasia' } },
    'Go-mxq8mxcliwt': { de: { genero: 'Política, filosofia e sociedade' }, para: { genero: 'Fantasia' } },
    'Go-mxq8mxcl0ms': { de: { genero: 'Ficção científica' }, para: { genero: 'Fantasia' } },
    'Go-mxnh4fsk9v6': { de: { genero: 'Romance' }, para: { genero: 'Fantasia' } },
    'Go-mxq6d6fjg5l': { de: { genero: 'Clássicos' }, para: { genero: 'Romance' } },
    'Go-mxq5q0l82np': { de: { genero: 'Infantojuvenil' }, para: { genero: 'Romance' } },
    'Go-mxq8mxcl741': { de: { genero: 'Clássicos' }, para: { genero: 'História' } },
    'Go-mxqd6xjorhu': { de: { genero: 'Autoajuda' }, para: { genero: 'Negócios e economia' } },
    'Go-mxq63hfvqsu': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Política, filosofia e sociedade' } },
    'Go-mxnxve1mi67': { de: { genero: 'Ficção científica' }, para: { genero: 'Literatura e ficção' } },
    'Go-mxq5q0l8muo': { de: { genero: 'Religião e espiritualidade' }, para: { genero: 'Literatura e ficção' } },
    'Go-mxnpy52tbot': { de: { genero: 'Romance' }, para: { genero: 'Literatura e ficção' } },
    'Go-mxnxtzkm8gm': { de: { genero: 'Romance' }, para: { genero: 'Literatura e ficção' } },
    'Go-mxqd6xjoryu': { de: { genero: 'Infantojuvenil' }, para: { genero: 'Clássicos' } },
    'Go-mxq80lz43xb': { de: { genero: 'Religião e espiritualidade' }, para: { genero: 'Arte e fotografia' } },
    'Go-mxnpwu0u20y': { de: { genero: 'Romance' }, para: { genero: 'HQs e mangás' } },
    'Go-mxrn3orc8pk': { de: { genero: 'Estudos e idiomas' }, para: { genero: 'Fantasia' } },
    'Go-mxtkqt01a40': { de: { genero: 'Ficção científica' }, para: { genero: 'Fantasia' } },
    'Go-mxt5t7mqsi7': { de: { genero: 'Ficção científica' }, para: { genero: 'Fantasia' } },
    'Go-mxtksfhw8ws': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Fantasia' } },
    'Go-mxtks2kdyy9': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Ficção científica' } },
    'Go-mxrqtqltk3y': { de: { genero: 'História' }, para: { genero: 'Literatura e ficção' } },
    'Go-mxrx931y6h9': { de: { genero: 'História' }, para: { genero: 'Biografias' } },
    'Go-mxrn3orcrzk': { de: { genero: 'Suspense' }, para: { genero: 'Clássicos' } },
    'Go-mxt2i9bwf8s': { de: { genero: 'Terror' }, para: { genero: 'Clássicos' } },
    'Go-mxt2fsik1qt': { de: { genero: 'Infantojuvenil' }, para: { genero: 'Clássicos' } },
    'Go-mxrx7ey9izi': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Suspense' } },
    'Go-mxrx51addke': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Suspense' } },
    'Go-mxrqv004sle': { de: { genero: 'Literatura e ficção' }, para: { genero: 'Suspense' } },
    'o-mxnxtzkmj4h': { de: { autor: 'Editora Garnier' }, para: { autor: 'Nicolau Maquiavel', titulo: 'O Príncipe de Maquiavel - Edição Luxo' } },
    'o-mxnh4fsk75k': { de: { autor: 'Editora Garnier' }, para: { autor: 'Sun Tzu' } },
    'o-mxngv6uhzm5': { de: { autor: 'Garnier Editora' }, para: { autor: 'Fiódor Dostoiévski' } },
    'o-mxowe4jg19w': [{ de: { autor: 'Editora Garnier' }, para: { autor: 'Santo Agostinho' } },
      { de: { capaUrl: "https://http2.mlstatic.com/D_NQ_NP_2X_821507-MLA113422448101_062026-F.webp" }, para: { capaUrl: "https://colecionadordelivros.com.br/img/capas/confissoes-santo-agostinho-garnier.jpg", capaAproximada: false } }],
    'o-mxowe4jgosb': { de: { capaUrl: "https://http2.mlstatic.com/D_NQ_NP_2X_798913-MLA118815402075_102026-F.webp" }, para: { capaUrl: '', capaAproximada: false, semCapa: true } },
    'o-mxngv6uhzm5': { de: { capaUrl: "https://covers.openlibrary.org/b/id/15116477-L.jpg" }, para: { capaUrl: "https://colecionadordelivros.com.br/img/capas/noites-brancas-garnier.jpg", capaAproximada: false } },
    'o-mxq64ihjjx6': { de: { autor: '[author not identified]' }, para: { autor: 'Djamila Ribeiro' } },
    'o-mxq7e5emqaz': [{ de: { edicao: '' }, para: { edicao: 'Edição de luxo' } },
      { de: { capaUrl: "https://http2.mlstatic.com/D_NQ_NP_2X_916686-MLA112270906606_062026-F.webp" }, para: { capaUrl: "https://colecionadordelivros.com.br/img/capas/narnia-leao-feiticeira-harpercollins.jpg", capaAproximada: false } }],
    'o-mxq8mxclks0': { de: { capaUrl: 'https://http2.mlstatic.com/D_NQ_NP_2X_831165-MLA114284719235_072026-F.webp' }, para: { capaUrl: 'https://covers.openlibrary.org/b/isbn/9788595083660-L.jpg' } },
    'o-mxnxve1maux': { de: { titulo: 'FORMAÇÃO ECONÔMICA DO BRASIL' }, para: { titulo: 'Formação Econômica do Brasil' } },
    'o-mxnxtzkmfxi': { de: { titulo: 'A ULTIMA CARTA' }, para: { titulo: 'A Última Carta' } }
  };
  function aplicarCorrecoes(lista) {
    var mudou = false;
    var r = lista.map(function (o) {
      var n = o;
      [].concat(CORRECOES[o.id] || [], CORRECOES['G' + o.id] || [], CORRECOES['T' + o.id] || [], CORRECOES['A' + o.id] || [], CORRECOES['C' + o.id] || []).forEach(function (c) {
        if (Object.keys(c.de).every(function (k) { return n[k] === c.de[k]; })) n = Object.assign({}, n, c.para);
      });
      if (n.link && C.ehLinkDeImagem(n.link)) { n = Object.assign({}, n, { link: '' }); }
      var la = C.limparAutor(n.autor, n.editora);
      if (la && la !== n.autor) { n = Object.assign({}, n, { autor: la }); }   // tira a editora que veio junto do autor
      if (C.semCaixaAlta(n.autor) !== n.autor) n = Object.assign({}, n, { autor: C.semCaixaAlta(n.autor) });
      var se = C.separarEdicao(n.titulo, n.edicao, n.autor);                      // "Edição de luxo" no título vira selo
      if (se.titulo !== n.titulo || se.edicao !== (n.edicao || '')) { n = Object.assign({}, n, { titulo: se.titulo, edicao: se.edicao }); }
      if (n !== o) mudou = true;
      return n;
    });
    return { lista: r, mudou: mudou };
  }

  /* livros excluídos neste painel: não voltam quando juntamos com o que está publicado */
  var KEY_APAGADOS = 'cdh_apagados_v1';
  function lerApagados() { try { return JSON.parse(localStorage.getItem(KEY_APAGADOS) || '{}'); } catch (e) { return {}; } }
  function marcarApagados(ids) {
    var a = lerApagados(), agora = Date.now();
    ids.forEach(function (id) { a[id] = agora; });
    Object.keys(a).forEach(function (id) { if (agora - a[id] > 90 * 86400000) delete a[id]; });   // guarda 90 dias
    try { localStorage.setItem(KEY_APAGADOS, JSON.stringify(a)); } catch (e) {}
  }
  /* livros publicados por OUTRO painel (o do PC × o online) que este rascunho ainda não tem */
  function faltandoDoPublicado(local, remoto) {
    var ids = {}, apagados = lerApagados();
    local.forEach(function (o) { ids[o.id] = 1; });
    return remoto.filter(function (o) { return o && o.id && !ids[o.id] && !apagados[o.id]; });
  }

  /* ---------- sincronização entre painéis (PC × online × celular) ----------
     "base" = a versão publicada que este painel conhece. Ao juntar com o que está no site, vale campo a campo:
     o que foi mudado AQUI desde a base ganha; o resto vem do publicado. Assim um painel aberto há horas
     não desfaz a capa (ou o preço) que você trocou em outro painel. */
  var KEY_BASE = 'cdh_base_publicada_v1';
  function lerBase() { try { var b = JSON.parse(localStorage.getItem(KEY_BASE) || 'null'); return Array.isArray(b) ? b : null; } catch (e) { return null; } }
  function guardarBase(lista) { try { localStorage.setItem(KEY_BASE, JSON.stringify(lista)); } catch (e) {} }
  function mesmoValor(a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); }
  function mesclar3(base, local, remoto) {
    if (!base) return mesclarAuto(local, remoto);
    var B = {}, R = {}, L = {}, apagados = lerApagados();
    base.forEach(function (o) { if (o && o.id) B[o.id] = o; });
    remoto.forEach(function (o) { if (o && o.id) R[o.id] = o; });
    local.forEach(function (o) { L[o.id] = o; });
    var novosDeFora = remoto.filter(function (r) { return r && r.id && !L[r.id] && !B[r.id] && !apagados[r.id]; });
    var daqui = [];
    local.forEach(function (l) {
      var b = B[l.id], r = R[l.id];
      if (!r) {
        if (b && mesmoValor(l, b)) return;      // outro painel apagou e aqui ninguém mexeu: sai também
        daqui.push(l); return;                  // novo daqui (ou editado aqui): fica
      }
      if (!b) { daqui.push(l); return; }
      var n = {}, chaves = {};
      [l, r, b].forEach(function (o) { Object.keys(o).forEach(function (k) { chaves[k] = 1; }); });
      Object.keys(chaves).forEach(function (k) {
        var v = mesmoValor(l[k], b[k]) ? r[k] : l[k];
        if (v !== undefined) n[k] = v;
      });
      daqui.push(n);
    });
    return novosDeFora.concat(daqui);
  }
  var ultimaSinc = 0;
  /* traz para este painel o que foi publicado por outro (lê direto do GitHub quando há token: é o mais novo) */
  function sincronizar() {
    if (C.getOrigem() === 'exemplo' || publicando) return Promise.resolve(false);
    var gh = lerGh();
    var ler = gh.token && !validarGh(gh, true)
      ? ghLer(gh, 'data/ofertas.json').then(function (rem) { return rem ? JSON.parse(rem.texto) : null; })
      : fetch('data/ofertas.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; });
    return ler.then(function (pub) {
      if (!Array.isArray(pub) || publicando) return false;
      ultimaSinc = Date.now();
      var base = lerBase(), antes = JSON.stringify(ofertas), novo;
      if (base) novo = mesclar3(base, ofertas, pub);
      else if (!temPendente()) {
        // primeira vez com a sincronização: sem nada pendente aqui, o publicado é a versão certa
        novo = pub.slice();
      } else novo = mesclarAuto(ofertas, pub);
      guardarBase(pub);
      if (JSON.stringify(novo) === antes) return false;
      var qtdNovos = novo.length - ofertas.length;
      ofertas = novo;
      var corr = aplicarCorrecoes(ofertas); if (corr.mudou) ofertas = corr.lista;
      if (mesmoValor(ofertas, pub)) marcarPendente(false);
      salvarSemMarcar(); if (listaCaca) desenharLista();
      mostrar($('msg-lista'), 'Painel atualizado com o que está publicado' + (qtdNovos > 0 ? ' (' + qtdNovos + ' livro(s) novos de outro painel)' : '') + '.');
      return true;
    }).catch(function () { return false; });
  }
  // aba que ficou aberta: ao voltar para ela, pega o que mudou em outro painel
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && Date.now() - ultimaSinc > 60000) sincronizar();
  });

  function mesclarAuto(local, remoto) {
    var mapa = {};
    remoto.forEach(function (o) { mapa[o.id] = o; });
    var faltando = faltandoDoPublicado(local, remoto);   // nunca apaga do site o que outro painel publicou
    return faltando.concat(local.map(function (o) {
      var r = mapa[o.id];
      if (r && !o.capaUrl && !o.semCapa && r.capaUrl) {   // capa preenchida pela automação (catálogo do Mercado Livre)
        o = Object.assign({}, o, { capaUrl: r.capaUrl, capaAproximada: !!r.capaAproximada });
      }
      if (r && r.monitorar && o.monitorar && new Date(r.atualizadoEm) > new Date(o.atualizadoEm)) {
        return Object.assign({}, o, {
          precoAtual: r.precoAtual, precoCapa: r.precoCapa, menorPreco: r.menorPreco,
          atualizadoEm: r.atualizadoEm, expirado: !!r.expirado
        });
      }
      return o;
    }));
  }

  function validarGh(gh, exigirToken) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(gh.repo)) return 'Informe o repositório no formato usuario/nome.';
    if (exigirToken && !gh.token) return 'Informe o token de acesso do GitHub.';
    return '';
  }

  function configParaPublicar() {
    var c = C.getConfig();
    var saida = {};
    Object.keys(C.configPadrao()).forEach(function (k) { saida[k] = c[k] == null ? '' : c[k]; });
    saida.nomeSite = C.configPadrao().nomeSite;   // o nome do site vem do código (não do rascunho antigo)
    saida.githubRepo = $('gh-repo').value.trim();
    saida.githubBranch = $('gh-branch').value.trim() || 'main';
    return saida;
  }

  /* publica ofertas e configurações no GitHub; só grava o arquivo que mudou (evita commits e deploys à toa) */
  var publicando = false;
  function publicar(auto) {
    var corrPub = aplicarCorrecoes(ofertas);   // garante as correções conhecidas antes de enviar
    if (corrPub.mudou) { ofertas = corrPub.lista; C.saveOfertas(ofertas); }
    var gh = lerGh();
    var msg = $('msg-pub');
    var erro = validarGh(gh, true);
    if (!erro && ofertas.some(function (o) { return o.exemplo; })) erro = 'A lista tem livros de EXEMPLO (preços inventados). Apague-os antes de publicar.';
    var incompletas = ofertas.filter(function (o) { return !(o.titulo && o.genero && o.precoAtual > 0); });
    if (!erro && incompletas.length) erro = incompletas.length + ' oferta(s) sem título, gênero ou preço. Corrija antes de publicar.';
    if (erro) { mostrar(msg, (auto ? 'Publicação automática pausada: ' : '') + erro, auto ? 'fixo' : 'erro'); return Promise.resolve(false); }
    if (publicando) return Promise.resolve(false);
    publicando = true;
    var btn = $('btn-publicar');
    btn.disabled = true;
    mostrar(msg, auto ? 'Publicando automaticamente...' : 'Publicando...', 'fixo');
    var final, mudou = 0;
    return ghLer(gh, 'data/ofertas.json').then(function (rem) {
      var lista = ofertas;
      if (rem) { try { lista = mesclar3(lerBase(), ofertas, JSON.parse(rem.texto)); } catch (er) { /* arquivo remoto inválido: usa o local */ } }
      final = lista;
      var texto = JSON.stringify(lista, null, 2) + '\n';
      if (rem && rem.texto === texto) return null;
      mudou++;
      return ghEscrever(gh, 'data/ofertas.json', texto, rem ? rem.sha : null, 'Atualiza ofertas pelo painel (' + lista.length + ' livros)');
    }).then(function () {
      return ghLer(gh, 'data/config.json');
    }).then(function (rem) {
      /* parte do que já está publicado e sobrepõe só os campos preenchidos aqui (evita apagar valores por engano) */
      var base = {};
      if (rem) { try { base = JSON.parse(rem.texto) || {}; } catch (er) { base = {}; } }
      var local = configParaPublicar();
      var cfgFinal = Object.assign({}, base);
      Object.keys(local).forEach(function (k) { if (local[k] !== '' && local[k] != null) cfgFinal[k] = local[k]; });
      var texto = JSON.stringify(cfgFinal, null, 2) + '\n';
      if (rem && rem.texto === texto) return null;
      mudou++;
      return ghEscrever(gh, 'data/config.json', texto, rem ? rem.sha : null, 'Atualiza configurações pelo painel');
    }).then(function () {
      ofertas = final;
      guardarBase(final);
      ultimaSinc = Date.now();
      salvarSemMarcar();
      marcarPendente(false);
      C.saveConfig({ githubRepo: gh.repo, githubBranch: gh.branch });
      localStorage.setItem(KEY_TOKEN, gh.token);
      var hora = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      mostrar(msg, mudou
        ? (auto ? 'Publicado automaticamente às ' + hora + '.' : 'Publicado!') + ' O site é atualizado em 1 a 3 minutos. (' + final.length + ' ofertas)'
        : 'Nada mudou desde a última publicação: o site já está em dia (' + hora + ').', 'fixo');
      return true;
    }).catch(function (err) {
      mostrar(msg, (auto ? 'Publicação automática falhou: ' : '') + ((err && err.message) || 'Falha ao publicar.') + (auto ? ' Tento de novo em alguns minutos.' : ''), 'erro');
      return false;
    }).then(function (r) { btn.disabled = false; publicando = false; return r; });
  }

  $('form-gh').addEventListener('submit', function (e) { e.preventDefault(); publicar(false); });

  /* ---------- pedidos dos leitores (lidos do site publicado) ---------- */
  var KEY_PEDIDOS_OK = 'cdh_pedidos_ok_v1';
  function pedidosAtendidos() { try { return JSON.parse(localStorage.getItem(KEY_PEDIDOS_OK) || '{}'); } catch (e) { return {}; } }
  function carregarPedidos() {
    var msg = $('msg-pedidos'), tab = $('tab-pedidos');
    var dom = (C.getConfig().dominio || '').replace(/\/+$/, '');
    if (!dom) { mostrar(msg, 'Preencha o "Endereço do site" em Configurações para ver os pedidos.', 'fixo'); return; }
    mostrar(msg, 'Buscando pedidos...', 'fixo');
    fetch(dom + '/api/pedidos', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
      var ok = pedidosAtendidos();
      var lista = ((d && d.pedidos) || []).filter(function (p) { return !ok[C.semAcento(p.texto).toLowerCase()]; });
      var validas = ofertas.filter(function (x) { return !x.expirado && !x.exemplo; });
      lista.forEach(function (p) { p.precoErrado = /^\[pre[cç]o\]/i.test(p.texto); p.oferta = p.precoErrado ? null : C.ofertaParaPedido(p.texto, validas); });
      // os que já estão no site primeiro: é só postar
      lista.sort(function (a, b) { return (!!b.oferta - !!a.oferta) || b.vezes - a.vezes || b.ultimo - a.ultimo; });
      var achados = lista.filter(function (p) { return p.oferta; }).length;
      marcarAbaPedidos(achados);
      if (!lista.length) { tab.hidden = true; mostrar(msg, 'Nenhum pedido novo por enquanto.', 'fixo'); return; }
      if (achados) mostrar(msg, '📬 ' + achados + ' pedido(s) já estão no site! Clique em "Postar atendido" para copiar o aviso para os canais.', 'fixo');
      else msg.hidden = true;
      tab.hidden = false;
      $('tbody-pedidos').innerHTML = lista.map(function (p) {
        var o = p.oferta;
        if (p.precoErrado) return '<tr class="pedido-preco"><td>⚠️ <strong>Leitor avisou preço diferente:</strong> ' + esc(p.texto.replace(/^\[pre[cç]o\]\s*/i, '')) +
          '<br><small>Confira na loja (⚡ Conferência rápida ou ✏️ Editar).</small></td><td>' + p.vezes + '</td><td>' + esc(new Date(p.ultimo).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + '</td>' +
          '<td><button class="btn btn-claro" style="padding:6px 12px;font-size:.85rem" type="button" data-pedido="' + esc(p.texto) + '">Conferido ✓</button></td></tr>';
        return '<tr' + (o ? ' class="pedido-achado"' : '') + '><td>' + esc(p.texto) +
          (o ? '<br><small class="pedido-no-site">✓ Já está no site: ' + esc(o.titulo) + ' · ' + C.brl(o.precoAtual) + '</small>' : '') + '</td>' +
          '<td>' + p.vezes + '</td><td>' + esc(new Date(p.ultimo).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })) + '</td>' +
          '<td><button class="btn ' + (o ? '' : 'btn-claro') + '" style="padding:6px 12px;font-size:.85rem" type="button" data-pedido="' + esc(p.texto) + '" title="Marca como atendido e copia o post para os canais">' + (o ? 'Postar atendido ✓' : 'Atendido ✓') + '</button></td></tr>';
      }).join('');
    }).catch(function () { mostrar(msg, 'Não consegui buscar os pedidos agora (o site está no ar?).', 'erro'); });
  }
  $('btn-pedidos').addEventListener('click', carregarPedidos);
  function marcarAbaPedidos(n) {
    var a = document.querySelector('.abas-admin a[href="#sec-pedidos"]');
    if (a) a.innerHTML = 'Pedidos dos leitores' + (n ? ' <span class="aba-aviso">' + n + ' ✓</span>' : '');
  }

  /* ---------- Lista de caça: livros populares (data/lista-garimpo.json) ----------
     Cada livro: abrir na Amazon, colar o link + preço e salvar (o resto é buscado sozinho pelo ISBN),
     ou marcar "não está em oferta" (vai para o fim da fila e volta depois). */
  var listaCaca = null;
  var CHAVE_OLHADOS = 'cdh_caca_olhados_v1';
  function lerOlhados() { try { return JSON.parse(localStorage.getItem(CHAVE_OLHADOS) || '{}'); } catch (e) { return {}; } }
  function marcarOlhado(k) { var o = lerOlhados(); o[k] = Date.now(); try { localStorage.setItem(CHAVE_OLHADOS, JSON.stringify(o)); } catch (e) {} }
  function chaveLivro(t) { return C.semAcento(String(t || '')).replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  // palavras que contam para comparar títulos: sem artigos e sem o "s" do plural ("irmão" = "irmãos")
  function palavrasLivro(t) {
    return chaveLivro(t).split(' ').filter(function (w) { return w.length > 2 && !/^(os|as|uma|um|dos|das|del|the|and)$/.test(w); })
      .map(function (w) { return w.replace(/s$/, ''); });
  }
  function ofertaDoLivro(l) {
    var k = chaveLivro(l.titulo), pk = palavrasLivro(l.titulo);
    var partesL = String(l.titulo || '').split(/[:–-]/).map(chaveLivro).filter(function (x) { return x.length >= 8; });
    return ofertas.filter(function (o) {
      var t = chaveLivro(o.titulo);
      if (t === k || t.indexOf(k + ' ') === 0) return true;
      var autorBate = palavrasLivro(l.autor).some(function (w) { return w.length > 3 && palavrasLivro(o.autor).indexOf(w) !== -1; });
      // partes do título ("O senhor dos anéis: a sociedade do anel" × "A sociedade do anel"; "To Kill a Mockingbird: O sol é para todos")
      var partesO = String(o.titulo || '').split(/[:–-]/).map(chaveLivro);
      if (partesO.some(function (t2) { return t2 === k || t2.indexOf(k + ' ') === 0; })) return true;
      if (autorBate && partesO.some(function (t2) { return t2.length >= 8 && partesL.indexOf(t2) !== -1; })) return true;
      // o título cadastrado é o fim do título da lista ("Percy Jackson e o ladrão de raios" × "O ladrão de raios")
      if (autorBate && t.length >= 10 && (k.slice(-t.length - 1) === ' ' + t)) return true;
      // as palavras batem, mesmo com erro de plural ("Os irmão Karamázov"), e o autor também
      if (!pk.length || !autorBate) return false;
      var po = palavrasLivro(partesO[0]);
      return po.length === pk.length && pk.every(function (w) { return po.indexOf(w) !== -1; });
    })[0] || null;
  }
  function haQuanto(ms) {
    var d = Math.floor((Date.now() - ms) / 86400000);
    return d <= 0 ? 'hoje' : d === 1 ? 'ontem' : 'há ' + d + ' dias';
  }
  function carregarLista() {
    fetch('data/lista-garimpo.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) { listaCaca = d && d.livros || []; desenharLista(); })
      .catch(function () { mostrar($('msg-garimpo'), 'Não consegui abrir a lista.', 'erro'); });
  }
  function desenharLista() {
    if (!listaCaca) return;
    var q = chaveLivro($('gar-busca').value), ocultar = $('gar-ocultar').checked, olhados = lerOlhados(), noSite = 0;
    var itens = listaCaca.map(function (l, n) { var o = ofertaDoLivro(l); if (o) noSite++; return { l: l, n: n, o: o, olhado: olhados[chaveLivro(l.titulo)] || 0 }; })
      .filter(function (x) { return !(ocultar && x.o) && (!q || chaveLivro(x.l.titulo + ' ' + x.l.autor).indexOf(q) !== -1); })
      // nunca olhados primeiro (na ordem da lista); depois os olhados há mais tempo; os que já estão no site por último
      .sort(function (a, b) { return (!!a.o - !!b.o) || (a.olhado - b.olhado) || (a.n - b.n); });
    mostrar($('msg-garimpo'), listaCaca.length + ' livros na lista · ' + noSite + ' já no site · mostrando ' + itens.length);
    $('lista-garimpo').innerHTML = itens.map(function (x) {
      var busca = (x.l.titulo + ' ' + x.l.autor).replace(/[()*]/g, ' ');
      var amz = 'https://www.amazon.com.br/s?k=' + encodeURIComponent(busca) + '&i=stripbooks';
      var ml = 'https://lista.mercadolivre.com.br/livros-revistas-comics/' + encodeURIComponent(C.semAcento(busca).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
      return '<div class="gar-item gar-caca' + (x.o ? ' gar-nosite' : '') + '" data-n="' + x.n + '">' +
        '<div class="gar-info"><strong>' + esc(x.l.titulo) + '</strong><small>' + esc(x.l.autor) +
        (x.olhado ? ' · <span class="gar-olhado">olhado ' + haQuanto(x.olhado) + '</span>' : '') + '</small>' +
        (x.o ? '<span class="gar-preco"><span class="gar-tag">já no site</span> ' + C.brl(x.o.precoAtual) + ' · ' + esc(x.o.loja) + '</span>' : '') + '</div>' +
        '<div class="gar-acoes"><a class="btn btn-claro" href="' + esc(amz) + '" target="_blank" rel="noopener">Amazon</a>' +
        '<a class="btn btn-claro" href="' + esc(ml) + '" target="_blank" rel="noopener">ML</a></div>' +
        '<form class="gar-form" data-n="' + x.n + '">' +
          '<input name="link" type="url" placeholder="cole o link do livro (Amazon ou ML)" autocomplete="off" required>' +
          '<input name="preco" type="text" inputmode="decimal" placeholder="preço" autocomplete="off" required>' +
          '<input name="de" type="text" inputmode="decimal" placeholder="de (opcional)" autocomplete="off">' +
          '<button class="btn" type="submit">' + (x.o ? 'Atualizar' : 'Salvar') + '</button>' +
          '<button class="btn btn-claro gar-nao" type="button" title="Olhei e não está barato: vai para o fim da fila">Não está em oferta</button>' +
          '<span class="gar-msg" aria-live="polite"></span>' +
        '</form></div>';
    }).join('') || '<p class="dica">Nada para mostrar.</p>';
  }

  // cadastra a partir do link + preço; busca título, autor, editora, capa e gênero pelo ISBN (ASIN numérico = ISBN-10)
  function salvarDaCaca(l, link, preco, de, msg) {
    var u; try { u = new URL(link); } catch (e) { msg('Esse link não parece válido.', 'erro'); return Promise.resolve(false); }
    var host = u.hostname.replace(/^www\./, '');
    if (/^amzn\.|a\.co$/.test(host)) { msg('Esse é um link curto. Abra o livro e copie o endereço completo da barra (amazon.com.br/...).', 'erro'); return Promise.resolve(false); }
    var loja = /amazon\./.test(host) ? 'Amazon' : /mercadoli(v|b)re|^meli\.la$/.test(host) ? 'Mercado Livre' : /shopee/.test(host) ? 'Shopee' : '';
    if (!loja) { msg('Cole o link da Amazon, do Mercado Livre ou da Shopee.', 'erro'); return Promise.resolve(false); }
    var asin = loja === 'Amazon' ? C.extrairAsin(link) : '';
    if (loja === 'Amazon' && !asin) { msg('Não achei o código do produto nesse link. Abra o livro (não a busca) e copie o endereço.', 'erro'); return Promise.resolve(false); }
    var idLoja = '';
    if (loja === 'Mercado Livre') { var m = link.match(/\/p\/(MLB\d+)/i) || link.match(/(MLB-?\d{6,})/i); idLoja = m ? m[1].toUpperCase().replace('-', '') : ''; }
    var isbn = /^\d{9}[\dX]$/.test(asin) ? C.isbn10Para13(asin) : '';
    msg('Buscando os dados do livro…');
    return (isbn ? consultarIsbn(isbn).catch(function () { return null; }) : Promise.resolve(null)).then(function (d) {
      var aviso = '';
      if (d && d.titulo) {
        var a = chaveLivro(d.titulo).split(' ').filter(function (w) { return w.length > 3; }), b = chaveLivro(l.titulo);
        if (a.length && !a.some(function (w) { return b.indexOf(w) !== -1; })) aviso = ' ⚠ O link é de “' + d.titulo + '”, não de “' + l.titulo + '”: confira.';
      }
      var existente = ofertas.find(function (o) {
        return o.loja === loja && ((asin && (o.asin === asin || C.extrairAsin(o.link) === asin)) || (isbn && o.isbn === isbn) || (idLoja && String(o.idLoja || '').toUpperCase() === idLoja));
      });
      var agora = new Date().toISOString();
      if (existente) {
        existente.precoAtual = preco;
        if (de > preco) existente.precoCapa = de;
        existente.menorPreco = existente.menorPreco ? Math.min(existente.menorPreco, preco) : preco;
        existente.atualizadoEm = agora; existente.expirado = false; existente.link = link;
        persistir(); marcarOlhado(chaveLivro(l.titulo));
        msg('Já estava no site (' + existente.titulo + '): preço atualizado ✓' + aviso);
        return true;
      }
      var titulo = (d && d.titulo) || l.titulo, autor = C.limparAutor ? C.limparAutor((d && d.autor) || l.autor, d && d.editora) : ((d && d.autor) || l.autor);
      if (!autor) autor = l.autor;
      var sep = C.separarEdicao(titulo, (d && d.edicao) || '', autor);
      var editora = (d && d.editora) || '';
      var genero = (d && d.genero) || '';
      if (genero === 'HQs e mangás') { try { genero = C.mapearGenero(['comics'], sep.titulo, autor, editora); } catch (e) {} }
      try { var f = C.generoForte(sep.titulo, autor, editora); if (f && (f.genero !== 'Clássicos' || !genero)) genero = f.genero; } catch (e) {}
      if (!genero) { try { genero = C.mapearGenero([], sep.titulo, autor, editora); } catch (e) {} }
      if (!genero) genero = 'Literatura e ficção';
      ofertas.unshift({
        id: novoId(), titulo: sep.titulo, edicao: sep.edicao, autor: autor, editora: editora,
        genero: genero, isbn: isbn, asin: asin, idLoja: idLoja,
        precoCapa: de > preco ? de : ((d && d.precoCapa) || 0), precoAtual: preco, menorPreco: preco,
        loja: loja, link: link, capaUrl: (d && d.capaUrl) || '', capaAproximada: !!(d && d.capaUrl && d.capaAproximada),
        atualizadoEm: agora, destaque: false, preVenda: '', monitorar: false
      });
      persistir(); procurarCapas(true); marcarOlhado(chaveLivro(l.titulo));
      msg(d ? 'Salvo ✓ ' + sep.titulo + (sep.edicao ? ' (' + sep.edicao + ')' : '') + ' · ' + genero + (d.avisoMl ? ' · capa sem ML: ' + d.avisoMl : (d.produtoMl ? ' · capa do ML' : '')) + aviso : 'Salvo ✓ com os dados da lista (não achei o ISBN desse link; confira autor e capa depois em Ofertas cadastradas).');
      return true;
    });
  }

  $('lista-garimpo').addEventListener('submit', function (e) {
    var f = e.target.closest('.gar-form'); if (!f) return;
    e.preventDefault();
    var l = listaCaca[+f.getAttribute('data-n')];
    var preco = numero(f.elements.preco.value), de = numero(f.elements.de.value);
    var span = f.querySelector('.gar-msg');
    var msg = function (t, tipo) { span.textContent = t; span.className = 'gar-msg' + (tipo === 'erro' ? ' erro' : ''); };
    if (!(preco > 0)) { msg('Digite o preço.', 'erro'); f.elements.preco.focus(); return; }
    var btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    salvarDaCaca(l, f.elements.link.value.trim(), preco, de, msg).then(function (ok) {
      btn.disabled = false;
      if (ok) { Array.prototype.forEach.call(f.querySelectorAll('input, button'), function (el) { el.disabled = true; }); f.closest('.gar-item').classList.add('gar-feito'); }
    });
  });
  $('lista-garimpo').addEventListener('click', function (e) {
    var b = e.target.closest('.gar-nao'); if (!b) return;
    var l = listaCaca[+b.closest('.gar-form').getAttribute('data-n')];
    marcarOlhado(chaveLivro(l.titulo));
    desenharLista();
  });
  $('gar-busca').addEventListener('input', desenharLista);
  $('gar-ocultar').addEventListener('change', desenharLista);
  document.querySelectorAll('.abas-admin a[href="#sec-garimpo"]').forEach(function (a) { a.addEventListener('click', function () { if (!listaCaca) carregarLista(); }); });
  if (location.hash === '#sec-garimpo') setTimeout(carregarLista, 300);

  /* "Atendido": se o livro já está cadastrado, copia um post "Pedido atendido!" para os canais */
  function textoPedidoAtendido(pedido, o) {
    var cfg = C.getConfig();
    var dominio = (cfg.dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '');
    var d = C.pct(o), l = [];
    l.push('📬 *Pedido atendido!*');
    l.push('Vocês pediram “' + pedido + '” e chegou:');
    l.push('');
    l.push('📚 *' + o.titulo + '*' + (o.autor ? ' — ' + o.autor : ''));
    if (o.precoCapa > o.precoAtual) l.push('De ~' + C.brl(o.precoCapa) + '~ por *' + C.brl(o.precoAtual) + '* (-' + d + '%)');
    else l.push('Por *' + C.brl(o.precoAtual) + '*');
    l.push('🛒 ' + o.loja);
    l.push('');
    l.push('👉 ' + dominio + '/livro?id=' + encodeURIComponent(o.id));
    l.push('');
    l.push('Quer outro livro? Peça no site 😉');
    return l.join('\n');
  }
  $('tbody-pedidos').addEventListener('click', function (e) {
    var b = e.target.closest('[data-pedido]'); if (!b) return;
    var pedido = b.getAttribute('data-pedido');
    var o = C.ofertaParaPedido(pedido, ofertas.filter(function (x) { return !x.expirado && !x.exemplo; }));
    var concluir = function () {
      var ok = pedidosAtendidos(); ok[C.semAcento(pedido).toLowerCase()] = 1;
      localStorage.setItem(KEY_PEDIDOS_OK, JSON.stringify(ok));
      b.closest('tr').remove();
    };
    if (!o) {
      if (!confirm('Não achei “' + pedido + '” nas ofertas cadastradas. Marcar como atendido mesmo assim (sem post)?')) return;
      concluir(); mostrar($('msg-pedidos') || $('msg-lista'), 'Pedido marcado como atendido.');
      return;
    }
    var texto = textoPedidoAtendido(pedido, o);
    var fim = function () {
      concluir();
      mostrar($('msg-pedidos') || $('msg-lista'), 'Post “Pedido atendido” de “' + o.titulo + '” copiado. Cole no canal do WhatsApp e do Telegram. Quem pediu pelo site também verá um aviso no aparelho quando voltar.');
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(fim, function () { window.prompt('Copie o post:', texto); fim(); });
    else { window.prompt('Copie o post:', texto); fim(); }
  });
  carregarPedidos();

  /* ---------- publicação automática ---------- */
  function autoLigado() { return localStorage.getItem(KEY_AUTOPUB) !== '0'; }
  function temPendente() { return localStorage.getItem(KEY_PENDENTE) === '1'; }
  function marcarPendente(v) {
    if (v) localStorage.setItem(KEY_PENDENTE, '1'); else localStorage.removeItem(KEY_PENDENTE);
    if (v) agendarAuto();
  }
  function agendarAuto() {
    clearTimeout(timerAuto);
    if (!autoLigado()) return;
    timerAuto = setTimeout(tentarAuto, ESPERA_AUTO_MS);
  }
  function tentarAuto() {
    if (!autoLigado() || !temPendente()) return;
    if (publicando || buscandoCapas) { clearTimeout(timerAuto); timerAuto = setTimeout(tentarAuto, 30000); return; }   // ocupado: tenta daqui a pouco
    if (!lerGh().token) return;   // sem token: só publica pelo botão
    publicar(true);
  }
  $('gh-auto').checked = autoLigado();
  $('gh-auto').addEventListener('change', function () {
    localStorage.setItem(KEY_AUTOPUB, this.checked ? '1' : '0');
    if (this.checked && temPendente()) agendarAuto();
  });
  setInterval(tentarAuto, VERIFICA_AUTO_MS);
  if (temPendente()) agendarAuto();

  $('btn-puxar').addEventListener('click', function () {
    var gh = lerGh();
    var erro = validarGh(gh, false);
    var msg = $('msg-pub');
    if (erro) { mostrar(msg, erro, 'erro'); return; }
    mostrar(msg, 'Buscando...', 'fixo');
    Promise.all([ghLer(gh, 'data/ofertas.json'), ghLer(gh, 'data/config.json')]).then(function (res) {
      if (!res[0]) { mostrar(msg, 'Ainda não há data/ofertas.json neste repositório.', 'erro'); return; }
      if (!confirm('Substituir o rascunho local pelos dados publicados no GitHub?')) { msg.hidden = true; return; }
      var lista = JSON.parse(res[0].texto);
      ofertas = Array.isArray(lista) ? lista : [];
      salvarSemMarcar();
      marcarPendente(false);
      if (res[1]) {
        var cfg = JSON.parse(res[1].texto);
        delete cfg.githubRepo; delete cfg.githubBranch;
        C.saveConfig(cfg);
        preencherConfig();
        $('gh-repo').value = gh.repo; $('gh-branch').value = gh.branch;
      }
      mostrar(msg, ofertas.length + ' ofertas carregadas do GitHub.');
    }).catch(function (err) { mostrar(msg, (err && err.message) || 'Falha ao buscar.', 'erro'); });
  });

  $('btn-baixar').addEventListener('click', function () {
    baixar('ofertas.json', JSON.stringify(ofertas, null, 2) + '\n');
    setTimeout(function () { baixar('config.json', JSON.stringify(configParaPublicar(), null, 2) + '\n'); }, 400);
    mostrar($('msg-pub'), 'Dois arquivos baixados. Coloque-os na pasta data/ do projeto, substituindo os antigos, e envie ao GitHub.');
  });

  $('btn-descartar').addEventListener('click', function () {
    if (!confirm('Descartar o rascunho local e voltar a mostrar os dados publicados?')) return;
    C.resetOfertas();
    localStorage.removeItem('cdh_config_v1');
    marcarPendente(false);
    location.reload();
  });


  /* ---------- 📣 Posts do dia: as melhores ofertas para Story e para o canal do WhatsApp ---------- */
  var KEY_POSTADOS = 'cdh_posts_usados_v1';
  var postsDia = [];
  function lerPostados() { try { return JSON.parse(localStorage.getItem(KEY_POSTADOS) || '{}'); } catch (e) { return {}; } }
  function candidatosPosts() {
    var usados = lerPostados(), agora = Date.now();
    return ofertas.filter(function (o) {
      return !o.exemplo && !o.expirado && !o.preVenda && !C.ofertaParada(o) && horasDesde(o.atualizadoEm) <= 72 && C.pct(o) >= 25 &&
        !(usados[o.id] && agora - usados[o.id] < 3 * 86400000);    // não repete o que foi postado nos últimos 3 dias
    }).map(function (o) {
      var nota = C.pct(o) + (C.menorEm30(o, estatisticas) ? 12 : 0) + (o.capaUrl && !o.capaAproximada ? 4 : -8) + (horasDesde(o.atualizadoEm) < 24 ? 3 : 0);
      return { o: o, nota: nota };
    }).sort(function (a, b) { return b.nota - a.nota; }).map(function (x) { return x.o; });
  }
  function montarPostsDia() {
    var c = candidatosPosts();
    // no máximo 2 do mesmo gênero, para variar
    var por = {}; postsDia = [];
    c.forEach(function (o) { if (postsDia.length < 5 && (por[o.genero] || 0) < 2) { postsDia.push(o); por[o.genero] = (por[o.genero] || 0) + 1; } });
    c.forEach(function (o) { if (postsDia.length < 5 && postsDia.indexOf(o) === -1) postsDia.push(o); });
    desenharPostsDia();
  }
  function linkLivro(o) { return (C.getConfig().dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '') + '/livro?id=' + encodeURIComponent(o.id); }
  function textoWhatsAppDia(l) {
    var hoje = new Date().toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    var t = ['📚 *' + l.length + ' ofertas de livro de hoje* (' + hoje + ')', ''];
    var NUM = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣'];
    l.forEach(function (o, i) {
      var d = C.pct(o);
      t.push(NUM[i] + (d >= 50 ? ' 🔥' : '') + ' *' + o.titulo + '*' + (o.autor ? ' — ' + o.autor : '') + (o.edicao ? ' _(' + o.edicao + ')_' : ''));
      t.push((o.precoCapa > o.precoAtual ? 'De ~' + C.brl(o.precoCapa) + '~ por *' + C.brl(o.precoAtual) + '* (-' + d + '%)' : 'Por *' + C.brl(o.precoAtual) + '*') +
        (C.menorEm30(o, estatisticas) ? ' · menor preço em 30 dias' : ''));
      t.push('👉 ' + linkLivro(o));
      t.push('');
    });
    t.push('_Preços conferidos nas últimas horas; podem mudar na loja._');
    t.push('Mais ofertas: ' + (C.getConfig().dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, ''));
    return t.join('\n');
  }
  function desenharPostsDia() {
    var box = $('posts-lista');
    if (!postsDia.length) {
      box.innerHTML = '<p class="dica">Nenhuma oferta boa para postar agora (precisa de 25% ou mais de desconto e preço conferido nas últimas 72 horas). Faça uma ⚡ Conferência rápida e volte aqui.</p>';
      $('posts-wa').value = ''; $('posts-acoes').hidden = true; return;
    }
    $('posts-acoes').hidden = false;
    box.innerHTML = postsDia.map(function (o, i) {
      var d = C.pct(o);
      return '<div class="post-item"><span class="post-n">' + (i + 1) + '</span>' +
        (o.capaUrl ? '<img src="' + esc(o.capaUrl) + '" alt="" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">' : '<span class="post-sem"></span>') +
        '<div class="post-info"><strong>' + esc(o.titulo) + '</strong><small>' + esc(o.autor) + '</small>' +
        '<span><b>' + C.brl(o.precoAtual) + '</b> <em>-' + d + '%</em>' + (C.menorEm30(o, estatisticas) ? ' <span class="gar-tag">menor preço em 30 dias</span>' : '') + '</span></div>' +
        '<div class="post-acoes"><button class="btn btn-claro btn-peq" type="button" data-post="arte" data-i="' + i + '">🖼️ Arte</button>' +
        '<button class="btn btn-claro btn-peq" type="button" data-post="link" data-i="' + i + '">🔗 Copiar link</button>' +
        '<button class="btn btn-claro btn-peq" type="button" data-post="trocar" data-i="' + i + '" title="Trocar por outra oferta">↻ Trocar</button></div></div>';
    }).join('');
    $('posts-wa').value = textoWhatsAppDia(postsDia);
  }
  function copiarTexto(t, botao, okMsg) {
    var feito = function () { if (botao) { var a = botao.textContent; botao.textContent = '✓ Copiado'; setTimeout(function () { botao.textContent = a; }, 1600); } if (okMsg) mostrar($('msg-posts'), okMsg); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(feito, function () { window.prompt('Copie:', t); });
    else window.prompt('Copie:', t);
  }
  $('posts-lista').addEventListener('click', async function (e) {
    var b = e.target.closest('[data-post]'); if (!b) return;
    var i = +b.getAttribute('data-i'), o = postsDia[i], acao = b.getAttribute('data-post');
    if (acao === 'link') copiarTexto(linkLivro(o), b, 'Link de "' + o.titulo + '" copiado: no Story, use o adesivo "Link" e cole.');
    else if (acao === 'trocar') {
      var proximo = candidatosPosts().filter(function (x) { return postsDia.indexOf(x) === -1; })[0];
      if (!proximo) { mostrar($('msg-posts'), 'Não há outra oferta boa para trocar agora.', 'erro'); return; }
      postsDia[i] = proximo; desenharPostsDia();
    } else if (acao === 'arte') {
      var antes = b.textContent; b.textContent = 'Gerando…'; b.disabled = true;
      try { var r = await desenharStory(o); baixarBlob(r.blob, nomeArte(o, i + 1)); } catch (er) { mostrar($('msg-posts'), 'Não consegui gerar a arte: ' + er.message, 'erro'); }
      b.textContent = antes; b.disabled = false;
    }
  });
  $('btn-posts-artes').addEventListener('click', async function () {
    var b = this, antes = b.textContent; b.disabled = true;
    try {
      for (var i = 0; i < postsDia.length; i++) {
        b.textContent = 'Gerando ' + (i + 1) + ' de ' + postsDia.length + '…';
        var r = await desenharStory(postsDia[i]);
        baixarBlob(r.blob, nomeArte(postsDia[i], i + 1));
        await new Promise(function (ok) { setTimeout(ok, 700); });   // o navegador aceita melhor downloads espaçados
      }
      mostrar($('msg-posts'), postsDia.length + ' artes baixadas (01, 02, 03…). Poste nessa ordem e use "Copiar link" de cada uma no adesivo de link. Se o navegador perguntar, permita baixar vários arquivos.');
    } catch (e) { mostrar($('msg-posts'), 'Não consegui gerar as artes: ' + e.message, 'erro'); }
    b.textContent = antes; b.disabled = false;
  });
  $('btn-posts-wa').addEventListener('click', function () { copiarTexto($('posts-wa').value, this, 'Post do dia copiado. Cole no canal do WhatsApp.'); });
  $('btn-posts-feito').addEventListener('click', function () {
    var u = lerPostados(), agora = Date.now();
    postsDia.forEach(function (o) { u[o.id] = agora; });
    Object.keys(u).forEach(function (id) { if (agora - u[id] > 30 * 86400000) delete u[id]; });
    try { localStorage.setItem(KEY_POSTADOS, JSON.stringify(u)); } catch (e) {}
    mostrar($('msg-posts'), 'Anotado! Essas ' + postsDia.length + ' ofertas não voltam aqui pelos próximos 3 dias.');
    montarPostsDia();
  });
  $('btn-posts-novo').addEventListener('click', montarPostsDia);
  document.querySelectorAll('.abas-admin a[href="#sec-posts"]').forEach(function (a) { a.addEventListener('click', function () { if (!postsDia.length) montarPostsDia(); }); });

  /* ---------- capas para revisar: sem capa, de outra edição, repetidas ou com cara de foto 3D / fundo branco ---------- */
  var KEY_CAPAS_CHECK = 'cdh_capas_check_v1';
  var capasErro = {};   // erro de carregamento só vale nesta visita (pode ser instabilidade)
  var capasCheck = (function () { try { return JSON.parse(localStorage.getItem(KEY_CAPAS_CHECK) || '{}'); } catch (e) { return {}; } })();
  function capaParaRevisar(o) {
    if (o.exemplo || o.expirado) return '';
    if (!o.capaUrl) return o.semCapa ? '' : 'sem capa';
    if (o.capaAproximada) return 'outra edição?';
    if (ofertas.some(function (x) { return x !== o && x.capaUrl === o.capaUrl && x.titulo !== o.titulo; })) return 'repetida';
    if (/media-amazon\.com/.test(o.capaUrl)) return 'imagem da Amazon';
    if (capasCheck[o.capaUrl] === 'borda') return 'faixas brancas';
    if (capasErro[o.capaUrl]) return 'não carrega';
    return '';
  }
  // olha a imagem pequena: faixas brancas dos dois lados (ou em cima e embaixo) que deixam a imagem
  // quadrada ou larga demais = foto de produto com fundo branco, não a capa recortada
  function analisarCapa(url) {
    return new Promise(function (ok) {
      var dom = (C.getConfig().dominio || 'https://colecionadordelivros.com.br').replace(/\/$/, '');
      var img = new Image(); img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer';
      img.onload = function () {
        try {
          var w = 40, h = Math.max(20, Math.round(40 * img.naturalHeight / img.naturalWidth));
          var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
          var ctx = cv.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
          var px = ctx.getImageData(0, 0, w, h).data;
          var claro = function (x, y) { var i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2]; return Math.min(r, g, b) > 228 && Math.max(r, g, b) - Math.min(r, g, b) < 18; };
          var coluna = function (x) { var n = 0; for (var y = 0; y < h; y++) if (claro(x, y)) n++; return n / h; };
          var linha = function (y) { var n = 0; for (var x = 0; x < w; x++) if (claro(x, y)) n++; return n / w; };
          var prop = img.naturalWidth / img.naturalHeight;
          var lados = coluna(1) >= 0.9 && coluna(w - 2) >= 0.9, topoBase = linha(1) >= 0.9 && linha(h - 2) >= 0.9;
          ok((lados && prop > 0.78) || (topoBase && prop < 0.58) ? 'borda' : 'ok');
        } catch (e) { ok(''); }
      };
      img.onerror = function () { ok('erro'); };
      img.src = /^https?:/.test(url) ? dom + '/capa?u=' + encodeURIComponent(url) : url;
    });
  }
  async function verificarCapas() {
    var urls = ofertas.filter(function (o) { return o.capaUrl && !(o.capaUrl in capasCheck) && !/media-amazon\.com/.test(o.capaUrl) && !o.expirado && !o.exemplo; }).map(function (o) { return o.capaUrl; });
    urls = urls.filter(function (u, i) { return urls.indexOf(u) === i; }).slice(0, 60);
    for (var i = 0; i < urls.length; i++) {
      var r = await analisarCapa(urls[i]);
      if (r === 'erro') capasErro[urls[i]] = 1;
      else if (r) capasCheck[urls[i]] = r;
    }
    // muitas falhas de uma vez = sem internet ou site fora do ar, não capas quebradas
    var nErro = urls.filter(function (u) { return capasErro[u]; }).length;
    if (nErro > Math.max(3, urls.length * 0.3)) capasErro = {};
    var chaves = Object.keys(capasCheck);
    if (chaves.length > 800) chaves.slice(0, chaves.length - 800).forEach(function (k) { delete capasCheck[k]; });
    try { localStorage.setItem(KEY_CAPAS_CHECK, JSON.stringify(capasCheck)); } catch (e) {}
    if (urls.length) renderLista();
  }

  /* ---------- início ---------- */
  C.ready({ admin: true }).then(function () {
    ofertas = C.getOrigem() === 'exemplo' ? [] : C.getOfertas().slice();
    var corr = aplicarCorrecoes(ofertas);
    if (corr.mudou) { ofertas = corr.lista; C.saveOfertas(ofertas); }
    $('gh-token').value = localStorage.getItem(KEY_TOKEN) || '';
    $('c-google').value = localStorage.getItem(KEY_GOOGLE) || '';
    preencherConfig();
    renderStatus();
    renderLista();
    renderLote();
    // primeiro pega o que está publicado (outro painel pode ter mudado algo); depois as rotinas de capas
    sincronizar().then(function () {
      procurarCapas(true);
      setTimeout(function () { if ((C.getConfig().dominio || '')) carregarPedidos(); verificarCapas(); }, 1500);
    });
  });

  window.CDHAdmin = { mesclarAuto: mesclarAuto, mesclar3: mesclar3, mapearGenero: mapearGenero, b64ParaTexto: b64ParaTexto, textoParaB64: textoParaB64 };
})();
