/**
 * Cache des tuiles de la carte OpenStreetMap (18 décembre), écrit en JavaScript de page : il vit
 * dans la WebView, à côté de Leaflet (`leafletHtml.ts`).
 *
 * Pourquoi pas le cache HTTP de la WebView : les serveurs d'OpenStreetMap livrent souvent une tuile
 * déjà plus vieille que sa propre durée de vie (`age` au-delà de `max-age`), que la WebView
 * redemande donc à chaque ouverture -- constaté sur émulateur, 7 tuiles retéléchargées sur un seul
 * lancement. Ce cache est en outre rangé dans le dossier `cache/` de l'app, qu'Android vide dès que
 * la mémoire manque (les téléphones d'entrée de gamme). Celui-ci garde les tuiles dans l'IndexedDB
 * de la WebView, que le système ne vide pas, pour une durée choisie par l'app (la politique
 * d'usage des tuiles OpenStreetMap demande de les garder au moins 7 jours) et un nombre de tuiles
 * plafonné. Sans réseau, une tuile expirée s'affiche plutôt qu'un trou.
 *
 * Deux fonctions de page, sans dépendance :
 * - `babanaTileLoader(store, fetch, now, maxAgeMs, maxTiles)` : la règle (testée seule, sous Node) ;
 * - `babanaIdbStore(indexedDB)` : le magasin réel. S'il ne s'ouvre pas, chaque lecture échoue et
 *   la tuile part sur le réseau, comme avant. `clear()` le vide (« Vider le cache de la carte »,
 *   Paramètres, 20 décembre).
 */
export function tileCacheScript(): string {
  return `
function babanaTileLoader(store, fetchImpl, now, maxAgeMs, maxTiles) {
  var TRIM_EVERY = 50;
  var writes = 0;
  function download(url) {
    return fetchImpl(url).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status);
      return response.blob();
    });
  }
  function keep(url, blob) {
    store.put(url, blob, now()).then(function () {
      writes += 1;
      if (writes % TRIM_EVERY === 1) return store.trim(maxTiles);
    }).catch(function () {});
  }
  return function load(url) {
    return store.get(url).catch(function () { return undefined; }).then(function (entry) {
      if (entry && now() - entry.savedAt < maxAgeMs) return entry.blob;
      return download(url).then(function (blob) {
        keep(url, blob);
        return blob;
      }, function (error) {
        if (entry) return entry.blob;
        throw error;
      });
    });
  };
}

function babanaIdbStore(idb) {
  var opened = new Promise(function (resolve, reject) {
    var request = idb.open('babana-tiles', 1);
    request.onupgradeneeded = function () {
      request.result.createObjectStore('tiles', { keyPath: 'url' }).createIndex('savedAt', 'savedAt');
    };
    request.onsuccess = function () { resolve(request.result); };
    request.onerror = function () { reject(request.error); };
  });
  function run(mode, work) {
    return opened.then(function (db) {
      return new Promise(function (resolve, reject) {
        var transaction = db.transaction('tiles', mode);
        var result;
        transaction.oncomplete = function () { resolve(result); };
        transaction.onerror = transaction.onabort = function () { reject(transaction.error); };
        work(transaction.objectStore('tiles'), function (value) { result = value; });
      });
    });
  }
  return {
    get: function (url) {
      return run('readonly', function (tiles, done) {
        var request = tiles.get(url);
        request.onsuccess = function () { done(request.result); };
      });
    },
    put: function (url, blob, savedAt) {
      return run('readwrite', function (tiles) { tiles.put({ url: url, blob: blob, savedAt: savedAt }); });
    },
    clear: function () {
      return run('readwrite', function (tiles) { tiles.clear(); });
    },
    // Les plus anciennement gardées partent d'abord.
    trim: function (maxTiles) {
      return run('readwrite', function (tiles) {
        var counted = tiles.count();
        counted.onsuccess = function () {
          var excess = counted.result - maxTiles;
          if (excess <= 0) return;
          tiles.index('savedAt').openCursor().onsuccess = function (event) {
            var cursor = event.target.result;
            if (!cursor || excess <= 0) return;
            cursor.delete();
            excess -= 1;
            cursor.continue();
          };
        };
      });
    }
  };
}
`;
}
