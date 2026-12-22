import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { HTTP_ENDPOINTS, IMPLICIT_ERRORS, IMPLICIT_AUTHENTICATED_ERRORS } from '../src/http/index';
import { ErrorCode, ERROR_HTTP_STATUS, ERROR_DESCRIPTION } from '../src/http/errors';
import { NearbyDriverSchema, OnlineBlockerCodes } from '../src/http/driver';

describe('critère 3 — chaque endpoint a un exemple de requête et de réponse valides contre son schéma', () => {
  for (const [name, endpoint] of Object.entries(HTTP_ENDPOINTS)) {
    test(`${name}: exemple de réponse valide`, () => {
      assert.doesNotThrow(() => endpoint.responseSchema.parse(endpoint.responseExample));
    });

    if (endpoint.requestSchema) {
      test(`${name}: exemple de requête valide`, () => {
        assert.doesNotThrow(() => endpoint.requestSchema!.parse(endpoint.requestExample));
      });
    } else {
      test(`${name}: pas de corps de requête (GET sans body)`, () => {
        assert.equal(endpoint.requestExample, null);
      });
    }
  }
});

describe('critère 4 — catalogue d\'erreurs exhaustif', () => {
  test('ERROR_HTTP_STATUS couvre tous les codes de ErrorCode', () => {
    assert.deepEqual(Object.keys(ERROR_HTTP_STATUS).sort(), [...ErrorCode.options].sort());
  });

  test('ERROR_DESCRIPTION couvre tous les codes de ErrorCode', () => {
    assert.deepEqual(Object.keys(ERROR_DESCRIPTION).sort(), [...ErrorCode.options].sort());
  });

  test('chaque code d\'erreur déclaré par un endpoint appartient au catalogue', () => {
    for (const [name, endpoint] of Object.entries(HTTP_ENDPOINTS)) {
      for (const code of endpoint.errors) {
        assert.ok(
          (ErrorCode.options as readonly string[]).includes(code),
          `${name} référence un code hors catalogue : ${code}`
        );
      }
    }
  });

  test('le catalogue minimal exigé par la spécification est présent', () => {
    const required = [
      'DRIVER_ALREADY_TAKEN',
      'RIDE_INVALID_TRANSITION',
      'NO_DRIVER_AVAILABLE',
      'QUOTE_EXPIRED',
      'PHONE_ALREADY_VERIFIED',
      'TOKEN_EXPIRED',
      'DRIVER_NOT_APPROVED',
    ];
    for (const code of required) {
      assert.ok((ErrorCode.options as readonly string[]).includes(code), `code requis manquant : ${code}`);
    }
  });

  test('IMPLICIT_ERRORS et IMPLICIT_AUTHENTICATED_ERRORS appartiennent au catalogue', () => {
    for (const code of [...IMPLICIT_ERRORS, ...IMPLICIT_AUTHENTICATED_ERRORS]) {
      assert.ok((ErrorCode.options as readonly string[]).includes(code));
    }
  });
});

describe('authentification — seuls les endpoints de connexion sont publics', () => {
  test('seuls Google (transitoire) et OTP ont requiresAuth = false', () => {
    const publicEndpoints = Object.entries(HTTP_ENDPOINTS).filter(([, e]) => !e.requiresAuth);
    assert.deepEqual(publicEndpoints.map(([name]) => name), ['authGoogle', 'authOtpRequest', 'authOtpVerify']);
  });
});

describe('C2b — nearby.drivers ne dépasse jamais le minimum de données personnelles', () => {
  test('un chauffeur proche n’est qu’une position arrondie et une distance', () => {
    assert.doesNotThrow(() => NearbyDriverSchema.parse({ position: { latitude: 4.05, longitude: 9.76 }, distanceMeters: 300 }));
  });

  test('rejette toute donnée du chauffeur (identifiant, prénom, photo, note, gamme)', () => {
    for (const extra of [
      { driverId: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b' },
      { firstName: 'Paul' },
      { photoUrl: null },
      { rating: 4.8 },
      { motorcycleClass: 'standard' },
      { fullName: 'Paul Mbarga' },
    ]) {
      assert.throws(
        () => NearbyDriverSchema.parse({ position: { latitude: 4.05, longitude: 9.76 }, distanceMeters: 300, ...extra }),
        JSON.stringify(extra)
      );
    }
  });

  // Le plafond à 5 chauffeurs est couvert côté message WebSocket
  // (packages/contracts/test/realtime.test.ts, NearbyDriversMessageSchema) : `GET /drivers/nearby`
  // n'existe plus dans HTTP_ENDPOINTS, retiré du contrat sans avoir jamais été implémenté
  // (amoa/questions/C-01R.md §1).
});

describe('QUOTE_EXPIRED — une estimation expirée doit être refusée par /rides (critère métier de C-01)', () => {
  test('le schéma de réponse de /quote porte une date d\'expiration', () => {
    const endpoint = HTTP_ENDPOINTS.quote;
    const parsed = endpoint.responseSchema.parse(endpoint.responseExample);
    assert.ok('expiresAt' in parsed);
  });

  test('QUOTE_EXPIRED fait partie des erreurs possibles de POST /rides', () => {
    assert.ok(HTTP_ENDPOINTS.createRide.errors.includes('QUOTE_EXPIRED'));
  });
});

describe('indication de prise en charge (pickupNote) -- l’adresse formelle n’existe presque pas à Douala', () => {
  const schema = HTTP_ENDPOINTS.createRide.requestSchema;
  const quoteId = '7c9e2a1b-3d4e-4f5a-9b8c-1d2e3f4a5b6c';

  test('facultative : une commande sans indication reste valide', () => {
    assert.ok(schema.safeParse({ quoteId }).success);
  });

  test('un repère court est accepté, débarrassé de ses espaces', () => {
    const parsed = schema.parse({ quoteId, pickupNote: '  Devant la pharmacie du rond-point  ' });
    assert.equal(parsed.pickupNote, 'Devant la pharmacie du rond-point');
  });

  test('au-delà de 140 caractères, ou vide, refusé', () => {
    assert.equal(schema.safeParse({ quoteId, pickupNote: 'x'.repeat(141) }).success, false);
    assert.equal(schema.safeParse({ quoteId, pickupNote: '   ' }).success, false);
  });
});

describe('dispatchRide -- la course part au chauffeur disponible le plus proche, jamais choisi par le client', () => {
  const endpoint = HTTP_ENDPOINTS.dispatchRide;

  test('POST /rides/{id}/dispatch, authentifié, sans désignation de chauffeur dans le corps', () => {
    assert.equal(endpoint.method, 'POST');
    assert.equal(endpoint.path, '/api/v1/rides/{id}/dispatch');
    assert.equal(endpoint.requiresAuth, true);
    // Un corps qui tenterait de désigner un chauffeur est refusé : le choix appartient au serveur.
    assert.equal(endpoint.requestSchema.safeParse({ driverId: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b' }).success, false);
    assert.ok(endpoint.requestSchema.safeParse({}).success);
  });

  test('« aucun chauffeur disponible » est une issue prévue, pas une panne', () => {
    assert.ok((endpoint.errors as readonly string[]).includes('NO_DRIVER_AVAILABLE'));
  });
});

describe('course directe (27 novembre) -- le chauffeur saisit un client pris dans la rue', () => {
  const book = HTTP_ENDPOINTS.createDirectRide;
  const quoteId = '7c9e2a1b-3d4e-4f5a-9b8c-1d2e3f4a5b6c';

  test('réservée au chauffeur authentifié, sur ses propres routes', () => {
    assert.equal(book.path, '/api/v1/drivers/me/direct/rides');
    assert.equal(HTTP_ENDPOINTS.directQuote.path, '/api/v1/drivers/me/direct/quote');
    assert.ok(book.requiresAuth && HTTP_ENDPOINTS.directQuote.requiresAuth);
  });

  test('le nom du client est obligatoire, débarrassé de ses espaces, 60 caractères au plus', () => {
    assert.equal(book.requestSchema.parse({ quoteId, clientName: '  Mama Rose ' }).clientName, 'Mama Rose');
    assert.equal(book.requestSchema.safeParse({ quoteId }).success, false);
    assert.equal(book.requestSchema.safeParse({ quoteId, clientName: '   ' }).success, false);
    assert.equal(book.requestSchema.safeParse({ quoteId, clientName: 'x'.repeat(61) }).success, false);
  });

  test('aucun numéro de téléphone ne peut être transmis', () => {
    assert.ok(!('clientPhoneNumber' in book.requestSchema.shape));
  });

  test('la course naît « Sur place », et les refus du passage en ligne restent possibles', () => {
    assert.equal(book.responseExample.state, 'assigned');
    for (const code of ['INSUFFICIENT_BALANCE', 'SELFIE_REQUIRED', 'DRIVER_HAS_ACTIVE_RIDE'] as const) {
      assert.ok((book.errors as readonly string[]).includes(code), code);
    }
  });

  test('l’estimation directe n’a pas de prise en charge', () => {
    const example = HTTP_ENDPOINTS.directQuote.responseExample;
    assert.equal(example.breakdown.approachFare, 0);
    assert.equal(example.approachDistanceMeters, 0);
  });
});

describe('11 décembre — le nom du client (POST /me/name)', () => {
  const schema = HTTP_ENDPOINTS.setMyName.requestSchema;

  test('le nom est coupé de ses espaces de bord', () => {
    assert.deepEqual(schema.parse({ displayName: '  Amina Ndjock ' }), { displayName: 'Amina Ndjock' });
  });

  test('un numéro de téléphone, un nom vide ou trop court ne sont pas des noms', () => {
    for (const displayName of ['+237691234567', '   ', 'A', '12', 'x'.repeat(61)]) {
      assert.equal(schema.safeParse({ displayName }).success, false, displayName);
    }
  });

  test('les lettres accentuées sont des lettres', () => {
    assert.equal(schema.safeParse({ displayName: 'Éloïse' }).success, true);
  });

  test('un chauffeur ne change pas son nom : NAME_NOT_EDITABLE, 403', () => {
    assert.ok(HTTP_ENDPOINTS.setMyName.errors.includes('NAME_NOT_EDITABLE'));
    assert.equal(ERROR_HTTP_STATUS.NAME_NOT_EDITABLE, 403);
  });
});

describe('I18N-EN — la langue du profil', () => {
  test('POST /me/language : fr ou en, répond le profil à jour', () => {
    const endpoint = HTTP_ENDPOINTS.setMyLanguage;
    assert.equal(endpoint.method, 'POST');
    assert.equal(endpoint.path, '/api/v1/me/language');
    assert.equal(endpoint.responseSchema, HTTP_ENDPOINTS.me.responseSchema);
    assert.deepEqual(endpoint.requestSchema.parse({ language: 'en' }), { language: 'en' });
    for (const language of ['de', 'EN', '', null]) {
      assert.equal(endpoint.requestSchema.safeParse({ language }).success, false, String(language));
    }
  });

  test('le profil porte la langue ; un serveur antérieur qui ne la donne pas reste lisible', () => {
    const schema = HTTP_ENDPOINTS.me.responseSchema;
    assert.equal(schema.parse({ ...HTTP_ENDPOINTS.me.responseExample, language: 'en' }).language, 'en');
    assert.equal(schema.parse(HTTP_ENDPOINTS.me.responseExample).language, undefined);
  });

  test('la demande de code peut dire la langue du téléphone, sans y être obligée', () => {
    const schema = HTTP_ENDPOINTS.authOtpRequest.requestSchema;
    const base = { phoneNumber: '+237691234567', role: 'client' };
    assert.equal(schema.safeParse(base).success, true);
    assert.equal(schema.safeParse({ ...base, language: 'en' }).success, true);
    assert.equal(schema.safeParse({ ...base, language: 'es' }).success, false);
  });
});

describe('13 décembre — la photo de profil', () => {
  test('le client change sa photo : POST /me/photo, multipart, répond le profil à jour', () => {
    const endpoint = HTTP_ENDPOINTS.setMyPhoto;
    assert.equal(endpoint.method, 'POST');
    assert.equal(endpoint.path, '/api/v1/me/photo');
    assert.equal(endpoint.requestSchema, null);
    assert.equal(endpoint.responseSchema, HTTP_ENDPOINTS.me.responseSchema);
  });

  test("un chauffeur la dépose comme une pièce : PHOTO_NOT_EDITABLE, 403 ; le type réel d'abord", () => {
    assert.ok(HTTP_ENDPOINTS.setMyPhoto.errors.includes('PHOTO_NOT_EDITABLE'));
    assert.ok(HTTP_ENDPOINTS.setMyPhoto.errors.includes('DOCUMENT_TYPE_MISMATCH'));
    assert.equal(ERROR_HTTP_STATUS.PHOTO_NOT_EDITABLE, 403);
  });

  test('un passager complet est facultatif et son accès requiert une authentification', () => {
    const endpoint = HTTP_ENDPOINTS.ridePassenger;
    assert.equal(endpoint.requiresAuth, true);
    assert.equal(endpoint.method, 'GET');
    const order = HTTP_ENDPOINTS.createRide;
    assert.ok(order.requestSchema.safeParse(order.requestExample).success);
    assert.ok(order.requestSchema.safeParse({ ...order.requestExample, passenger: endpoint.responseExample }).success);
    for (const passenger of [null, {}, { name: 'Awa', phone: '+237123' }]) {
      assert.equal(order.requestSchema.safeParse({ ...order.requestExample, passenger }).success, false);
    }
  });

  test('le chauffeur affecté lit la photo de son client pendant la course, `null` hors de la course', () => {
    const endpoint = HTTP_ENDPOINTS.rideClientPhoto;
    assert.equal(endpoint.method, 'GET');
    assert.equal(endpoint.path, '/api/v1/rides/{id}/client-photo');
    assert.equal(endpoint.responseSchema.parse({ photoUrl: null }).photoUrl, null);
    assert.equal(endpoint.responseSchema.safeParse({ photoUrl: 'pas une adresse' }).success, false);
    assert.equal(endpoint.responseSchema.safeParse({ photoUrl: null, name: 'Amina' }).success, false);
    assert.ok(endpoint.errors.includes('RIDE_NOT_FOUND'));
    assert.ok(endpoint.errors.includes('DRIVER_NOT_IN_PROPOSAL'));
  });

  test('pas de course sans photo de profil : PROFILE_PHOTO_REQUIRED, 403, passage en ligne et course directe', () => {
    assert.ok((OnlineBlockerCodes as readonly string[]).includes('PROFILE_PHOTO_REQUIRED'));
    assert.ok(HTTP_ENDPOINTS.setAvailability.errors.includes('PROFILE_PHOTO_REQUIRED'));
    assert.ok(HTTP_ENDPOINTS.createDirectRide.errors.includes('PROFILE_PHOTO_REQUIRED'));
    assert.equal(ERROR_HTTP_STATUS.PROFILE_PHOTO_REQUIRED, 403);
  });
});
