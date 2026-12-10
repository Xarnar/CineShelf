const {
  AndroidConfig,
  withAndroidManifest,
} = require('expo/config-plugins');

const SERVICE_NAME = 'com.cineshelf.vlcmedia.VlcMediaPlaybackService';
const REQUIRED_PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
  'android.permission.POST_NOTIFICATIONS',
];

/**
 * Expo config plugin that registers the Android mediaPlayback foreground service
 * and required permissions for CineShelf's VLC lock screen controls.
 */
function withVlcMediaSession(config) {
  config = AndroidConfig.Permissions.withPermissions(
    config,
    REQUIRED_PERMISSIONS
  );

  return withAndroidManifest(config, (modConfig) => {
    const mainApplication =
      AndroidConfig.Manifest.getMainApplicationOrThrow(modConfig.modResults);

    if (!Array.isArray(mainApplication.service)) {
      mainApplication.service = [];
    }

    const existing = mainApplication.service.find(
      (service) => service.$?.['android:name'] === SERVICE_NAME
    );

    if (!existing) {
      mainApplication.service.push({
        $: {
          'android:name': SERVICE_NAME,
          'android:exported': 'false',
          'android:foregroundServiceType': 'mediaPlayback',
        },
      });
    } else {
      existing.$['android:exported'] = 'false';
      existing.$['android:foregroundServiceType'] = 'mediaPlayback';
    }

    return modConfig;
  });
}

module.exports = withVlcMediaSession;
