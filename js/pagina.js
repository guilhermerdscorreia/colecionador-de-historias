/* Páginas de texto: cabeçalho, rodapé e dados de configuração dinâmicos */
(function () {
  'use strict';
  var C = window.CDH;
  C.renderHeader(document.getElementById('site-header'));
  C.renderFooter(document.getElementById('site-footer'));
  C.ready().then(function () {
    C.aplicarConfigNoDOM();
    C.marcarBotoes();
  });
})();
