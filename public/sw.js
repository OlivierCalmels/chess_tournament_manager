/*
 * Service worker « hors ligne » : réseau d'abord, cache en secours.
 *
 * - Avec du réseau : chaque fichier est redemandé au serveur (le cache HTTP du
 *   navigateur est contourné), donc la page est toujours à jour, et une copie
 *   est gardée sur l'appareil.
 * - Sans réseau (ou s'il ne répond pas en 6 s) : la dernière copie est servie.
 *
 * Rien à mettre à jour ici quand le contenu du site change.
 * Activé par hors-ligne.js.
 */
const SITE = new URL('./', self.location).href;
// Tous les sites de oliviercalmels.github.io partagent le même stockage :
// le nom du cache contient l'adresse du site, et on ne touche jamais aux autres.
const CACHE = 'hors-ligne:' + new URL(SITE).pathname;
const ANCIENS_CACHES = [];
const ATTENTE_MAX = 6000;

// Vrai si l'adresse appartient à ce site. Le site racine ne s'occupe que de ses propres
// fichiers, pas des autres sites rangés en dessous (/recettes/, /names/…).
function duSite(adresse) {
  if (!adresse.startsWith(SITE)) return false;
  return new URL(SITE).pathname !== '/' || /^\/([^/]*\.[^/]*)?$/.test(new URL(adresse).pathname);
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(garder(SITE).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const nom of ANCIENS_CACHES) await caches.delete(nom);
    await self.clients.claim();
  })());
});

// La page envoie la liste de ce qu'elle utilise, pour que tout soit gardé dès la première visite.
self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'garder') return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // « rafraichir » : redemandé à chaque visite ; « adresses » : seulement si absent.
    const rafraichir = new Set(e.data.rafraichir);
    const file = [...new Set([...rafraichir, ...e.data.adresses])].filter((u) => /^https?:/.test(u));
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (file.length) {
        const u = file.shift();
        if (rafraichir.has(u) || !(await cache.match(cle(u)))) await garder(u).catch(() => {});
      }
    }));
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !/^https?:/.test(req.url)) return;
  if (req.headers.has('range') || req.headers.has('authorization')) return;
  // Un autre site du même domaine : il s'occupe de lui-même.
  const memeOrigine = new URL(req.url).origin === self.location.origin;
  if (memeOrigine && !duSite(req.url)) return;

  const reseau = fetch(memeOrigine ? new Request(req, { cache: 'no-cache' }) : req).then(async (rep) => {
    if (rep.ok || rep.type === 'opaque') await ranger(req.url, rep.clone()).catch(() => {});
    return rep;
  });
  e.waitUntil(reseau.catch(() => {}));
  e.respondWith(repondre(req, reseau));
});

async function repondre(req, reseau) {
  let minuteur;
  const delai = new Promise((ok) => { minuteur = setTimeout(ok, ATTENTE_MAX, null); });
  try {
    const rep = await Promise.race([reseau, delai]);
    if (rep) return rep;
    return (await copie(req)) || (await reseau);
  } catch (err) {
    const gardee = await copie(req);
    if (gardee) return gardee;
    if (req.mode === 'navigate') return pageAbsente();
    throw err;
  } finally {
    clearTimeout(minuteur);
  }
}

async function copie(req) {
  const cache = await caches.open(CACHE);
  const exacte = await cache.match(cle(req.url));
  if (exacte) return exacte;
  if (req.mode !== 'navigate') return undefined;
  // Adresse interne d'une application à page unique : la page d'accueil sait l'afficher.
  return /\.[a-z0-9]+$/i.test(new URL(req.url).pathname) ? undefined : cache.match(SITE);
}

// Même clé pour « / » et « /index.html », sans #, et sans les paramètres anti-cache (?t=1765900000000).
// Les paramètres d'une page du site (?q=…) ne changent pas le fichier servi.
function cle(adresse) {
  const u = new URL(adresse);
  u.hash = '';
  if (duSite(u.href)) u.search = '';
  else for (const [nom, v] of [...u.searchParams]) if (/^\d{10,13}$/.test(v)) u.searchParams.delete(nom);
  u.pathname = u.pathname.replace(/\/index\.html$/, '/');
  return u.href;
}

async function garder(adresse) {
  let rep;
  if (duSite(adresse)) rep = await fetch(adresse, { cache: 'no-cache' });
  else {
    try { rep = await fetch(adresse, { credentials: 'omit' }); }
    catch (_) { rep = await fetch(adresse, { mode: 'no-cors' }); }
  }
  if (rep.ok || rep.type === 'opaque') await ranger(adresse, rep);
}

async function ranger(adresse, rep) {
  // Une réponse issue d'une redirection serait refusée pour une navigation : on garde une copie neutre.
  if (rep.redirected) rep = new Response(await rep.blob(), { status: rep.status, headers: rep.headers });
  const cache = await caches.open(CACHE);
  await cache.put(cle(adresse), rep);
}

function pageAbsente() {
  return new Response(`<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hors ligne</title><body style="font:17px/1.5 system-ui,sans-serif;padding:40px 20px;text-align:center;color:#222;background:#fff">
<p>Pas de réseau, et cette page n'a pas encore été ouverte sur cet appareil.</p>
<p><a href="${SITE}">Retour à l'accueil</a></p></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
