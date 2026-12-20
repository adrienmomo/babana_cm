import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { makeStyles, TextField } from './theme';
import { t, useLocale } from '@babana/i18n';

/**
 * Recherche de lieu par texte (L6-06, second des deux moyens de désignation -- complément du
 * déplacement de carte sous réticule, jamais le chemin principal : l'adresse formelle n'existe
 * quasiment pas à Douala). Composant de saisie autonome : il ne connaît pas le point
 * actuellement désigné, seulement `onSelect` -- l'écran reste la seule source de vérité pour
 * « quel point est actif » et pour son libellé courant, affiché ailleurs (jamais dans ce champ,
 * qui redevient vide après une sélection).
 *
 * Partagé par les deux apps depuis la course directe (27 novembre, le chauffeur désigne la
 * destination de son client) : la recherche elle-même est fournie par l'app (celle de
 * `@babana/maps`) -- ce paquet ne dépend d'aucun fournisseur de carte (D13).
 */
export interface PlaceSearchResult {
  label: string;
  position: { latitude: number; longitude: number };
  /** Seconde ligne (quartier, ville), quand la recherche la donne (10 décembre). */
  address?: string;
}

export interface PlaceSearchFieldProps {
  placeholder: string;
  search: (query: string) => Promise<PlaceSearchResult[]>;
  onSelect: (point: PlaceSearchResult) => void;
  /** Injectable pour les tests -- une vraie temporisation par défaut. */
  wait?: (ms: number) => Promise<void>;
}

const SEARCH_DEBOUNCE_MS = 400;
/** En dessous, aucune recherche ne part : l'écran montre ses suggestions sans saisie à la place. */
export const PLACE_SEARCH_MIN_QUERY_LENGTH = 3;

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export type PlaceSearchOutcome = 'none' | 'empty' | 'failed';

export interface PlaceSearchState {
  results: PlaceSearchResult[];
  searching: boolean;
  /** Ce que la dernière recherche terminée a donné, pour le dire : rien trouvé n'est pas une panne
   * (constaté le 22 octobre, Google refusait la recherche et l'écran restait muet). */
  outcome: PlaceSearchOutcome;
}

/**
 * La recherche texte, sans son champ (10 décembre) : temporisée, à partir de
 * `PLACE_SEARCH_MIN_QUERY_LENGTH` caractères, et toujours la réponse de la dernière saisie. Partagée
 * par `PlaceSearchField` et par l'écran « Votre trajet » de l'app Client, qui a ses propres champs.
 */
export function usePlaceSearch(
  query: string,
  search: (query: string) => Promise<PlaceSearchResult[]>,
  wait: (ms: number) => Promise<void> = defaultWait
): PlaceSearchState {
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [outcome, setOutcome] = useState<PlaceSearchOutcome>('none');
  // Identifie la recherche la plus récente : une réponse en retard d'une requête abandonnée ne
  // doit jamais écraser le résultat d'une requête plus récente (l'utilisateur tape vite, le
  // réseau mobile est lent et inégal -- CLAUDE.md, "le réseau mobile est intermittent").
  const requestId = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < PLACE_SEARCH_MIN_QUERY_LENGTH) {
      ++requestId.current;
      setResults([]);
      setSearching(false);
      setOutcome('none');
      return;
    }

    const thisRequest = ++requestId.current;
    let cancelled = false;
    setSearching(true);

    (async () => {
      // Un appel réseau par frappe enverrait des dizaines de requêtes pour un seul mot tapé, sur
      // un forfait de données compté -- même raisonnement que le géocodage inverse au relâchement
      // du geste de carte, appliqué ici à la saisie.
      await wait(SEARCH_DEBOUNCE_MS);
      if (cancelled || requestId.current !== thisRequest) return;
      try {
        const found = await search(trimmed);
        if (!cancelled && requestId.current === thisRequest) {
          setResults(found);
          setOutcome(found.length === 0 ? 'empty' : 'none');
        }
      } catch {
        if (!cancelled && requestId.current === thisRequest) {
          setResults([]);
          setOutcome('failed');
        }
      } finally {
        if (!cancelled && requestId.current === thisRequest) setSearching(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [query, search, wait]);

  return { results, searching, outcome };
}

export function PlaceSearchField({ placeholder, search, onSelect, wait = defaultWait }: PlaceSearchFieldProps) {
  const styles = useStyles();
  useLocale();
  const [query, setQuery] = useState('');
  const { results, searching, outcome } = usePlaceSearch(query, search, wait);

  function handleSelect(result: PlaceSearchResult) {
    setQuery('');
    onSelect({ position: result.position, label: result.label });
  }

  return (
    <View style={styles.container}>
      <TextField
        style={styles.input}
        placeholder={placeholder}
        value={query}
        onChangeText={setQuery}
        accessibilityLabel={placeholder}
      />
      {searching ? <ActivityIndicator style={styles.spinner} size="small" /> : null}
      {results.length > 0 ? (
        <FlatList
          style={styles.results}
          data={results}
          keyExtractor={(item, index) => `${item.label}-${index}`}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item, index }) => (
            <Pressable testID={`place-result-${index}`} style={styles.resultRow} onPress={() => handleSelect(item)}>
              <Text numberOfLines={1}>{item.label}</Text>
            </Pressable>
          )}
        />
      ) : null}
      {!searching && outcome === 'failed' ? (
        <Text testID="place-search-error" style={styles.notice}>
          {t('Recherche indisponible pour l’instant. Désignez le point sur la carte.')}
        </Text>
      ) : null}
      {!searching && outcome === 'empty' ? (
        <Text testID="place-search-empty" style={styles.notice}>
          {t('Aucun lieu trouvé. Essayez un repère proche, ou désignez le point sur la carte.')}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  container: {
    position: 'relative',
  },
  input: {
    borderWidth: 1,
    borderColor: c.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: c.surface,
  },
  spinner: {
    position: 'absolute',
    right: 12,
    top: 10,
  },
  results: {
    maxHeight: 180,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.borderStrong,
    borderTopWidth: 0,
    borderBottomLeftRadius: 8,
    borderBottomRightRadius: 8,
  },
  notice: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: c.muted,
  },
  resultRow: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: c.border,
  },
}));
