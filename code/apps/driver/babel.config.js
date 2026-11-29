module.exports = {
  presets: ['module:@react-native/babel-preset'],
  // Injecte les variables d'environnement de build dans le bundle (BABANA_API_URL,
  // BABANA_REALTIME_WS_URL) -- critère d'acceptation 7 de L0-03 : aucune adresse de serveur
  // codée en dur, les apps lisent l'hôte depuis leur configuration de build.
  // react-native-worklets/plugin en dernier, comme l'exige Reanimated 4 (animations, 29 novembre) :
  // il transforme les fonctions `'worklet'` pour qu'elles tournent sur le fil de l'interface.
  plugins: ['transform-inline-environment-variables', 'react-native-worklets/plugin'],
};
