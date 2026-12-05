const {
  AndroidConfig,
  withAndroidManifest,
} = require('expo/config-plugins');

/**
 * Expo config plugin that enables `android:usesCleartextTraffic="true"` on the
 * `<application>` manifest element so production Android APKs can talk to the
 * local CineShelf VLC Remote agent over LAN HTTP (e.g. http://192.168.x.x:8765).
 */
function withCleartextTraffic(config) {
  return withAndroidManifest(config, (modConfig) => {
    const mainApplication =
      AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);
    mainApplication.$['android:usesCleartextTraffic'] = 'true';
    return modConfig;
  });
}

module.exports = withCleartextTraffic;
