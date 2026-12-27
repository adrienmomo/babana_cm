/* global jest */
// Voir jest.config.js : animations Reanimated jouables sous Jest.
require('react-native-reanimated').setUpTests();
// Feuilles glissées (27 décembre) : les gestes et la feuille sans module natif.
require('react-native-gesture-handler/jestSetup');
// Le mock fourni n'est pas marqué ES : sans `__esModule`, l'import par défaut recevrait l'objet entier.
jest.mock('@gorhom/bottom-sheet', () => ({ __esModule: true, ...require('@gorhom/bottom-sheet/mock') }));

// I18N-EN : les suites parlent français, comme le téléphone d'un utilisateur de Douala. Sans ceci,
// la langue « du téléphone » serait celle de Node (souvent l'anglais), et un premier lancement
// simulé ouvrirait l'app en anglais. Seule la langue change : le fuseau horaire reste le vrai.
const realResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
Intl.DateTimeFormat.prototype.resolvedOptions = function resolvedOptions() {
  return { ...realResolvedOptions.call(this), locale: 'fr-FR' };
};
