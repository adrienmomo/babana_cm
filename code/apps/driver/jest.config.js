module.exports = {
  preset: '@react-native/jest-preset',
  setupFiles: [
    'react-native-safe-area-context/jest/mock',
  ],
  // Reanimated 4 (29 novembre) : son résolveur charge les implémentations JS des animations sous
  // Jest, et `setUpTests` installe ses minuteries -- une animation s'y joue sans fil natif.
  resolver: 'react-native-reanimated/jest/resolver',
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  // Même paquet, publié uniquement en ESM (voir packages/api-client/jest.config.js pour le
  // détail) -- sans cette extension, le charger fait échouer le require() CommonJS de Jest.
  // @react-navigation/* (L6-00) est dans le même cas : publié en ESM seulement.
  // @react-native-async-storage/async-storage (L6-11, via @babana/api-client createRealtimeClient
  // -> createAsyncStorageActionQueue, requis dès la construction du client temps réel, avant même
  // toute connexion -- même raison, même correctif que apps/client/jest.config.js) -- même
  // paquet, même raison que packages/api-client/jest.config.js.
  //
  // react-native-push-notification (L6-12) n'a pas besoin d'entrer ici : `__mocks__/
  // react-native-push-notification.js` le remplace entièrement avant même que Jest n'ait à le
  // parser (même patron que `__mocks__/react-native-maps.tsx`, déjà dans ce dossier).
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|@react-native-async-storage|react-native-reanimated|react-native-worklets|@gorhom)/)',
  ],
};
