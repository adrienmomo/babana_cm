import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { createNavigationContainerRef, NavigationContainer, useNavigation } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AuthGate, PlaceholderScreen, type SessionState } from '@babana/navigation';
import { Avatar, makeStyles } from '@babana/ui';
import { ApiError, type AuthState, type AuthUser } from '@babana/api-client';
import { apiClient, authClient, onSessionLost } from '../auth';
import { languagePreference } from '../language';
import { t, useLocale } from '@babana/i18n';
import { APP_NAME } from '../brand';
import { bootstrap } from '../bootstrap';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { RideChatNotice } from '../components/RideChat';
import { WebDemoBanner } from '../components/WebDemoBanner';
import { SignInScreen } from '../screens/SignInScreen';
import { NameScreen } from '../screens/NameScreen';
import { loadNamePending, rememberNamePending } from '../namePending';
import { HomeScreen } from '../screens/HomeScreen';
import { QuoteScreen } from '../screens/QuoteScreen';
import { TripScreen } from '../screens/TripScreen';
import { WaitingScreen } from '../screens/WaitingScreen';
import { TrackingScreen } from '../screens/TrackingScreen';
import { AddStopScreen } from '../screens/AddStopScreen';
import { RideSummaryScreen } from '../screens/RideSummaryScreen';
import { AccountScreen } from '../screens/AccountScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { DeleteAccountScreen } from '../screens/DeleteAccountScreen';
import { HelpScreen } from '../screens/HelpScreen';
import { RideReportScreen } from '../screens/RideReportScreen';
import { PlacesScreen } from '../screens/PlacesScreen';
import { EditPlaceScreen } from '../screens/EditPlaceScreen';
import { TrustedContactsScreen } from '../screens/TrustedContactsScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { InvoiceScreen } from '../screens/InvoiceScreen';
import { ReferralScreen } from '../screens/ReferralScreen';
import { flushPendingResume, startRideResume, type ResumeNavigation } from '../rideResume';
import type { AuthParamList, ClientParamList, NameParamList } from './types';
import { SCREEN_TITLES } from './titles';
import { replaceWithRideFlow } from './transitions';
import { useNavigationTheme } from '../appearance';
import { pushRegistrar } from '../push';

const AuthStack = createNativeStackNavigator<AuthParamList>();
const ClientStack = createNativeStackNavigator<ClientParamList>();
const NameStackNavigator = createNativeStackNavigator<NameParamList>();

/**
 * Réf partagée -- `./transitions.ts` (L6-08 et suivants) l'utilise pour `reset()` sans avoir à
 * faire remonter un ref depuis un écran profondément imbriqué. Typée `ClientParamList` seulement
 * (jamais `AuthParamList`) : la garde d'authentification garantit qu'aucun de ces noms de route
 * n'est monté avant que la session ne soit authentifiée, donc jamais atteignable plus tôt.
 */
export const navigationRef = createNavigationContainerRef<ClientParamList>();

/**
 * Racine de navigation de l'app Client (L6-00). `bootstrap()` (fournisseur de
 * carte) et la relecture de la session sont faits une fois ici, avant que quoi que ce soit ne se
 * monte -- ni les écrans métier ni même l'écran de connexion n'ont à s'en soucier.
 *
 * **`GET /me` après `restore()`, plus de renouvellement proactif (D35).** `AuthClient.restore()`
 * (L6-02) relit les jetons du trousseau mais n'y a jamais persisté `user` -- après un
 * redémarrage, `state.user` est vide, sans `driverStatus`. Avant D35, aucun endpoint ne renvoyait
 * le profil : ce fichier appelait `authClient.refresh()` au démarrage, uniquement pour ce
 * profil -- un renouvellement de jeton déclenché sans qu'aucun jeton n'ait expiré, qui
 * multipliait par le nombre de démarrages les occasions de perdre une famille de jetons
 * (rotation, L1-02). `GET /me` porte le même objet utilisateur sans toucher aux jetons ;
 * `authClient.refreshUser(apiClient)` l'appelle via le client enrobé de renouvellement
 * transparent, pour que ce renouvellement redevienne ce qu'il doit être : une réaction à une
 * expiration (`TOKEN_EXPIRED`), pas un appel systématique. Hors ligne (l'exception n'est pas une
 * `ApiError`, `fetch` a levé avant d'atteindre le serveur), on continue avec la session restaurée
 * plutôt que de bloquer le démarrage -- le réseau intermittent est le cas courant (CLAUDE.md), et
 * le serveur reste de toute façon l'arbitre final de ce que l'utilisateur peut faire
 * (invariant 3).
 */
function useSession() {
  const [session, setSession] = useState<SessionState<AuthUser>>({ status: 'loading' });

  // 15 novembre : le jeton d'appareil Firebase est enregistré à chaque session établie (restaurée
  // ou nouvelle) -- notifications push, code/docs/firebase.md. Ne bloque jamais l'écran.
  useEffect(() => {
    if (session.status === 'authenticated') pushRegistrar.register().catch(() => undefined);
  }, [session.status]);

  // I18N-EN : la langue du profil reçu du serveur fait foi -- sauf un choix fait ici hors
  // connexion, qui lui est alors renvoyé.
  const serverLanguage = session.status === 'authenticated' ? session.user.language : undefined;
  useEffect(() => {
    if (session.status === 'authenticated') languagePreference.fromServer(serverLanguage).catch(() => undefined);
  }, [session.status, serverLanguage]);

  useEffect(() => {
    bootstrap();
    let cancelled = false;

    (async () => {
      // I18N-EN : la langue gardée sur ce téléphone, avant le premier écran (le splash le couvre).
      await languagePreference.restore();
      const restored = await authClient.restore();
      if (cancelled) return;
      if (!restored) {
        setSession({ status: 'unauthenticated' });
        return;
      }
      try {
        const fresh = await authClient.refreshUser(apiClient);
        // 11 décembre : ce que le serveur dit du nom, gardé pour une réouverture hors connexion.
        rememberNamePending(fresh.user.nameRequired === true);
        if (!cancelled) setSession({ status: 'authenticated', user: fresh.user });
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError) {
          // Jeton de renouvellement révoqué/expiré -- le renouvellement transparent (apiClient)
          // a déjà déclenché handleRefreshFailure() (session.ts), qui efface le trousseau et
          // appelle onSessionLost(). L'abonnement ci-dessous fera passer session à
          // 'unauthenticated'.
          return;
        }
        // Hors ligne : on continue avec l'état restauré plutôt que de bloquer le démarrage -- et
        // un nom encore à donner, d'après la dernière réponse du serveur, l'est toujours.
        const namePending = await loadNamePending();
        if (cancelled) return;
        setSession({ status: 'authenticated', user: namePending ? { ...restored.user, nameRequired: true } : restored.user });
      }
    })();

    const unsubscribe = onSessionLost(() => {
      if (!cancelled) setSession({ status: 'unauthenticated' });
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  function handleSignedIn(authState: AuthState) {
    rememberNamePending(authState.user.nameRequired === true);
    setSession({ status: 'authenticated', user: authState.user });
  }

  // 11 décembre : le nom donné -- l'accueil s'ouvre.
  function handleNamed(user: AuthUser) {
    rememberNamePending(false);
    setSession({ status: 'authenticated', user });
  }

  return { session, handleSignedIn, handleNamed };
}

function NameStack({ onNamed }: { onNamed: (user: AuthUser) => void }) {
  return (
    <NameStackNavigator.Navigator screenOptions={{ headerShown: false }}>
      <NameStackNavigator.Screen name="Name">{() => <NameScreen onNamed={onNamed} />}</NameStackNavigator.Screen>
    </NameStackNavigator.Navigator>
  );
}

function LoadingScreen() {
  return <PlaceholderScreen title={APP_NAME} task="chargement de la session" />;
}

function SignInStack({ onSignedIn }: { onSignedIn: (session: AuthState) => void }) {
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }}>
      <AuthStack.Screen name="SignIn">
        {/* La navigation authentifiée se monte via AuthGate dès que `session` change --
            rien à faire ici pour "naviguer vers Home", le sous-arbre entier est remplacé. */}
        {() => <SignInScreen onSignedIn={onSignedIn} />}
      </AuthStack.Screen>
    </AuthStack.Navigator>
  );
}

/** Avatar du client, à droite de la barre de l'accueil : ouvre son profil, d'où « Mes courses »
 * (L6-10) est désormais accessible (2 novembre). */
function ProfileHeaderButton() {
  const navigation = useNavigation<NativeStackNavigationProp<ClientParamList>>();
  const user = authClient.getUser();
  useLocale();
  return (
    <Pressable
      testID="open-profile"
      accessibilityRole="button"
      accessibilityLabel={t('Mon profil')}
      onPress={() => navigation.navigate('Account')}
      hitSlop={8}
    >
      <Avatar name={user?.displayName ?? ''} photoUrl={user?.photoUrl ?? null} size={34} testID="open-profile-avatar" />
    </Pressable>
  );
}

function ClientNavigator() {
  // I18N-EN : redessiné au changement de langue, les titres des barres suivent.
  useLocale();
  return (
    <ClientStack.Navigator
      initialRouteName="Home"
      // Sans titre explicite, la barre affiche le nom technique de la route (« Home », « Quote »).
      screenOptions={({ route }) => ({ title: t(SCREEN_TITLES[route.name]) })}
    >
      <ClientStack.Screen name="Home" component={HomeScreen} options={{ headerRight: ProfileHeaderButton }} />
      <ClientStack.Screen name="Trip" component={TripScreen} />
      <ClientStack.Screen name="Quote" component={QuoteScreen} />
      <ClientStack.Screen name="Waiting" component={WaitingScreen} />
      <ClientStack.Screen name="Tracking" component={TrackingScreen} />
      <ClientStack.Screen name="AddStop" component={AddStopScreen} />
      <ClientStack.Screen name="RideSummary" component={RideSummaryScreen} />
      <ClientStack.Screen name="Account" component={AccountScreen} />
      <ClientStack.Screen name="Settings" component={SettingsScreen} />
      <ClientStack.Screen name="DeleteAccount" component={DeleteAccountScreen} />
      <ClientStack.Screen name="Help" component={HelpScreen} />
      <ClientStack.Screen name="RideReport" component={RideReportScreen} />
      <ClientStack.Screen name="Places" component={PlacesScreen} />
      <ClientStack.Screen name="EditPlace" component={EditPlaceScreen} />
      <ClientStack.Screen name="TrustedContacts" component={TrustedContactsScreen} />
      <ClientStack.Screen name="History" component={HistoryScreen} />
      <ClientStack.Screen name="Invoice" component={InvoiceScreen} />
      <ClientStack.Screen name="Referral" component={ReferralScreen} />
    </ClientStack.Navigator>
  );
}

/** Reprise du suivi après une relance de l'app (14 novembre, `rideResume.ts`) : le suivi s'ouvre
 * par-dessus l'accueil, et « retour » y ramène, comme après une commande. L'attente (7 décembre)
 * s'ouvre comme après « Commander » : seule dans la pile (`replaceWithRideFlow`). */
const resumeNavigation: ResumeNavigation = {
  isReady: () => navigationRef.isReady(),
  currentRoute: () => navigationRef.getCurrentRoute(),
  openTracking: (params) =>
    navigationRef.reset({ index: 1, routes: [{ name: 'Home' }, { name: 'Tracking', params }] }),
  openWaiting: (params) => replaceWithRideFlow(navigationRef, params),
};

export function AppNavigator({ onSessionResolved }: { onSessionResolved?: () => void } = {}) {
  const styles = useStyles();
  const { session, handleSignedIn, handleNamed } = useSession();
  useEffect(() => startRideResume(resumeNavigation), []);
  const resolved = session.status !== 'loading';

  // Le splash animé (App) s'efface quand la session est connue -- connecté ou non.
  useEffect(() => {
    if (resolved) onSessionResolved?.();
  }, [resolved, onSessionResolved]);
  const navigationTheme = useNavigationTheme();

  return (
    <View style={styles.root}>
      {/* Avant même la connexion (L6-18) : c'est précisément l'écran où "session non
          persistée" (D39) doit se comprendre avant que quelqu'un ne ferme l'onglet et s'étonne
          d'être déconnecté au retour. No-op hors web (WebDemoBanner). */}
      <WebDemoBanner />
      <NavigationContainer ref={navigationRef} theme={navigationTheme} onReady={() => flushPendingResume(resumeNavigation)}>
        <AuthGate<AuthUser>
          session={session}
          renderLoading={() => <LoadingScreen />}
          renderSignedOut={() => <SignInStack onSignedIn={handleSignedIn} />}
          renderSignedIn={(user) =>
            // 11 décembre : tant que le serveur dit le nom manquant, cet écran seul -- aucun écran
            // métier n'est monté, et la réouverture y revient.
            user.nameRequired ? (
              <NameStack onNamed={handleNamed} />
            ) : (
            <View style={styles.signedInRoot}>
              {/* Permanent (L6-16, critère 1) : monté une fois pour toute la session authentifiée,
                  pas par écran -- un client qui change d'écran ne doit jamais perdre de vue son
                  état de connexion. */}
              <ConnectionBanner />
              <RideChatNotice />
              <ClientNavigator />
            </View>
            )
          }
        />
      </NavigationContainer>
    </View>
  );
}

const useStyles = makeStyles((_c) => ({
  root: {
    flex: 1,
  },
  signedInRoot: {
    flex: 1,
  },
}));
