// C-01, critère d'acceptation 6 (ajouté le 25 août, amoa/questions/C-01.md) : chaque endpoint du
// contrat appelé contre le VRAI Odoo, sa réponse validée par son PROPRE schéma de réponse -- pas
// une réponse fabriquée par le test. C'est le trou qui a laissé passer six semaines un défaut
// faisant échouer toute commande de course (C-01R, amoa/questions/C-01.md) : les tests d'écran
// simulent le client HTTP (apps/client/src/screens/__tests__), les tests de packages/api-client
// construisent eux-mêmes des réponses déjà bien formées, et test/concurrency parle en `fetch` brut
// sans jamais passer par `endpoint.responseSchema.parse`. Trois suites vertes, aucune n'exerçait
// le seul assemblage qui compte : le vrai serveur, le vrai `@babana/api-client`, la vraie
// validation -- exactement ce que ce fichier fait, endpoint par endpoint.
//
// La liste des endpoints à couvrir se DÉRIVE du contrat (`http.HTTP_ENDPOINTS`), jamais tenue à
// la main -- même discipline que la machine à états générée (L4-10,
// services/odoo/addons/babana/tests/test_ride_state_machine_generated.py) et la matrice
// d'habilitations (L8-02) : la vérification de complétude ci-dessous fait échouer ce fichier au
// CHARGEMENT si un endpoint du contrat n'a ni fonction d'exercice réelle, ni exclusion
// documentée -- pas de silence possible, dans un sens comme dans l'autre.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { http } from '@babana/contracts';
// Sous-chemin explicite, pas l'entrée principale du paquet : `@babana/api-client` réexporte
// aussi ./auth (session, stockage du jeton via react-native-keychain) et ./realtime, tous deux
// pensés pour le bundler Metro (React Native) -- Flow, pas TypeScript pur -- qu'esbuild (tsx)
// ne sait pas transformer hors de ce contexte. Ce fichier n'a besoin que du client HTTP
// générique ; aucun "exports" dans packages/api-client/package.json ne restreint ce sous-chemin.
import { ApiError, createHttpClient } from '@babana/api-client/dist/http';
import {
  ODOO_API_ROOT,
  ODOO_HTTP_ROOT,
  mintGoogleToken,
  approveDriver,
  callInternalEndpoint,
  otpCodeNeverIssued,
} from '../concurrency/helpers/odoo-session';
import { bringDriverOnline } from './helpers/realtime-ws';
import { spotSequence } from '../concurrency/helpers/spots';

type EndpointName = keyof typeof http.HTTP_ENDPOINTS;

// Un arrêt plausible entre le départ et l'arrivée des exercices (L4-14).
const STOP_POSITION = { latitude: 4.056, longitude: 9.75 };
type HttpClient = ReturnType<typeof createHttpClient>;

// Point DISTINCT de concurrency/ride-transitions.test.ts, concurrency/select-driver-replay.test.ts
// et e2e/full-ride.test.ts (D72/D73, amoa/01-architecture.md §9 quindecies) : ces quatre fichiers
// tournent concurremment (un processus par fichier) et amenaient chacun un chauffeur réellement en
// ligne au même point -- jusqu'à 7 à la fois, mesuré -- dont 2 seulement survivent au plafond des 5
// plus proches (D14). Écarter ce point de celui des trois autres n'a aucun effet sur ce que ce
// fichier vérifie : le mock de routage ne dérive que de la distance entre origine et destination
// (services/mocks/maps/src/routing.js), et une seule zone tarifaire couvre tout le rectangle
// opérationnel (babana_zone_default.xml) -- la position absolue ne change ni le tarif ni le trajet.
const ORIGIN = { latitude: 3.97, longitude: 9.83 };
const DESTINATION = { latitude: 3.98, longitude: 9.84 };
// Un point de prise en charge par course proposée : la course part au chauffeur disponible le
// plus proche, dans le rayon réduit des tests (support/dispatch-radius.ts) -- le chauffeur de
// l'exercice, posé exactement dessus, et jamais celui d'un exercice précédent resté en ligne.
const nextSpot = spotSequence(ORIGIN);

// baseUrl est la racine du domaine, PAS ODOO_API_ROOT (qui inclut déjà /api/v1) : chaque chemin
// de HTTP_ENDPOINTS est déjà préfixé de /api/v1 (voir packages/contracts/src/http/index.ts) --
// même convention que la doc de ApiClientConfig ("https://api.babana.cm", ApiClientConfig,
// packages/api-client/src/http/client.ts).
function anonymousClient(): HttpClient {
  return createHttpClient({ baseUrl: ODOO_HTTP_ROOT, fetchImpl: fetch });
}

function clientFor(accessToken: string): HttpClient {
  return createHttpClient({ baseUrl: ODOO_HTTP_ROOT, fetchImpl: fetch, getAccessToken: () => accessToken });
}

/** Numéro camerounais aléatoire : la limite de demandes par numéro ne doit pas lier deux
 * exécutions de la suite. */
function randomCameroonNumber(): string {
  return `+2376${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
}

/** Sign-in réel à travers le vrai `@babana/api-client` (contrairement à
 * `../concurrency/helpers/odoo-session.ts::signIn`, qui parle en `fetch` brut -- suffisant pour
 * de simples fixtures, pas pour exercer authGoogle lui-même). Sert de fixture à tout endpoint
 * authentifié ci-dessous ET constitue, à lui seul, l'exercice de authGoogle. */
async function freshSession(role: 'client' | 'driver', label: string): Promise<http.GoogleAuthResponse> {
  const sub = `contract-${label}-${randomUUID()}`;
  const idToken = await mintGoogleToken(sub, `${sub}@example.invalid`);
  return (await anonymousClient().request('authGoogle', { body: { idToken, role } })) as http.GoogleAuthResponse;
}

async function approvedDriverSession(label: string): Promise<{ session: http.GoogleAuthResponse; driverPublicId: string }> {
  const session = await freshSession('driver', label);
  const { driverPublicId } = await approveDriver({ accessToken: session.accessToken, publicUserId: session.user.id }, label);
  return { session, driverPublicId };
}

interface ProposedRide {
  client: HttpClient;
  clientSession: http.GoogleAuthResponse;
  driverSession: http.GoogleAuthResponse;
  driverPublicId: string;
  ride: http.DispatchRideResponse;
}

/** Course réellement proposée (requested -> proposed) au chauffeur disponible le plus proche --
 * le chauffeur de l'exercice, réellement en ligne et positionné au point de prise en charge. */
async function setupProposedRide(
  label: string,
  labels: Pick<http.CreateRideRequest, 'pickupLabel' | 'dropoffLabel'> = {},
): Promise<ProposedRide> {
  const spot = nextSpot();
  const clientSession = await freshSession('client', `${label}-client`);
  const { session: driverSession, driverPublicId } = await approvedDriverSession(`${label}-driver`);
  await bringDriverOnline(driverSession.accessToken, spot);

  const client = clientFor(clientSession.accessToken);
  const quote = (await client.request('quote', { body: { origin: spot, destination: DESTINATION } })) as http.QuoteResponse;
  const created = (await client.request('createRide', { body: { quoteId: quote.quoteId, ...labels } })) as http.CreateRideResponse;
  const proposed = (await client.request('dispatchRide', {
    pathParams: { id: created.id },
    body: {},
  })) as http.DispatchRideResponse;

  return { client, clientSession, driverSession, driverPublicId, ride: proposed };
}

/** Course affectée (proposed -> assigned), par le seul chemin d'écriture réel (D31) : le canal
 * interne, comme le ferait le service temps réel après une acceptation résolue atomiquement --
 * jamais un second chemin HTTP public qui ignorerait la réservation. */
/** Course démarrée (assigned -> in_progress) -- pour les arrêts (L4-14). */
async function setupStartedRide(label: string): Promise<ProposedRide> {
  const rig = await setupAssignedRide(label);
  await clientFor(rig.driverSession.accessToken).request('startRide', { pathParams: { id: rig.ride.id } });
  return rig;
}

/** Course démarrée avec un arrêt ajouté par le client (cotation puis confirmation, L4-14). */
async function startedRideWithAddedStop(label: string): Promise<ProposedRide & { stopId: string }> {
  const rig = await setupStartedRide(label);
  const quote = (await rig.client.request('quoteAddedStop', {
    pathParams: { id: rig.ride.id },
    body: { position: STOP_POSITION, label: 'Pharmacie du rond-point' },
  })) as http.QuoteAddedStopResponse;
  const confirmed = (await rig.client.request('confirmAddedStop', {
    pathParams: { id: rig.ride.id },
    body: { quoteId: quote.quoteId },
  })) as http.RideWithStopsResponse;
  const stop = confirmed.stops[0];
  assert.ok(stop, 'l’arrêt confirmé figure sur la course');
  return { ...rig, stopId: stop.id };
}

/** Course encaissée de bout en bout (facture émise) -- pour les endpoints de facture (L6-10). */
async function settledRide(label: string): Promise<ProposedRide> {
  const rig = await setupAssignedRide(label);
  const driverClient = clientFor(rig.driverSession.accessToken);
  await driverClient.request('startRide', { pathParams: { id: rig.ride.id } });
  const completed = (await driverClient.request('completeRide', { pathParams: { id: rig.ride.id }, body: {} })) as http.CompleteRideResponse;
  await driverClient.request('settleRide', { pathParams: { id: rig.ride.id }, body: { amountCollected: completed.amount } });
  return rig;
}

async function setupAssignedRide(
  label: string,
  labels: Pick<http.CreateRideRequest, 'pickupLabel' | 'dropoffLabel'> = {},
): Promise<ProposedRide> {
  const rig = await setupProposedRide(label, labels);
  const accept = await callInternalEndpoint(`/api/internal/rides/${rig.ride.id}/driver-accepted`, {
    driverId: rig.driverPublicId,
  });
  assert.equal(accept.status, 200, JSON.stringify(accept.body));
  return rig;
}

// --- Endpoints non implémentés aujourd'hui, avec la raison et la tâche qui les couvrira --------
// Documenté, jamais silencieux (CLAUDE.md, protocole d'écart). Vérifié par grep avant d'écrire
// cette liste (pas supposé, CLAUDE.md "une dépendance supposée absente se vérifie dans le
// dépôt") : aucune de ces routes n'existe dans services/odoo/addons/babana/controllers/*.py ni
// dans services/realtime/src -- voir la vérification exécutable ci-dessous (chacune doit encore
// répondre 404 aujourd'hui, sans quoi ce fichier n'a pas été mis à jour avec le code).
// Vide depuis le 30 octobre : rateRide (L4-09) est implémenté et exercé ci-dessous.
const NOT_YET_IMPLEMENTED: Partial<Record<EndpointName, string>> = {};

const EXERCISES: Partial<Record<EndpointName, () => Promise<void>>> = {
  rideChat: async () => {
    const rig = await setupAssignedRide('chat-history');
    const pathParams = { rideId: rig.ride.id };
    const driver = clientFor(rig.driverSession.accessToken);
    const other = clientFor((await freshSession('client', 'chat-outsider')).accessToken);
    const page = http.RideChatSchema.parse(await driver.request('rideChat', { pathParams }));
    assert.equal(page.writable, true);
    assert.deepEqual(page.messages, []);
    await assert.rejects(other.request('rideChat', { pathParams }), { code: 'RIDE_NOT_FOUND' });
    await assert.rejects(other.request('sendRideChat', { pathParams, body: { text: 'intrus' } }), { code: 'RIDE_NOT_FOUND' });
  },
  markRideChatRead: async () => {
    const rig = await setupAssignedRide('chat-read');
    const driver = clientFor(rig.driverSession.accessToken);
    const outsider = clientFor((await freshSession('client', 'chat-read-outsider')).accessToken);
    const pathParams = { rideId: rig.ride.id };
    const unread = async (participant: HttpClient) => http.RideChatUnreadSchema.parse(
      await participant.request('rideChat', { pathParams, query: { unreadOnly: 1 } }),
    ).unread;
    const first = http.RideChatMessageSchema.parse(await rig.client.request('sendRideChat', {
      pathParams, body: { text: 'Premier message.' },
    }));
    await rig.client.request('sendRideChat', { pathParams, body: { code: 'client_at_pickup' } });
    assert.equal(await unread(driver), 2);
    assert.equal(await unread(rig.client), 0);

    const body = { through: first.id };
    await assert.rejects(outsider.request('markRideChatRead', { pathParams, body }), { code: 'RIDE_NOT_FOUND' });
    assert.deepEqual(await driver.request('markRideChatRead', { pathParams, body }), { unread: 1 });
    assert.deepEqual(await driver.request('markRideChatRead', { pathParams, body }), { unread: 1 });
    assert.equal(await unread(clientFor(rig.driverSession.accessToken)), 1);

    const reply = http.RideChatMessageSchema.parse(await driver.request('sendRideChat', {
      pathParams, body: { code: 'driver_on_my_way' },
    }));
    assert.equal(await unread(driver), 1);
    assert.equal(await unread(rig.client), 1);
    assert.deepEqual(await rig.client.request('markRideChatRead', {
      pathParams, body: { through: reply.id },
    }), { unread: 0 });
    await rig.client.request('cancelRide', { pathParams: { id: rig.ride.id }, body: {} });
    assert.deepEqual(await driver.request('markRideChatRead', {
      pathParams, body: { through: reply.id },
    }), { unread: 0 });
  },
  sendRideChat: async () => {
    const rig = await setupAssignedRide('chat-send');
    const driver = clientFor(rig.driverSession.accessToken);
    const pathParams = { rideId: rig.ride.id };
    const request = { pathParams, body: { text: 'Je vous attends.' }, idempotencyKey: randomUUID() };
    const sent = http.RideChatMessageSchema.parse(await rig.client.request('sendRideChat', request));
    assert.equal(sent.from, 'client');
    assert.deepEqual(await rig.client.request('sendRideChat', request), sent);
    const reply = http.RideChatMessageSchema.parse(
      await driver.request('sendRideChat', { pathParams, body: { code: 'driver_on_my_way' } }),
    );
    await assert.rejects(driver.request('sendRideChat', { pathParams, body: { code: 'client_at_pickup' } }), { code: 'VALIDATION_ERROR' });
    await rig.client.request('cancelRide', { pathParams: { id: rig.ride.id }, body: {} });
    for (const participant of [rig.client, driver]) {
      const page = http.RideChatSchema.parse(await participant.request('rideChat', { pathParams }));
      assert.equal(page.writable, false);
      assert.deepEqual(page.messages, [sent, reply]);
      await assert.rejects(participant.request('sendRideChat', { pathParams, body: { text: 'Fermé' } }), { code: 'RIDE_INVALID_TRANSITION' });
    }
  },
  authGoogle: async () => {
    const session = await freshSession('client', 'auth-google');
    assert.equal(session.user.role, 'client');
    assert.equal(session.user.phoneVerified, false);
  },

  // Le code SMS n'est lisible que dans les journaux (simulateur `console`) : le parcours réussi
  // est couvert par la suite Odoo (tests/test_otp_login.py, qui lit le code en processus). Ici,
  // le contrat de fil des deux routes publiques : demande acceptée, puis mauvais code refusé.
  authOtpRequest: async () => {
    const response = (await anonymousClient().request('authOtpRequest', {
      body: { phoneNumber: randomCameroonNumber(), role: 'client' },
    })) as http.OtpRequestResponse;
    http.OtpRequestResponseSchema.parse(response);
  },

  authOtpVerify: async () => {
    const { verificationId } = (await anonymousClient().request('authOtpRequest', {
      body: { phoneNumber: randomCameroonNumber(), role: 'client' },
    })) as http.OtpRequestResponse;
    // Un code qui n'est jamais celui envoyé -- ni le code tiré au hasard (probabilité 1e-6), ni le
    // code fixe de développement s'il est posé (otpCodeNeverIssued).
    await assert.rejects(
      anonymousClient().request('authOtpVerify', { body: { verificationId, code: otpCodeNeverIssued() } }),
      (error: unknown) => error instanceof ApiError && error.code === 'OTP_INVALID'
    );
  },

  authRefresh: async () => {
    const session = await freshSession('client', 'auth-refresh');
    const refreshed = (await anonymousClient().request('authRefresh', {
      body: { refreshToken: session.refreshToken },
    })) as http.RefreshResponse;
    assert.ok(refreshed.accessToken.length > 0);
    assert.notEqual(refreshed.refreshToken, session.refreshToken, 'rotation attendue (L1-02)');
  },

  authLogout: async () => {
    const session = await freshSession('client', 'auth-logout');
    const result = (await anonymousClient().request('authLogout', {
      body: { refreshToken: session.refreshToken },
    })) as http.LogoutResponse;
    assert.equal(result.revoked, true);
  },

  me: async () => {
    const session = await freshSession('client', 'me');
    const me = (await clientFor(session.accessToken).request('me')) as http.MeResponse;
    assert.equal(me.id, session.user.id);
  },

  setMyName: async () => {
    const session = await freshSession('client', 'set-my-name');
    const me = (await clientFor(session.accessToken).request('setMyName', {
      body: { displayName: '  Amina Ndjock ' },
    })) as http.SetMyNameResponse;
    assert.equal(me.displayName, 'Amina Ndjock');
    assert.equal(me.nameRequired, false);
  },

  // I18N-EN : la langue du profil, client comme chauffeur ; GET /me la relit.
  setMyLanguage: async () => {
    const session = await freshSession('client', 'set-my-language');
    const api = clientFor(session.accessToken);
    const me = (await api.request('setMyLanguage', { body: { language: 'en' } })) as http.SetMyLanguageResponse;
    assert.equal(me.language, 'en');
    assert.equal(((await api.request('me')) as http.MeResponse).language, 'en');
  },

  // 13 décembre : la photo du client, multipart comme les pièces, elle vaut tout de suite.
  setMyPhoto: async () => {
    const session = await freshSession('client', 'set-my-photo');
    const me = await uploadClientPhoto(session.accessToken);
    assert.ok(me.photoUrl?.includes('/clients/'), me.photoUrl ?? 'pas de photo');
  },

  // 20 décembre : suppression du compte -- un client est anonymisé tout de suite, sa session ne vaut plus rien.
  deleteMyAccount: async () => {
    const session = await freshSession('client', 'delete-my-account');
    const result = (await clientFor(session.accessToken).request('deleteMyAccount')) as http.DeleteMyAccountResponse;
    assert.equal(result.status, 'deleted');
    await assert.rejects(clientFor(session.accessToken).request('me'));
  },

  // 20 décembre : « Ma moto ». Un chauffeur tout juste inscrit n'a pas de moto : la réponse le dit,
  // et un signalement est refusé (NO_MOTORCYCLE_ASSIGNED).
  myMotorcycle: async () => {
    const session = await freshSession('driver', 'my-motorcycle');
    const result = (await clientFor(session.accessToken).request('myMotorcycle')) as http.MyMotorcycleResponse;
    assert.deepEqual(result, { motorcycle: null, reports: [] });
  },

  reportMotorcycleProblem: async () => {
    const session = await freshSession('driver', 'report-motorcycle');
    await assert.rejects(
      clientFor(session.accessToken).request('reportMotorcycleProblem', { body: { kind: 'flat_tyre', cannotRide: false } }),
      (error: { code?: string }) => error.code === 'NO_MOTORCYCLE_ASSIGNED'
    );
  },

  // 21 décembre : « Se former » -- les fiches installées avec le module, puis « J'ai compris ».
  training: async () => {
    const session = await freshSession('driver', 'training');
    const result = (await clientFor(session.accessToken).request('training')) as http.TrainingResponse;
    assert.ok(result.cards.length > 0);
  },

  markTrainingRead: async () => {
    const session = await freshSession('driver', 'training-read');
    const client = clientFor(session.accessToken);
    const [first] = ((await client.request('training')) as http.TrainingResponse).cards;
    assert.ok(first);
    const result = (await client.request('markTrainingRead', { pathParams: { id: String(first.id) } })) as http.MarkTrainingReadResponse;
    assert.equal(result.card.read, true);
    await assert.rejects(
      client.request('markTrainingRead', { pathParams: { id: '999999' } }),
      (error: { code?: string }) => error.code === 'TRAINING_CARD_NOT_FOUND'
    );
  },

  // 20 décembre : l'aide -- un passager lit ses questions fréquentes (installées avec le module).
  // 20 décembre : « Signaler un problème » -- la course d'un autre (ou inexistante) ne se distingue pas.
  reportRideProblem: async () => {
    const session = await freshSession('client', 'report-ride');
    await assert.rejects(
      clientFor(session.accessToken).request('reportRideProblem', {
        pathParams: { id: '00000000-0000-4000-8000-000000000000' },
        body: { kind: 'lost_item' },
      }),
      (error: { code?: string }) => error.code === 'RIDE_NOT_FOUND'
    );
  },

  // 20 décembre : adresses enregistrées -- enregistrer, modifier, relire, effacer ; celle d'un autre n'existe pas.
  clientPlaces: async () => {
    const session = await freshSession('client', 'places-list');
    const result = (await clientFor(session.accessToken).request('clientPlaces')) as http.ClientPlacesResponse;
    assert.deepEqual(result.places, []);
  },

  saveClientPlace: async () => {
    const session = await freshSession('client', 'places-save');
    const client = clientFor(session.accessToken);
    const body = { kind: 'home' as const, label: 'Bonamoussadi', latitude: 4.0921, longitude: 9.7455, landmark: 'Portail bleu' };
    const { place } = (await client.request('saveClientPlace', { body })) as http.SaveClientPlaceResponse;
    assert.equal(place.name, 'Maison');
    const edited = (await client.request('saveClientPlace', { body: { ...body, id: place.id, label: 'Logpom' } })) as http.SaveClientPlaceResponse;
    assert.equal(edited.place.id, place.id);
    assert.equal(edited.place.label, 'Logpom');
  },

  deleteClientPlace: async () => {
    const owner = await freshSession('client', 'places-delete');
    const other = await freshSession('client', 'places-delete-other');
    const { place } = (await clientFor(owner.accessToken).request('saveClientPlace', {
      body: { kind: 'other', name: 'Marché', label: 'Marché Central', latitude: 4.05, longitude: 9.7 },
    })) as http.SaveClientPlaceResponse;
    await assert.rejects(
      clientFor(other.accessToken).request('deleteClientPlace', { pathParams: { id: String(place.id) } }),
      (error: { code?: string }) => error.code === 'PLACE_NOT_FOUND'
    );
    const result = (await clientFor(owner.accessToken).request('deleteClientPlace', { pathParams: { id: String(place.id) } })) as http.ClientPlacesResponse;
    assert.deepEqual(result.places, []);
  },

  // 20 décembre : contacts de confiance -- ajouter (numéro normalisé), relire, effacer ; celui d'un autre n'existe pas.
  trustedContacts: async () => {
    const session = await freshSession('client', 'trusted-list');
    const result = (await clientFor(session.accessToken).request('trustedContacts')) as http.TrustedContactsResponse;
    assert.deepEqual(result.contacts, []);
  },

  addTrustedContact: async () => {
    const session = await freshSession('client', 'trusted-add');
    const { contact } = (await clientFor(session.accessToken).request('addTrustedContact', {
      body: { name: 'Maman', phone: '+237 699 11 22 33' },
    })) as http.AddTrustedContactResponse;
    assert.equal(contact.phone, '+237699112233');
  },

  deleteTrustedContact: async () => {
    const owner = await freshSession('client', 'trusted-delete');
    const other = await freshSession('client', 'trusted-delete-other');
    const { contact } = (await clientFor(owner.accessToken).request('addTrustedContact', {
      body: { name: 'Maman', phone: '+237699112233' },
    })) as http.AddTrustedContactResponse;
    await assert.rejects(
      clientFor(other.accessToken).request('deleteTrustedContact', { pathParams: { id: String(contact.id) } }),
      (error: { code?: string }) => error.code === 'TRUSTED_CONTACT_NOT_FOUND'
    );
    const result = (await clientFor(owner.accessToken).request('deleteTrustedContact', { pathParams: { id: String(contact.id) } })) as http.TrustedContactsResponse;
    assert.deepEqual(result.contacts, []);
  },

  support: async () => {
    const session = await freshSession('client', 'support');
    const result = (await clientFor(session.accessToken).request('support')) as http.SupportResponse;
    assert.ok(result.faq.length > 0);
    assert.ok('phone' in result.contact);
  },

  quote: async () => {
    const session = await freshSession('client', 'quote');
    const quote = (await clientFor(session.accessToken).request('quote', {
      body: { origin: ORIGIN, destination: DESTINATION },
    })) as http.QuoteResponse;
    assert.ok(quote.quoteId);
    assert.ok(quote.expiresAt);
  },

  createRide: async () => {
    const session = await freshSession('client', 'create-ride');
    const client = clientFor(session.accessToken);
    const quote = (await client.request('quote', { body: { origin: ORIGIN, destination: DESTINATION } })) as http.QuoteResponse;
    const ride = (await client.request('createRide', { body: { quoteId: quote.quoteId } })) as http.CreateRideResponse;
    assert.equal(ride.state, 'requested');
  },

  dispatchRide: async () => {
    const rig = await setupProposedRide('dispatch-ride');
    assert.equal(rig.ride.state, 'proposed');
    // Le serveur a choisi le plus proche : le seul chauffeur à portée de ce point.
    assert.equal(rig.ride.assignedDriverId, rig.driverPublicId);
  },

  startRide: async () => {
    const rig = await setupAssignedRide('start-ride');
    const started = (await clientFor(rig.driverSession.accessToken).request('startRide', {
      pathParams: { id: rig.ride.id },
    })) as http.StartRideResponse;
    assert.equal(started.state, 'in_progress');
  },

  driverArrived: async () => {
    const rig = await setupAssignedRide('driver-arrived');
    const arrived = (await clientFor(rig.driverSession.accessToken).request('driverArrived', {
      pathParams: { id: rig.ride.id },
    })) as http.DriverArrivedResponse;
    assert.equal(arrived.state, 'assigned');
    assert.ok(arrived.noShowGraceSeconds > 0);
  },

  completeRide: async () => {
    const rig = await setupAssignedRide('complete-ride');
    const driverClient = clientFor(rig.driverSession.accessToken);
    await driverClient.request('startRide', { pathParams: { id: rig.ride.id } });
    // J24 (amoa/questions/L6-13.md) : la fin de course ne porte que la décision -- corps vide.
    const completed = (await driverClient.request('completeRide', {
      pathParams: { id: rig.ride.id },
      body: {},
    })) as http.CompleteRideResponse;
    assert.equal(completed.state, 'completed');
  },

  settleRide: async () => {
    const rig = await setupAssignedRide('settle-ride');
    const driverClient = clientFor(rig.driverSession.accessToken);
    await driverClient.request('startRide', { pathParams: { id: rig.ride.id } });
    const completed = (await driverClient.request('completeRide', {
      pathParams: { id: rig.ride.id },
      body: {},
    })) as http.CompleteRideResponse;
    const settled = (await driverClient.request('settleRide', {
      pathParams: { id: rig.ride.id },
      body: { amountCollected: completed.amount },
    })) as http.SettleRideResponse;
    assert.equal(settled.state, 'settled');
  },

  rideStops: async () => {
    const rig = await startedRideWithAddedStop('ride-stops');
    const stops = (await clientFor(rig.driverSession.accessToken).request('rideStops', {
      pathParams: { id: rig.ride.id },
    })) as http.RideStopsResponse;
    assert.equal(stops.stops.length, 1);
    assert.ok(stops.detection.arrivalRadiusMeters > 0);
  },

  // 13 décembre : le chauffeur affecté lit la photo de son client pendant la course.
  rideClientPhoto: async () => {
    const rig = await setupAssignedRide('ride-client-photo');
    await uploadClientPhoto(rig.clientSession.accessToken);
    const photo = (await clientFor(rig.driverSession.accessToken).request('rideClientPhoto', {
      pathParams: { id: rig.ride.id },
    })) as http.RideClientPhotoResponse;
    assert.ok(photo.photoUrl?.includes('/clients/'), photo.photoUrl ?? 'pas de photo');
  },

  quoteAddedStop: async () => {
    const rig = await setupStartedRide('quote-added-stop');
    const quote = (await rig.client.request('quoteAddedStop', {
      pathParams: { id: rig.ride.id },
      body: { position: STOP_POSITION },
    })) as http.QuoteAddedStopResponse;
    assert.equal(quote.rideId, rig.ride.id);
    assert.equal(quote.stopCount, 1);
    assert.ok(quote.breakdown.stopFare > 0, 'le forfait d’arrêt figure dans le détail');
  },

  confirmAddedStop: async () => {
    const rig = await startedRideWithAddedStop('confirm-added-stop');
    assert.ok(rig.stopId);
  },

  stopArrived: async () => {
    const rig = await startedRideWithAddedStop('stop-arrived');
    const arrived = (await clientFor(rig.driverSession.accessToken).request('stopArrived', {
      pathParams: { id: rig.ride.id },
      body: { stopId: rig.stopId, occurredAt: new Date().toISOString() },
    })) as http.RideWithStopsResponse;
    assert.equal(arrived.stops.length, 1);
  },

  stopDeparted: async () => {
    const rig = await startedRideWithAddedStop('stop-departed');
    const driverClient = clientFor(rig.driverSession.accessToken);
    await driverClient.request('stopArrived', { pathParams: { id: rig.ride.id }, body: { stopId: rig.stopId } });
    const departed = (await driverClient.request('stopDeparted', {
      pathParams: { id: rig.ride.id },
      body: { stopId: rig.stopId, occurredAt: new Date().toISOString() },
    })) as http.RideWithStopsResponse;
    assert.equal(departed.state, 'in_progress');
  },

  stopUnplanned: async () => {
    const rig = await setupStartedRide('stop-unplanned');
    const result = (await clientFor(rig.driverSession.accessToken).request('stopUnplanned', {
      pathParams: { id: rig.ride.id },
      body: { position: STOP_POSITION },
    })) as http.RideWithStopsResponse;
    assert.equal(result.stops.length, 1);
    assert.equal(result.stops[0]?.kind, 'unplanned');
  },

  uploadRideTrack: async () => {
    // Course démarrée puis terminée : le service temps réel n'a reçu aucune position de ce
    // chauffeur d'exercice pendant le trajet, c'est donc la copie du téléphone qui est retenue.
    const rig = await setupStartedRide('upload-ride-track');
    const driverClient = clientFor(rig.driverSession.accessToken);
    await driverClient.request('completeRide', { pathParams: { id: rig.ride.id }, body: {} });
    const now = Date.now();
    const uploaded = (await driverClient.request('uploadRideTrack', {
      pathParams: { id: rig.ride.id },
      body: {
        points: [
          { ...STOP_POSITION, capturedAt: new Date(now - 20_000).toISOString(), accuracyMeters: 6 },
          { latitude: STOP_POSITION.latitude + 0.0004, longitude: STOP_POSITION.longitude, capturedAt: new Date(now - 5_000).toISOString(), accuracyMeters: 7 },
        ],
      },
    })) as http.UploadRideTrackResponse;
    assert.equal(uploaded.rideId, rig.ride.id);
    assert.equal(uploaded.recorded, true);
  },

  rideHistory: async () => {
    // Une course annulée APRÈS acceptation : une recherche abandonnée avant toute acceptation
    // reste hors de l'historique (L6-10, ecd4042) -- ce scénario-là ne figure plus ici.
    const { client, ride } = await setupAssignedRide('ride-history', {
      pickupLabel: 'vers Carrefour Tiff',
      dropoffLabel: 'vers Rond-point Deïdo',
    });
    await client.request('cancelRide', {
      pathParams: { id: ride.id },
      body: { reason: 'C-01 critère 6 -- exercice de contrat' },
    });
    const history = (await client.request('rideHistory', { query: {} })) as http.RideHistoryResponse;
    const entry = history.rides.find((candidate) => candidate.id === ride.id);
    assert.ok(entry, 'la course annulée figure dans l’historique');
    assert.equal(entry.status, 'cancelled');
    assert.equal(entry.dropoffLabel, 'vers Rond-point Deïdo');
  },

  rideInvoice: async () => {
    const rig = await settledRide('ride-invoice');
    const invoice = (await rig.client.request('rideInvoice', { pathParams: { id: rig.ride.id } })) as http.RideInvoiceResponse;
    assert.equal(invoice.paymentMethod, 'cash');
    assert.equal(invoice.rideId, rig.ride.id);
  },

  // 15 novembre : le client revenu sur son suivi relit l'issue de sa course.
  rideOutcome: async () => {
    const rig = await settledRide('ride-outcome');
    const outcome = (await rig.client.request('rideOutcome', { pathParams: { id: rig.ride.id } })) as http.RideOutcomeResponse;
    assert.equal(outcome.outcome, 'completed');
    assert.equal(outcome.rideId, rig.ride.id);
  },

  // Le commentaire est accepté mais jamais renvoyé : la réponse ne porte que la note (L4-09).
  rateRide: async () => {
    const rig = await settledRide('rate-ride');
    const rated = (await rig.client.request('rateRide', {
      pathParams: { id: rig.ride.id },
      body: { rating: 5, comment: 'Trajet rapide' },
    })) as http.RateRideResponse;
    assert.deepEqual(rated, { rideId: rig.ride.id, rating: 5 });
  },

  // Le chauffeur note son client, puis corrige sa note : la seconde remplace la première.
  rateClient: async () => {
    const rig = await settledRide('rate-client');
    const driverClient = clientFor(rig.driverSession.accessToken);
    const first = (await driverClient.request('rateClient', {
      pathParams: { id: rig.ride.id },
      body: { rating: 2, comment: 'En retard' },
    })) as http.RateClientResponse;
    assert.deepEqual(first, { rideId: rig.ride.id, rating: 2 });
    const corrected = (await driverClient.request('rateClient', {
      pathParams: { id: rig.ride.id },
      body: { rating: 4 },
    })) as http.RateClientResponse;
    assert.deepEqual(corrected, { rideId: rig.ride.id, rating: 4 });
  },

  driverRideHistory: async () => {
    const rig = await settledRide('driver-ride-history');
    const driverClient = clientFor(rig.driverSession.accessToken);
    await driverClient.request('rateClient', { pathParams: { id: rig.ride.id }, body: { rating: 5 } });
    const history = (await driverClient.request('driverRideHistory', { query: {} })) as http.DriverRideHistoryResponse;
    const entry = history.rides.find((ride) => ride.id === rig.ride.id);
    assert.ok(entry, 'la course encaissée figure dans l’historique de son chauffeur');
    assert.equal(entry.clientRating, 5);
    assert.equal(entry.clientRatingAllowed, true);
  },

  // 19 novembre : priorité -- le journal des points de course (la fin de course y a écrit +1) et
  // le détail des points de note.
  driverRidePointsLog: async () => {
    const rig = await settledRide('driver-ride-points-log');
    const log = (await clientFor(rig.driverSession.accessToken).request('driverRidePointsLog', {
      query: {},
    })) as http.RidePointsLogResponse;
    assert.ok(log.ridePointsMax > 0);
    const completed = log.entries.find((entry) => entry.kind === 'completed');
    assert.ok(completed, 'la course terminée figure au journal de son chauffeur');
    assert.ok(completed.delta > 0);
    assert.equal(completed.balanceAfter, log.ridePoints);
  },

  driverStarPoints: async () => {
    const { session } = await approvedDriverSession('star-points');
    const stars = (await clientFor(session.accessToken).request('driverStarPoints')) as http.StarPointsResponse;
    assert.ok(stars.tiers.length > 0);
    assert.ok(stars.tiers.filter((tier) => tier.applied).length <= 1, 'un seul palier compté');
    assert.equal(stars.ratingCount, 0);
    assert.equal(stars.ratingAverage, null);
  },

  sendInvoiceEmail: async () => {
    const rig = await settledRide('send-invoice-email');
    const sent = (await rig.client.request('sendInvoiceEmail', { pathParams: { id: rig.ride.id } })) as http.SendInvoiceEmailResponse;
    assert.equal(sent.sent, true);
  },

  cancelRide: async () => {
    const session = await freshSession('client', 'cancel-ride');
    const client = clientFor(session.accessToken);
    const quote = (await client.request('quote', { body: { origin: ORIGIN, destination: DESTINATION } })) as http.QuoteResponse;
    const ride = (await client.request('createRide', { body: { quoteId: quote.quoteId } })) as http.CreateRideResponse;
    const cancelled = (await client.request('cancelRide', {
      pathParams: { id: ride.id },
      body: { reason: 'C-01 critère 6 -- exercice de contrat' },
    })) as http.CancelRideResponse;
    assert.equal(cancelled.state, 'cancelled');
  },

  triggerIncident: async () => {
    const rig = await setupAssignedRide('trigger-incident');
    const triggered = (await rig.client.request('triggerIncident', {
      pathParams: { id: rig.ride.id },
      body: { latitude: 4.05, longitude: 9.7, triggeredAt: new Date().toISOString() },
    })) as http.TriggerIncidentResponse;
    assert.equal(triggered.status, 'open');
  },

  createRideShare: async () => {
    const rig = await setupAssignedRide('create-ride-share');
    const share = (await rig.client.request('createRideShare', {
      pathParams: { id: rig.ride.id },
    })) as http.CreateRideShareResponse;
    assert.ok(share.token.length > 0);
    assert.ok(share.url.includes(share.token));
  },

  revokeRideShare: async () => {
    const rig = await setupAssignedRide('revoke-ride-share');
    await rig.client.request('createRideShare', { pathParams: { id: rig.ride.id } });
    const revoked = (await rig.client.request('revokeRideShare', {
      pathParams: { id: rig.ride.id },
    })) as http.RevokeRideShareResponse;
    assert.equal(revoked.revoked, true);
  },

  // Course directe (27 novembre) : l'estimation sans prise en charge, puis la course au nom du
  // client, née « Sur place » -- annulée ensuite, pour rendre le chauffeur libre côté temps réel.
  directQuote: async () => {
    const { session } = await approvedDriverSession('direct-quote');
    const quote = (await clientFor(session.accessToken).request('directQuote', {
      body: { origin: nextSpot(), destination: DESTINATION },
    })) as http.DirectQuoteResponse;
    assert.equal(quote.approachDistanceMeters, 0);
    assert.equal(quote.breakdown.approachFare, 0);
  },

  createDirectRide: async () => {
    const { session } = await approvedDriverSession('create-direct-ride');
    const client = clientFor(session.accessToken);
    const quote = (await client.request('directQuote', {
      body: { origin: nextSpot(), destination: DESTINATION },
    })) as http.DirectQuoteResponse;
    const ride = (await client.request('createDirectRide', {
      body: { quoteId: quote.quoteId, clientName: 'Paul' },
    })) as http.CreateDirectRideResponse;
    assert.equal(ride.state, 'assigned');
    assert.equal(ride.clientName, 'Paul');
    assert.equal(ride.amount, quote.amount);
    await client.request('cancelRide', { pathParams: { id: ride.id }, body: { reason: 'Le client a changé d’avis' } });
  },

  // Parrainage (28 novembre) : le chauffeur lit son code et son QR code ; un client tout neuf
  // le saisit, puis relit son parrainage.
  driverReferral: async () => {
    const { session } = await approvedDriverSession('driver-referral');
    const referral = (await clientFor(session.accessToken).request('driverReferral')) as http.DriverReferralResponse;
    assert.ok(referral.link.endsWith(`/r/${referral.code}`));
    assert.ok(referral.qrCodePng.length > 0);
  },

  clientReferral: async () => {
    const clientSession = await freshSession('client', 'client-referral');
    const status = (await clientFor(clientSession.accessToken).request('clientReferral')) as http.ClientReferralResponse;
    assert.equal(status.sponsor, null);
    assert.equal(status.canEnterCode, true);
  },

  applyReferralCode: async () => {
    const { session } = await approvedDriverSession('apply-referral-code');
    const { code } = (await clientFor(session.accessToken).request('driverReferral')) as http.DriverReferralResponse;
    const clientSession = await freshSession('client', 'apply-referral-code-client');
    const linked = (await clientFor(clientSession.accessToken).request('applyReferralCode', {
      body: { code: code.toLowerCase() },
    })) as http.ClientReferralResponse;
    assert.notEqual(linked.sponsor, null);
    assert.equal(linked.canEnterCode, false);
  },

  // 1er décembre : tout ce qui bloque le passage en ligne, d'un coup -- rien pour un chauffeur en règle.
  getAvailability: async () => {
    const { session } = await approvedDriverSession('get-availability');
    const status = (await clientFor(session.accessToken).request('getAvailability')) as http.GetAvailabilityResponse;
    assert.equal(status.online, false);
    assert.deepEqual(status.blockers, []);
  },

  setAvailability: async () => {
    const { session } = await approvedDriverSession('set-availability');
    const client = clientFor(session.accessToken);
    const online = (await client.request('setAvailability', { body: { online: true } })) as http.SetAvailabilityResponse;
    assert.equal(online.online, true);
    const offline = (await client.request('setAvailability', { body: { online: false } })) as http.SetAvailabilityResponse;
    assert.equal(offline.online, false);
  },

  registerDeviceToken: async () => {
    const session = await freshSession('client', 'register-device');
    const client = clientFor(session.accessToken);
    const first = (await client.request('registerDeviceToken', {
      body: { token: `fcm-${randomUUID()}`, platform: 'android' },
    })) as http.RegisterDeviceTokenResponse;
    assert.equal(first.registered, true);
    // Additif : un second appareil pour le même compte n'écrase pas le premier (L7-01).
    const second = (await client.request('registerDeviceToken', {
      body: { token: `fcm-${randomUUID()}`, platform: 'ios' },
    })) as http.RegisterDeviceTokenResponse;
    assert.equal(second.registered, true);
  },

  deactivateDeviceToken: async () => {
    const session = await freshSession('client', 'deactivate-device');
    const client = clientFor(session.accessToken);
    const token = `fcm-${randomUUID()}`;
    await client.request('registerDeviceToken', { body: { token, platform: 'android' } });
    const deactivated = (await client.request('deactivateDeviceToken', {
      body: { token },
    })) as http.DeactivateDeviceTokenResponse;
    assert.equal(deactivated.deactivated, true);
  },

  // 29 novembre : les courses d'une barre du graphique de « Ma caisse ».
  driverActivityRides: async () => {
    const { session } = await approvedDriverSession('driver-activity-rides');
    const client = clientFor(session.accessToken);
    const activity = (await client.request('driverActivity')) as http.DriverActivityResponse;
    const today = activity.day[activity.day.length - 1]!;
    const rides = (await client.request('driverActivityRides', {
      query: { view: 'day', start: today.start },
    })) as http.DriverActivityRidesResponse;
    assert.equal(rides.rides.length, today.rides);
    assert.equal(rides.truncated, false);
  },

  driverActivity: async () => {
    const { session } = await approvedDriverSession('driver-activity');
    const activity = (await clientFor(session.accessToken).request('driverActivity')) as http.DriverActivityResponse;
    assert.equal(activity.day.length, 7);
    assert.equal(activity.week.length, 7);
    assert.equal(activity.month.length, 7);
  },

  // multipart/form-data, pas un corps JSON (voir packages/contracts/src/http/documents.ts,
  // tête de fichier) : createHttpClient ne le sait pas faire (`attemptOnce` sérialise toujours en
  // JSON avec Content-Type: application/json). Seul cas de ce fichier qui parle en `fetch` brut
  // -- documenté explicitement, pas un oubli -- puis valide la réponse avec le MÊME schéma que le
  // contrat exporte, exactement ce que critère 6 demande même hors du client générique.
  uploadDriverDocument: async () => {
    const { session } = await approvedDriverSession('upload-document');
    const response = await fetch(`${ODOO_API_ROOT}/driver/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
      body: uploadableDocumentForm(),
    });
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    const parsed = http.UploadDriverDocumentResponseSchema.parse(body);
    assert.equal(parsed.documentType, 'id_card');
  },

  // 15 novembre : le solde prépayé (recharge posée par l'assistant de test).
  driverWallet: async () => {
    const { session } = await approvedDriverSession('wallet');
    const wallet = (await clientFor(session.accessToken).request('driverWallet')) as http.DriverWalletResponse;
    assert.ok(wallet.balance > 0);
    assert.ok(wallet.movements.some((m) => m.type === 'topup'));
  },

  // 28 novembre : demande de recharge -- en attente, le solde ne bouge pas.
  createWalletRequest: async () => {
    const { session } = await approvedDriverSession('wallet-request');
    const client = clientFor(session.accessToken);
    const before = (await client.request('driverWallet')) as http.DriverWalletResponse;
    const after = (await client.request('createWalletRequest', { body: { type: 'topup', amount: 5000 } })) as http.DriverWalletResponse;
    assert.equal(after.balance, before.balance);
    assert.equal(after.requests[0]?.state, 'pending');
    assert.equal(after.requests[0]?.amount, 5000);
  },

  // 15 novembre : selfie de contrôle -- l'état, puis le dépôt d'une image.
  driverSelfie: async () => {
    const { session } = await approvedDriverSession('selfie-status');
    const status = (await clientFor(session.accessToken).request('driverSelfie')) as http.GetDriverSelfieResponse;
    assert.equal(typeof status.due, 'boolean');
    assert.ok(status.intervalHours > 0);
  },

  uploadDriverSelfie: async () => {
    const { session } = await approvedDriverSession('selfie-upload');
    const form = uploadableDocumentForm();
    form.delete('documentType');
    const response = await fetch(`${ODOO_API_ROOT}/drivers/me/selfie`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
      body: form,
    });
    const body = await response.json();
    assert.equal(response.status, 201, JSON.stringify(body));
    const parsed = http.UploadDriverSelfieResponseSchema.parse(body);
    assert.equal(parsed.due, false);
    assert.equal(parsed.lastState, 'pending');
  },

  // 28 novembre : enregistrement audio du centre de sécurité (en-tête MPEG-4 `ftyp`), rejouable.
  uploadDriverAudioRecording: async () => {
    const { session } = await approvedDriverSession('audio-upload');
    const m4a = new Uint8Array([0, 0, 0, 0x1c, ...new TextEncoder().encode('ftypM4A '), ...new Array(48).fill(0)]);
    const send = async () => {
      const form = new FormData();
      form.append('contentType', 'audio/mp4');
      form.append('clientId', 'coverage-audio-1');
      form.append('recordedAt', '2026-11-28T10:00:00Z');
      form.append('durationSeconds', '12');
      form.append('file', new Blob([m4a], { type: 'audio/mp4' }), 'recording.m4a');
      const response = await fetch(`${ODOO_API_ROOT}/drivers/me/audio-recordings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${session.accessToken}` },
        body: form,
      });
      const body = await response.json();
      assert.equal(response.status, 201, JSON.stringify(body));
      return http.UploadDriverAudioRecordingResponseSchema.parse(body);
    };
    const first = await send();
    const replay = await send();
    assert.equal(replay.id, first.id);
  },

  listDriverDocuments: async () => {
    const { session } = await approvedDriverSession('list-documents');
    await fetch(`${ODOO_API_ROOT}/driver/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
      body: uploadableDocumentForm(),
    });
    const listed = (await clientFor(session.accessToken).request('listDriverDocuments')) as http.ListDriverDocumentsResponse;
    assert.ok(Array.isArray(listed.documents));
    assert.ok(listed.documents.some((d) => d.documentType === 'id_card'));
  },

  driverDocumentSignedUrl: async () => {
    const { session } = await approvedDriverSession('document-signed-url');
    const uploadResponse = await fetch(`${ODOO_API_ROOT}/driver/documents`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.accessToken}` },
      body: uploadableDocumentForm(),
    });
    const uploadBody = await uploadResponse.json();
    assert.equal(uploadResponse.status, 201, JSON.stringify(uploadBody));
    const uploaded = http.UploadDriverDocumentResponseSchema.parse(uploadBody);

    const signed = (await clientFor(session.accessToken).request('driverDocumentSignedUrl', {
      pathParams: { id: String(uploaded.id) },
    })) as http.DriverDocumentSignedUrlResponse;
    assert.ok(signed.url.startsWith('http'));
    assert.ok(signed.expiresIn > 0);
  },
};

/** JPEG minimal (en-tête magique seul, `services/storage.py::sniff_mime_type` ne lit que ça) --
 * un fichier réel, pas un texte déguisé : le contrôleur vérifie le type MIME réel, pas seulement
 * l'extension (critère 4 de L1-05). */
async function uploadClientPhoto(accessToken: string): Promise<http.SetMyPhotoResponse> {
  const form = uploadableDocumentForm();
  form.delete('documentType');
  const response = await fetch(`${ODOO_API_ROOT}/me/photo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return http.SetMyPhotoResponseSchema.parse(body);
}

function uploadableDocumentForm(): FormData {
  const jpegMagicBytes = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
  const form = new FormData();
  form.set('documentType', 'id_card');
  form.set('contentType', 'image/jpeg');
  form.set('file', new Blob([jpegMagicBytes], { type: 'image/jpeg' }), 'piece.jpg');
  return form;
}

// --- Vérification de complétude (critère 6) -----------------------------------------------
// Toute clé de HTTP_ENDPOINTS doit apparaître ici, soit dans EXERCISES, soit dans
// NOT_YET_IMPLEMENTED -- jamais dans aucun des deux (silencieusement oublié), jamais dans les
// deux (contradiction). Échoue au CHARGEMENT du module, avant qu'un seul test ne s'exécute --
// comme _ACTION_BY_TRANSITION le fait pour L4-10.
for (const name of Object.keys(http.HTTP_ENDPOINTS) as EndpointName[]) {
  const exercised = name in EXERCISES;
  const excluded = name in NOT_YET_IMPLEMENTED;
  if (!exercised && !excluded) {
    throw new Error(
      `C-01, critère 6 : l'endpoint "${name}" n'a ni fonction d'exercice (EXERCISES) ni exclusion ` +
        'documentée (NOT_YET_IMPLEMENTED) dans test/http-contract/endpoint-coverage.test.ts. Un ' +
        "endpoint ajouté au contrat sans son test doit faire échouer cette suite -- c'est ce qui " +
        'vient de se produire, à corriger avant de fusionner.'
    );
  }
  if (exercised && excluded) {
    throw new Error(`C-01, critère 6 : "${name}" est à la fois exercé et exclu -- contradiction à résoudre.`);
  }
}

describe('C-01 critère 6 -- chaque endpoint appelé contre le vrai Odoo, réponse validée par son propre schéma', () => {
  for (const [name, exercise] of Object.entries(EXERCISES) as [EndpointName, () => Promise<void>][]) {
    test(name, exercise);
  }

  describe('endpoints non implémentés -- exclusion documentée, vérifiée plutôt que supposée', () => {
    for (const [name, reason] of Object.entries(NOT_YET_IMPLEMENTED) as [EndpointName, string][]) {
      test(`${name} : ${reason}`, async () => {
        const descriptor = http.HTTP_ENDPOINTS[name];
        const path = descriptor.path.replace('{id}', randomUUID());
        const response = await fetch(`${ODOO_HTTP_ROOT}${path}`, { method: descriptor.method });
        // 404 aujourd'hui : si ce n'est plus vrai, l'endpoint a été implémenté sans que cette
        // liste n'ait été mise à jour -- la suite doit le signaler, pas le passer sous silence.
        assert.equal(
          response.status,
          404,
          `"${name}" ne répond plus 404 -- retirer son entrée de NOT_YET_IMPLEMENTED et lui ` +
            'écrire une fonction dans EXERCISES (C-01, critère 6).'
        );
      });
    }
  });
});
