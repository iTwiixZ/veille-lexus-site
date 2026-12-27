// Service worker Veille GS — réseau d'abord pour data.json et index.html (repli cache),
// cache-first pour la coquille ; les photos externes ne sont jamais mises en cache.
const VERSION = "veille-gs-v3";
const COQUILLE = ["./", "./index.html", "./data.json", "./manifest.webmanifest", "./icone.svg"];
const DELAI_RESEAU_MS = 8000;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(COQUILLE))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((cles) => Promise.all(cles.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function avecDelai(promesse, ms) {
  return new Promise((resolve, reject) => {
    const minuteur = setTimeout(() => reject(new Error("delai reseau depasse")), ms);
    promesse.then(
      (v) => { clearTimeout(minuteur); resolve(v); },
      (e) => { clearTimeout(minuteur); reject(e); }
    );
  });
}

async function reseauPuisCache(request, repli) {
  const cache = await caches.open(VERSION);
  try {
    const reponse = await avecDelai(fetch(request), DELAI_RESEAU_MS);
    if (!reponse || !reponse.ok) throw new Error("reponse non ok : " + (reponse ? reponse.status : "?"));
    await cache.put(request, reponse.clone()).catch(() => {});
    return reponse;
  } catch (e) {
    const enCache = await cache.match(request, { ignoreSearch: true });
    if (enCache) return enCache;
    if (repli === "index") {
      const index = await cache.match("./index.html");
      if (index) return index;
    }
    if (repli === "json") {
      return new Response(JSON.stringify({ erreur: "hors ligne : data.json indisponible", cartes: [], disparues: [], sources: [] }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" }
      });
    }
    return new Response("hors ligne", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}

self.addEventListener("fetch", (event) => {
  const requete = event.request;
  if (requete.method !== "GET") return;
  const url = new URL(requete.url);
  if (url.origin !== self.location.origin) return; // photos / sites externes : jamais dans le cache du service worker

  const fichier = (url.pathname.split("/").pop() || "index.html").toLowerCase();
  if (requete.mode === "navigate" || fichier === "index.html" || fichier === "") {
    event.respondWith(reseauPuisCache(requete, "index"));
    return;
  }
  if (fichier === "data.json") {
    event.respondWith(reseauPuisCache(requete, "json"));
    return;
  }
  event.respondWith(
    caches.match(requete, { ignoreSearch: true }).then((enCache) => enCache || fetch(requete).then((reponse) => {
      if (reponse && reponse.ok) {
        const copie = reponse.clone();
        caches.open(VERSION).then((cache) => cache.put(requete, copie));
      }
      return reponse;
    }))
  );
});
