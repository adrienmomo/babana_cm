// Racine de la configuration ESLint du monorepo (L0-03). Porte les deux règles de frontière de
// amoa/04-monorepo-et-services.md §8 qui touchent au lot de cette nuit -- vérifiées
// mécaniquement, pas seulement en revue de code (CLAUDE.md, "Frontières, vérifiées par le
// lint"). apps/client/.eslintrc.js et apps/driver/.eslintrc.js n'ont plus `root: true` pour se
// combiner avec cette configuration plutôt que de l'ignorer.
const MAP_SDK_IMPORT_MESSAGE =
  "apps/* n'importe aucun SDK de carte directement -- seulement @babana/maps (C3, D13).";
const MAP_SDK_IMPORT_MESSAGE_INSIDE_PACKAGE =
  "Aucun fichier de @babana/maps hors de src/providers/ n'importe le SDK directement -- l'interface publique doit en rester indépendante (C3, L6-01).";

// I18N-EN (20 décembre) : tout texte affiché passe par `t()` de @babana/i18n. Un texte écrit en dur
// dans le JSX, ou en littéral dans un attribut qui s'affiche, resterait en français dans l'app
// anglaise -- le test de complétude ne le verrait pas, il ne lit que les appels à `t()`. Un nom
// propre (« Babana », « WhatsApp ») s'écrit `{'Babana'}`. Les tests en sont exemptés (écrans factices).
const UNTRANSLATED_TEXT_MESSAGE = "Texte affiché sans traduction : passer par t('…') de @babana/i18n (I18N-EN).";
const UNTRANSLATED_TEXT_RULES = [
  { selector: 'JSXText[value=/[a-zà-ÿ]{2}/]', message: UNTRANSLATED_TEXT_MESSAGE },
  {
    selector:
      'JSXAttribute[name.name=/^(title|label|placeholder|accessibilityLabel|accessibilityHint|confirmLabel|subtitle|detail|message|author|text)$/] > Literal[value=/[a-zà-ÿ]{2}/]',
    message: UNTRANSLATED_TEXT_MESSAGE,
  },
];

module.exports = {
  root: true,
  overrides: [
    {
      files: ['apps/**/*.{js,jsx,ts,tsx}'],
      excludedFiles: ['apps/**/node_modules/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              { name: 'react-native-maps', message: MAP_SDK_IMPORT_MESSAGE },
              { name: 'react-native-webview', message: MAP_SDK_IMPORT_MESSAGE },
              { name: 'react-native-google-maps', message: MAP_SDK_IMPORT_MESSAGE },
              { name: 'expo-maps', message: MAP_SDK_IMPORT_MESSAGE },
              { name: '@react-native-mapbox-gl/maps', message: MAP_SDK_IMPORT_MESSAGE },
            ],
          },
        ],
        // Écran blanc (4 décembre) : une animation d'entrée, de sortie ou de mise en page Reanimated
        // part d'un état caché et ne montre l'élément que si elle s'exécute -- animations du système
        // coupées, la feuille d'accueil du client restait hors écran. Aucun élément ne dépend d'une
        // animation pour être visible (`src/motion.ts`, `test/config/no-layout-animations.test.ts`) ;
        // une entrée passe par `Appear` de @babana/ui, qui part toujours d'un état visible (MOTION).
        'no-restricted-syntax': [
          'error',
          {
            selector: "JSXAttribute[name.name=/^(entering|exiting|layout)$/]",
            message:
              "Pas d'animation d'entrée, de sortie ou de mise en page : un élément ne doit jamais attendre une animation pour être visible (écran blanc du 4 décembre). Une entrée passe par `Appear` (@babana/ui).",
          },
          ...UNTRANSLATED_TEXT_RULES,
        ],
      },
    },
    {
      // I18N-EN : les tests des apps rendent des écrans factices (« sign-in-screen », « Accueil ») ;
      // la règle du texte non traduit ne les concerne pas -- seule celle des animations reste.
      files: ['apps/**/__tests__/**/*.{ts,tsx}'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "JSXAttribute[name.name=/^(entering|exiting|layout)$/]",
            message:
              "Pas d'animation d'entrée, de sortie ou de mise en page : un élément ne doit jamais attendre une animation pour être visible (écran blanc du 4 décembre).",
          },
        ],
      },
    },
    {
      // I18N-EN : même règle pour les composants partagés des deux apps.
      files: ['packages/ui/src/**/*.tsx'],
      excludedFiles: ['**/__tests__/**'],
      rules: {
        'no-restricted-syntax': [
          'error',
          {
            selector: "JSXAttribute[name.name=/^(entering|exiting|layout)$/]",
            message:
              "Pas d'animation d'entrée, de sortie ou de mise en page : un élément ne doit jamais attendre une animation pour être visible (écran blanc du 4 décembre). Une entrée passe par `Appear`.",
          },
          ...UNTRANSLATED_TEXT_RULES,
        ],
      },
    },
    {
      // L6-01, critère d'acceptation 2 et spécification ("règle de lint interdisant l'import du
      // SDK hors de packages/maps/src/providers/") : la frontière ne protège pas seulement
      // apps/* (override ci-dessus), elle protège aussi l'intérieur même du paquet -- rien dans
      // types.ts, MapView.tsx, navigation.ts, places.ts ou index.ts ne doit connaître le SDK, ce
      // qui est ce qui rend un second fournisseur (providers/empty/, critère 5) capable de
      // compiler sans jamais toucher react-native-maps.
      files: ['packages/maps/src/**/*.{ts,tsx}'],
      excludedFiles: ['packages/maps/src/providers/**', 'packages/maps/src/**/node_modules/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            paths: [
              { name: 'react-native-maps', message: MAP_SDK_IMPORT_MESSAGE_INSIDE_PACKAGE },
              { name: 'react-native-webview', message: MAP_SDK_IMPORT_MESSAGE_INSIDE_PACKAGE },
              { name: 'react-native-google-maps', message: MAP_SDK_IMPORT_MESSAGE_INSIDE_PACKAGE },
              { name: 'expo-maps', message: MAP_SDK_IMPORT_MESSAGE_INSIDE_PACKAGE },
              { name: '@react-native-mapbox-gl/maps', message: MAP_SDK_IMPORT_MESSAGE_INSIDE_PACKAGE },
            ],
          },
        ],
      },
    },
    {
      // services/realtime n'existe pas encore avec sa propre configuration ESLint ce soir
      // (arrive avec L0-04) ; la règle est posée maintenant pour s'appliquer dès sa création,
      // exactement comme le tableau des frontières de CLAUDE.md l'exige.
      files: ['services/realtime/**/*.{js,ts}'],
      excludedFiles: ['services/realtime/**/node_modules/**'],
      rules: {
        'no-restricted-imports': [
          'error',
          {
            patterns: [
              {
                group: ['@babana/ui', '@babana/maps', '**/apps/*', '../apps/*', '../../apps/*'],
                message: "services/realtime ne dépend d'aucun paquet de apps/* (le service ne sait rien de l'interface).",
              },
            ],
          },
        ],
      },
    },
  ],
};
