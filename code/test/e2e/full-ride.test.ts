// L10-01 -- scénarios de bout en bout, contre l'environnement complet démarré par `make up`
// (Odoo, service temps réel, Redis, PostgreSQL). Le filet qui protège les chemins qui
// TRAVERSENT plusieurs composants -- le jeton entre Odoo et le temps réel, l'état de course entre
// Redis et PostgreSQL, l'URL signée entre le conteneur et le navigateur : c'est là que ce projet a
// trouvé ses défauts les plus coûteux, toujours sur le chemin, jamais dans une pièce isolée.
//
// Les apps mobiles ne sont pas pilotées (spécification) : chaque étape appelle le VRAI contrat
// HTTP (`@babana/api-client`, comme test/http-contract) ou le VRAI WebSocket (comme
// test/concurrency) -- jamais un raccourci RPC pour une transition qu'un vrai client
// déclencherait. Les seuls appels RPC directs (`execute()`) servent à PRÉPARER un fixture
// (approbation de dossier, paramètre de solde minimum) ou à LIRE un état pour vérification -- jamais à
// écrire une transition de course à la place de l'API.
//
// Écart documenté (amoa/questions/L10-01.md), à lire avant de modifier ce fichier : deux points
// du critère d'acceptation ne sont PAS vérifiables tels quels aujourd'hui --
//   - « journal d'audit complet » (étape 9) : `babana.audit.log` (L8-09) n'existe pas encore
//     (`babana_ride_state.py::_babana_journalize` ne fait que journaliser dans les logs
//     applicatifs, son propre commentaire le dit : « point d'accroche unique pour L8-09 »).
//   - un bouton ou un paramètre « notifications désactivées » (L7-06) n'existe pas non plus --
//     le mécanisme qui répond au besoin RÉEL de L7-06 (« aucune notification n'est un canal
//     unique ») est `session.resync` (L3-11), déjà construit et déjà exercé par le test de
//     résilience (L3-14). Le scénario 5 ci-dessous exerce CE mécanisme réel, sans jamais
//     enregistrer de jeton d'appareil pour ses deux acteurs -- aucun canal de notification
//     n'existe alors pour eux, ce qui est la forme la plus honnête de « désactivées » que l'API
//     réelle permette de produire aujourd'hui.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { http } from '@babana/contracts';
import type WebSocket from 'ws';
import { approveDriver, execute, readRideState, signIn } from '../concurrency/helpers/odoo-session';
import { acceptProposalOverWs, bringDriverOnline, resync, sendPosition, waitForDriverVisible } from '../concurrency/helpers/realtime';
import { spotSequence, type LatLng } from '../concurrency/helpers/spots';
import {
  closeAllSockets,
  rejectProposalOverWs,
  setUpRideActors,
  trackRideAndAwaitPosition,
  uniqueSub,
  type HttpClient,
  type RideActors,
} from './helpers/actors';
import { DESTINATION, EN_ROUTE_POSITION, ORIGIN } from './fixtures/geo';

// Un point de prise en charge par scénario : la course part au chauffeur disponible le plus
// proche, dans le rayon réduit des tests (support/dispatch-radius.ts) -- le chauffeur du scénario,
// posé exactement dessus, jamais celui d'un scénario précédent resté en ligne.
const nextSpot = spotSequence(ORIGIN);

// Même raison que test/concurrency/ride-transitions.test.ts, before() : chaque scénario ci-dessous
// authentifie au moins un nouveau chauffeur (signIn(..., 'driver') crée une candidature), et ce
// fichier en crée plusieurs sur la même adresse IP source (L1-01, critère 10). Relevé pour la
// durée de ce fichier seulement -- paramétrable, jamais codé en dur (invariant 5).
before(async () => {
  await execute('ir.config_parameter', 'set_param', ['babana.driver_candidacy_rate_limit_max', '1000']);
});

after(() => {
  closeAllSockets();
});

async function quoteAndCreateRide(client: HttpClient, origin: LatLng): Promise<http.CreateRideResponse> {
  const quote = (await client.request('quote', { body: { origin, destination: DESTINATION } })) as http.QuoteResponse;
  return (await client.request('createRide', { body: { quoteId: quote.quoteId } })) as http.CreateRideResponse;
}

/** Le client commande : le serveur propose la course au chauffeur disponible le plus proche. */
async function dispatchRide(actors: RideActors, rideId: string): Promise<http.DispatchRideResponse> {
  return (await actors.client.request('dispatchRide', {
    pathParams: { id: rideId },
    body: {},
  })) as http.DispatchRideResponse;
}

/** Attend un message d'un type donné sur une connexion déjà ouverte -- jamais « la trame
 * suivante » (C-02). */
function waitForMessage(socket: WebSocket, type: string, timeoutMs = 10_000): Promise<{ payload: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error(`« ${type} » jamais reçu après ${timeoutMs}ms`));
    }, timeoutMs);
    function onMessage(data: WebSocket.RawData) {
      try {
        const message = JSON.parse(data.toString()) as { type?: string; payload: Record<string, unknown> };
        if (message.type !== type) return;
        clearTimeout(timer);
        socket.off('message', onMessage);
        resolve(message);
      } catch {
        // trame illisible : ignorée, comme le ferait un vrai client
      }
    }
    socket.on('message', onMessage);
  });
}

// --- Scénario nominal (L10-01, étapes 1 à 9) ----------------------------------------------------

test('scénario nominal -- boucle complète, encaissement espèces', { timeout: 120_000 }, async () => {
  // 1-2. Chauffeur créé, approuvé, moto affectée (approveDriver), en ligne (bringDriverOnline).
  const spot = nextSpot();
  const actors = await setUpRideActors('nominal', spot);

  // 3. Le client demande une estimation, crée la course.
  const ride = await quoteAndCreateRide(actors.client, spot);

  // 4. Le client commande : la course part au chauffeur disponible le plus proche.
  const proposed = await dispatchRide(actors, ride.id);
  assert.equal(proposed.state, 'proposed', `dispatch : ${JSON.stringify(proposed)}`);
  assert.equal(proposed.assignedDriverId, actors.driverPublicId, 'le plus proche : le chauffeur posé au point de prise en charge');
  assert.equal(await readRideState(ride.id), 'proposed');

  // 5. Le chauffeur accepte -- par le VRAI chemin temps réel (proposal.accept), jamais le canal
  // interne réservé au service temps réel lui-même.
  await acceptProposalOverWs(actors.driverSocket, ride.id);
  assert.equal(await readRideState(ride.id), 'assigned', 'acceptation par proposal.accept');

  // 6. Émission de positions, vérification du suivi côté client (ride.track / driver.position).
  sendPosition(actors.driverSocket, EN_ROUTE_POSITION);
  const tracked = await trackRideAndAwaitPosition(actors.clientSocket, ride.id);
  assert.equal(tracked.rideId, ride.id);
  assert.ok(Number.isFinite(tracked.position.latitude) && Number.isFinite(tracked.position.longitude));

  // 7. Démarrage puis fin de course.
  const started = (await actors.driverClient.request('startRide', { pathParams: { id: ride.id } })) as http.StartRideResponse;
  assert.equal(started.state, 'in_progress');
  const completed = (await actors.driverClient.request('completeRide', {
    pathParams: { id: ride.id },
    body: {},
  })) as http.CompleteRideResponse;
  assert.equal(completed.state, 'completed');

  // 8. Encaissement espèces.
  const settled = (await actors.driverClient.request('settleRide', {
    pathParams: { id: ride.id },
    body: { amountCollected: completed.amount },
  })) as http.SettleRideResponse;
  assert.equal(settled.state, 'settled');
  assert.equal(await readRideState(ride.id), 'settled');

  // 9. Vérification : facture générée, recette du jour du chauffeur incrémentée (29 novembre :
  // lue sur ses courses réglées -- l'encaisse à remettre a été retirée).
  // (« journal d'audit complet » n'est pas vérifiable aujourd'hui -- amoa/questions/L10-01.md.)
  const rideIds = await execute<number[]>('babana.ride', 'search', [[['public_id', '=', ride.id]]]);
  const [rideRecord] = await execute<{ invoice_id: [number, string] | false }[]>('babana.ride', 'read', [
    rideIds,
    ['invoice_id'],
  ]);
  assert.ok(rideRecord!.invoice_id, 'une facture (account.move) doit être liée à la course encaissée');

  const activity = (await actors.driverClient.request('driverActivity')) as http.DriverActivityResponse;
  const today = activity.day[activity.day.length - 1]!;
  assert.ok(
    today.collected >= completed.amount,
    `recette du jour attendue >= ${completed.amount}, obtenue ${today.collected}`,
  );
});

// --- Variante : refus, le suivant le plus proche est sollicité automatiquement ---------------------

test('variante -- refus puis proposition automatique au suivant, qui accepte', { timeout: 120_000 }, async () => {
  const spot = nextSpot();
  const actors = await setUpRideActors('refus-suivant', spot);
  // Un second chauffeur, à une quinzaine de mètres : dans le rayon, mais plus loin que le premier.
  const secondSession = await signIn(uniqueSub('refus-suivant-second'), 'driver');
  const { driverPublicId: secondDriverId } = await approveDriver(secondSession, 'refus-suivant-second');
  const secondSocket = await bringDriverOnline(secondSession.accessToken, {
    latitude: spot.latitude + 15 / 111_000,
    longitude: spot.longitude,
  });

  try {
    const ride = await quoteAndCreateRide(actors.client, spot);
    const firstProposal = await dispatchRide(actors, ride.id);
    assert.equal(firstProposal.assignedDriverId, actors.driverPublicId, 'le plus proche est sollicité en premier');

    await rejectProposalOverWs(actors.driverSocket, ride.id, 'itinéraire trop long (scénario L10-01)');
    // Le client ne rechoisit rien : le serveur propose de lui-même au suivant le plus proche.
    await waitForRideState(ride.id, 'proposed');
    const [rideRecord] = await execute<{ driver_id: [number, string] | false }[]>('babana.ride', 'search_read', [
      [['public_id', '=', ride.id]],
      ['driver_id'],
    ]);
    const [secondDriverRecord] = await execute<{ id: number }[]>('babana.driver', 'search_read', [
      [['public_id', '=', secondDriverId]],
      ['id'],
    ]);
    assert.ok(rideRecord!.driver_id, 'la course doit être proposée à un chauffeur');
    assert.equal((rideRecord!.driver_id as [number, string])[0], secondDriverRecord!.id, 'proposée au second chauffeur');

    await acceptProposalOverWs(secondSocket, ride.id);
    assert.equal(await readRideState(ride.id), 'assigned', 'acceptation par le second chauffeur');
  } finally {
    secondSocket.close();
  }
});

// --- Variante : refus, plus personne à proximité, « Réessayer » ----------------------------------

test('variante -- refus sans autre chauffeur, client prévenu, « Réessayer » puis acceptation', { timeout: 120_000 }, async () => {
  const spot = nextSpot();
  const actors = await setUpRideActors('refus-seul', spot);
  const ride = await quoteAndCreateRide(actors.client, spot);
  await dispatchRide(actors, ride.id);

  const unmatched = waitForMessage(actors.clientSocket, 'ride.unmatched');
  await rejectProposalOverWs(actors.driverSocket, ride.id, 'itinéraire trop long (scénario L10-01)');
  assert.equal((await unmatched).payload.rideId, ride.id, 'le client apprend qu’il n’y a plus personne');
  assert.equal(await readRideState(ride.id), 'rejected');

  // « Réessayer » : un nouveau tour, qui ne tient pas compte des refus du précédent -- le même
  // chauffeur, seul à portée et redevenu disponible, est de nouveau sollicité.
  await waitForDriverVisible(actors.clientSocket, actors.driverPublicId, spot);
  const retried = await dispatchRide(actors, ride.id);
  assert.equal(retried.state, 'proposed', `nouveau tour : ${JSON.stringify(retried)}`);

  await acceptProposalOverWs(actors.driverSocket, ride.id);
  assert.equal(await readRideState(ride.id), 'assigned', 'acceptation après « Réessayer »');
});

/** L'état d'une course, attendu jusqu'à `maxWaitMs` : le refus passe par la file persistante du
 * service temps réel vers Odoo (L3-12), quelques centaines de millisecondes. */
async function waitForRideState(rideId: string, expected: string, maxWaitMs = 10_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  let state = await readRideState(rideId);
  while (state !== expected && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    state = await readRideState(rideId);
  }
  assert.equal(state, expected);
}

// --- Variante : annulation par le client après affectation ---------------------------------------

test('variante -- annulation par le client après affectation', { timeout: 120_000 }, async () => {
  const spot = nextSpot();
  const actors = await setUpRideActors('annulation', spot);
  const ride = await quoteAndCreateRide(actors.client, spot);
  await dispatchRide(actors, ride.id);

  await acceptProposalOverWs(actors.driverSocket, ride.id);
  assert.equal(await readRideState(ride.id), 'assigned');

  const cancelled = (await actors.client.request('cancelRide', {
    pathParams: { id: ride.id },
    body: { reason: 'changement de plan (scénario L10-01)' },
  })) as http.CancelRideResponse;
  assert.equal(cancelled.state, 'cancelled');
  assert.equal(await readRideState(ride.id), 'cancelled');

  // Le chauffeur redevient disponible : sa réservation (D26) est relâchée par l'annulation, même
  // mécanisme que pour un refus -- la diffusion nearby.drivers périodique déjà en cours sur
  // clientSocket (toujours abonné) doit le remontrer sans nouvel abonnement.
  await waitForDriverVisible(actors.clientSocket, actors.driverPublicId, spot);
});

// --- Variante : solde prépayé -- commission, solde épuisé, recharge validée à l'agence ----------
//
// 29 novembre : le plafond d'encaisse et la remise de caisse (D8) ont été retirés au profit du
// solde seul. Ce scénario prend leur place dans la boucle de bout en bout (L10-01) : la course
// débite la commission, un solde sous le minimum refuse le passage en ligne, une recharge demandée
// depuis l'app puis validée au back-office le rend possible.

test(
  "variante -- commission débitée, solde épuisé, puis recharge validée à l'agence",
  { timeout: 120_000 },
  async () => {
    const spot = nextSpot();
    const actors = await setUpRideActors('solde', spot);
    const originalMinimum = await execute<string>('ir.config_parameter', 'get_param', ['babana.wallet_min_balance', '0']);

    try {
      const before = (await actors.driverClient.request('driverWallet')) as http.DriverWalletResponse;
      const ride = await quoteAndCreateRide(actors.client, spot);
      await dispatchRide(actors, ride.id);
      await acceptProposalOverWs(actors.driverSocket, ride.id);
      await actors.driverClient.request('startRide', { pathParams: { id: ride.id } });
      const completed = (await actors.driverClient.request('completeRide', {
        pathParams: { id: ride.id },
        body: {},
      })) as http.CompleteRideResponse;
      const settled = (await actors.driverClient.request('settleRide', {
        pathParams: { id: ride.id },
        body: { amountCollected: completed.amount },
      })) as http.SettleRideResponse;
      assert.equal(settled.state, 'settled');

      // La commission de la course est un débit du solde, rattaché à la course.
      const after = (await actors.driverClient.request('driverWallet')) as http.DriverWalletResponse;
      const commission = after.movements.find((m) => m.type === 'commission' && m.rideId === ride.id);
      assert.ok(commission, 'la fin de course débite la commission sur le solde');
      assert.equal(after.balance, before.balance + commission!.amount);

      // Un minimum au-dessus du solde (paramétrable, invariant 5) : le passage en ligne est refusé.
      await actors.driverClient.request('setAvailability', { body: { online: false } });
      await execute('ir.config_parameter', 'set_param', ['babana.wallet_min_balance', String(after.balance + 1000)]);
      await assert.rejects(
        actors.driverClient.request('setAvailability', { body: { online: true } }),
        (error: { code?: string }) => error.code === 'INSUFFICIENT_BALANCE',
      );

      // Le chauffeur demande une recharge depuis l'app ; l'agence la valide avec le reçu.
      const requested = (await actors.driverClient.request('createWalletRequest', {
        body: { type: 'topup', amount: 5000 },
      })) as http.DriverWalletResponse;
      const request = requested.requests.find((r) => r.state === 'pending' && r.type === 'topup');
      assert.ok(request, 'la demande est en attente');
      const wizardId = await execute<number>('babana.driver.wallet.request.wizard', 'create', [
        { request_id: request!.id, decision: 'complete', reference: 'E2E-RECU' },
      ]);
      await execute('babana.driver.wallet.request.wizard', 'action_confirm', [[wizardId]]);

      const credited = (await actors.driverClient.request('driverWallet')) as http.DriverWalletResponse;
      assert.equal(credited.balance, after.balance + 5000);
      assert.equal(credited.blocked, false);
      const online = (await actors.driverClient.request('setAvailability', { body: { online: true } })) as http.SetAvailabilityResponse;
      assert.equal(online.online, true);
    } finally {
      await execute('ir.config_parameter', 'set_param', ['babana.wallet_min_balance', originalMinimum]);
    }
  },
);

// --- Variante : notifications entièrement désactivées (L7-06) ------------------------------------
// Voir l'écart en tête de fichier et amoa/questions/L10-01.md : aucun jeton d'appareil n'est
// jamais enregistré pour ces deux acteurs (aucun canal de notification n'existe alors pour eux),
// et le mécanisme réel de récupération d'état (`session.resync`, L3-11 -- déjà exercé par le test
// de résilience L3-14) est exercé explicitement après une reconnexion, pour prouver que l'état de
// la course reste retrouvable sans qu'aucune notification n'ait jamais dû être livrée.

test('variante -- notifications entièrement désactivées : la boucle reste réalisable', { timeout: 120_000 }, async () => {
  const spot = nextSpot();
  const actors = await setUpRideActors('no-push', spot);
  const ride = await quoteAndCreateRide(actors.client, spot);
  await dispatchRide(actors, ride.id);

  await acceptProposalOverWs(actors.driverSocket, ride.id);
  assert.equal(await readRideState(ride.id), 'assigned');

  // Simule une reconnexion (app rouverte, ou perte de connexion réseau intermittente, CLAUDE.md)
  // -- jamais une notification pour l'annoncer : la reconnexion elle-même déclenche
  // session.resync (L3-11), qui doit retrouver la course en cours depuis Odoo, pas depuis un état
  // en mémoire perdu à la fermeture de la connexion précédente.
  actors.driverSocket.close();
  const freshDriverSocket = await bringDriverOnline(actors.driverSession.accessToken, spot);
  const synced = await resync(freshDriverSocket, null);
  assert.equal(synced.rideStateKnown, true, 'session.resync doit retrouver la course sans notification');
  assert.equal(synced.activeRideId, ride.id);
  assert.equal(synced.activeRideState, 'assigned');

  // La suite de la boucle ne dépend d'aucun canal de notification (start/complete/settle sont de
  // purs appels HTTP, jamais un message WS) -- elle doit aboutir identiquement.
  await actors.driverClient.request('startRide', { pathParams: { id: ride.id } });
  const completed = (await actors.driverClient.request('completeRide', {
    pathParams: { id: ride.id },
    body: {},
  })) as http.CompleteRideResponse;
  const settled = (await actors.driverClient.request('settleRide', {
    pathParams: { id: ride.id },
    body: { amountCollected: completed.amount },
  })) as http.SettleRideResponse;
  assert.equal(settled.state, 'settled', 'la boucle complète reste réalisable sans aucune notification livrée');

  freshDriverSocket.close();
});
