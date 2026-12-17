/* Idioma ES/EN para manual, privacidad y términos. Comparte la preferencia con la portada. */
(function () {
  var KEY = 'athena-lang', lang = 'es';
  try { var s = localStorage.getItem(KEY); if (s === 'es' || s === 'en') lang = s; } catch (e) {}
  function apply() {
    document.documentElement.lang = lang;
    var t = document.body.getAttribute('data-title-' + lang); if (t) document.title = t;
    Array.prototype.forEach.call(document.querySelectorAll('.lang button'), function (b) {
      b.setAttribute('aria-pressed', String(b.getAttribute('data-set') === lang));
    });
  }
  Array.prototype.forEach.call(document.querySelectorAll('.lang button'), function (b) {
    b.addEventListener('click', function () {
      lang = b.getAttribute('data-set');
      try { localStorage.setItem(KEY, lang); } catch (e) {}
      apply();
    });
  });
  apply();
})();
