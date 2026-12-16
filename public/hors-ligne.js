// Active le mode hors ligne (voir sw.js) et lui donne la liste des fichiers à garder :
// - ceux que la page vient de charger ;
// - ceux de l'attribut data-garder de la balise <script> (pages, données) : remis à jour à chaque visite ;
// - ceux de window.HORS_LIGNE (photos…) : téléchargés une seule fois.
// Les adresses sont relatives au site.
(function () {
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  var balise = document.currentScript;
  var site = new URL('./', balise.src).href;
  var aRafraichir = (balise.dataset.garder || '').split(/\s+/).filter(Boolean).map(absolue);
  navigator.serviceWorker.register(new URL('sw.js', site).href, { scope: site }).catch(function () {});

  function absolue(a) { return new URL(a, site).href; }
  function envoyer(rafraichir) {
    var adresses = [location.href.split('#')[0]]
      .concat((window.HORS_LIGNE || []).map(absolue))
      .concat(performance.getEntriesByType('resource').filter(function (r) {
        return r.initiatorType !== 'beacon' && r.initiatorType !== 'iframe';
      }).map(function (r) { return r.name; }));
    navigator.serviceWorker.ready.then(function (r) {
      if (r.active) r.active.postMessage({ type: 'garder', adresses: adresses, rafraichir: rafraichir });
    });
  }
  // Une fois la page affichée, puis une seconde fois pour ce qu'elle charge plus tard.
  setTimeout(envoyer, 2500, aRafraichir);
  setTimeout(envoyer, 10000, []);
})();
