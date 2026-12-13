import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { LatLng } from '@babana/maps';
// Par le point d'entrée du dossier, comme l'accueil avant ce module : les tests d'écran le doublent.
import { getCurrentPosition, locationTracker, watchPhonePosition } from '.';
import { flushLastPosition, loadLastPosition, rememberPosition } from './lastPosition';

/**
 * La position du chauffeur sur sa carte d'accueil (11 décembre) : lue et affichée en continu, en
 * ligne comme hors ligne, chaque position que le téléphone livre (`watchPhonePosition`, le même
 * abonnement GPS que la capture). Ce qui part au serveur n'en dépend pas : la capture
 * (`tracker.ts`) garde sa cadence, en ligne ou en course seulement, et n'envoie que ses propres
 * relevés du GPS.
 *
 * - `live` : la position part au serveur (en ligne, en course).
 * - `fresh` : la position affichée vient du GPS depuis l'ouverture -- sinon c'est la dernière
 *   gardée sur le téléphone (`lastPosition.ts`), montrée pour rouvrir au bon endroit, jamais
 *   envoyée. La moto est grise tant que la position n'est pas à la fois `live` et `fresh`.
 *
 * En ligne, les relevés de la capture continuent en arrière-plan et tiennent la position à jour.
 * Hors ligne, rien ne lit le GPS en arrière-plan : au retour, la position n'est plus fraîche.
 *
 * L'abonnement d'affichage ne vit que l'accueil à l'écran et l'app au premier plan. La permission
 * se demande à l'ouverture (`getCurrentPosition`), jamais ici : l'abonnement ne s'ouvre qu'après.
 * La localisation rallumée après coup le relance (`tracker.ts`, `watcher.ts::wake`).
 */
export function useDriverPosition(onScreen: boolean): {
  position: LatLng | null;
  live: boolean;
  fresh: boolean;
  /** Précision de la dernière position du téléphone, en mètres (13 décembre) ; `null` tant
   * qu'aucune ne l'a dite (position gardée, lecture ponctuelle). */
  accuracyMeters: number | null;
} {
  const [position, setPosition] = useState<LatLng | null>(null);
  const [accuracyMeters, setAccuracyMeters] = useState<number | null>(null);
  const [fresh, setFresh] = useState(false);
  const [live, setLive] = useState(() => locationTracker.getState() !== 'offline');
  const [foreground, setForeground] = useState(() => AppState.currentState !== 'background');
  const [opened, setOpened] = useState(false);
  const freshNow = useRef(false);
  // Tenu à jour par l'abonnement lui-même : l'arrière-plan peut arriver avant le rendu suivant.
  const liveNow = useRef(live);

  useEffect(() => {
    let cancelled = false;
    // Une position du GPS : affichée, fraîche, et gardée sur le téléphone pour la prochaine fois.
    const take = (fix: LatLng & { accuracyMeters?: number }) => {
      if (cancelled) return;
      freshNow.current = true;
      setFresh(true);
      setPosition({ latitude: fix.latitude, longitude: fix.longitude });
      if (fix.accuracyMeters !== undefined) setAccuracyMeters(fix.accuracyMeters);
      rememberPosition({ latitude: fix.latitude, longitude: fix.longitude });
    };
    loadLastPosition().then((saved) => {
      if (!cancelled && saved && !freshNow.current) setPosition(saved);
    });
    getCurrentPosition().then(
      (fix) => {
        if (fix) take(fix);
        if (!cancelled) setOpened(true);
      },
      () => {
        if (!cancelled) setOpened(true);
      }
    );
    const offFix = locationTracker.subscribeFix(take);
    const offState = locationTracker.subscribeState((state) => {
      liveNow.current = state !== 'offline';
      setLive(liveNow.current);
    });
    const appState = AppState.addEventListener('change', (next) => {
      const background = next === 'background';
      setForeground(!background);
      if (!background) return;
      flushLastPosition();
      // Hors ligne, plus aucun relevé jusqu'au retour : la position affichée vieillit.
      if (!liveNow.current) {
        freshNow.current = false;
        setFresh(false);
      }
    });
    return () => {
      cancelled = true;
      offFix();
      offState();
      appState.remove();
    };
  }, []);

  useEffect(() => {
    if (!opened || !onScreen || !foreground) return undefined;
    return watchPhonePosition((fix) => {
      freshNow.current = true;
      setFresh(true);
      setPosition({ latitude: fix.latitude, longitude: fix.longitude });
      if (fix.accuracyMeters !== undefined) setAccuracyMeters(fix.accuracyMeters);
      rememberPosition({ latitude: fix.latitude, longitude: fix.longitude });
    });
  }, [opened, onScreen, foreground]);

  return { position, live, fresh, accuracyMeters };
}
