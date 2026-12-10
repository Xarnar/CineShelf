package com.cineshelf.vlcmedia

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.media.app.NotificationCompat as MediaNotificationCompat
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import kotlin.math.abs

data class VlcSessionUpdate(
  val title: String,
  val subtitle: String,
  val isPlaying: Boolean,
  val positionSeconds: Double,
  val durationSeconds: Double,
  val playbackRate: Float,
  val artworkUrl: String?,
  val baseUrl: String?,
  val token: String?,
)

data class VlcLockScreenActionEvent(
  val action: String,
  val handledNatively: Boolean,
  val statusJson: String? = null,
  val seekSeconds: Double? = null,
)

class VlcMediaPlaybackService : Service() {
  private val commandExecutor = Executors.newSingleThreadExecutor()
  private val artworkExecutor = Executors.newSingleThreadExecutor()

  private var mediaSession: MediaSessionCompat? = null
  private var currentState: VlcSessionUpdate = DEFAULT_STATE
  private var isForegroundStarted = false
  private var isShuttingDown = false

  private var currentArtworkUrl: String? = null
  private var currentArtwork: Bitmap? = null

  private var lastMetadataKey: String? = null
  private var lastStatePlaying: Boolean? = null
  private var lastStateRate: Float = 1.0f
  private var lastStateDurationMs: Long = -1L
  private var lastPlaybackPositionMs: Long = 0L
  private var lastPlaybackUpdateElapsedMs: Long = 0L

  private val sessionCallback = object : MediaSessionCompat.Callback() {
    override fun onPlay() {
      handleRemoteAction("play")
    }

    override fun onPause() {
      handleRemoteAction("pause")
    }

    override fun onRewind() {
      handleRemoteAction("rewind_10")
    }

    override fun onFastForward() {
      handleRemoteAction("forward_10")
    }

    override fun onStop() {
      handleRemoteAction("stop")
    }

    override fun onSeekTo(pos: Long) {
      val targetSeconds = (pos / 1000L).coerceAtLeast(0L)
      handleRemoteAction("seek_to", seekSeconds = targetSeconds)
    }

    override fun onCustomAction(action: String?, extras: Bundle?) {
      when (action) {
        CUSTOM_ACTION_REWIND_10 -> handleRemoteAction("rewind_10")
        CUSTOM_ACTION_FORWARD_10 -> handleRemoteAction("forward_10")
        CUSTOM_ACTION_STOP_VLC -> handleRemoteAction("stop")
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    activeInstance = this
    createNotificationChannel()

    val session = MediaSessionCompat(this, MEDIA_SESSION_TAG).apply {
      setExtras(
        Bundle().apply {
          putBoolean(SLOT_RESERVATION_SKIP_TO_PREV, false)
          putBoolean(SLOT_RESERVATION_SKIP_TO_NEXT, false)
        }
      )
      buildContentIntent()?.let { setSessionActivity(it) }
      setCallback(sessionCallback, mainHandler)
      isActive = true
    }
    mediaSession = session
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (isShuttingDown) {
      return START_NOT_STICKY
    }

    when (intent?.action) {
      ACTION_PLAY_PAUSE -> {
        ensureForegroundIfNeeded()
        handleRemoteAction("toggle_pause")
      }
      ACTION_REWIND_10 -> {
        ensureForegroundIfNeeded()
        handleRemoteAction("rewind_10")
      }
      ACTION_FORWARD_10 -> {
        ensureForegroundIfNeeded()
        handleRemoteAction("forward_10")
      }
      ACTION_STOP_VLC -> {
        ensureForegroundIfNeeded()
        handleRemoteAction("stop")
      }
      ACTION_DISMISS -> {
        shutdownService()
      }
      else -> {
        val pendingUpdate = latestUpdate
        if (pendingUpdate == null) {
          // Fulfill startForegroundService contract before stopping to avoid ANR/crash.
          ensureForegroundIfNeeded()
          shutdownService()
        } else {
          applySessionUpdate(pendingUpdate, forceNotify = true, startForeground = true)
        }
      }
    }

    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    shutdownService()
  }

  override fun onDestroy() {
    isShuttingDown = true
    if (activeInstance === this) {
      activeInstance = null
    }
    commandExecutor.shutdownNow()
    artworkExecutor.shutdownNow()
    mediaSession?.let { session ->
      session.isActive = false
      session.release()
    }
    mediaSession = null
    currentArtwork = null
    currentArtworkUrl = null
    super.onDestroy()
  }

  private fun ensureForegroundIfNeeded() {
    if (!isForegroundStarted) {
      promoteToForeground(buildNotification(currentState))
    }
  }

  private fun promoteToForeground(notification: Notification) {
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        startForeground(
          NOTIFICATION_ID,
          notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
        )
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
      isForegroundStarted = true
    } catch (e: Exception) {
      Log.w(TAG, "Unable to promote VLC remote service to foreground", e)
    }
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (manager.getNotificationChannel(CHANNEL_ID) != null) return

    val channel = NotificationChannel(
      CHANNEL_ID,
      "Control remoto VLC",
      NotificationManager.IMPORTANCE_LOW
    ).apply {
      description = "Controles multimedia de VLC en la pantalla de bloqueo"
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setShowBadge(false)
    }
    manager.createNotificationChannel(channel)
  }

  private fun buildContentIntent(): PendingIntent? {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName) ?: return null
    launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    return PendingIntent.getActivity(
      this,
      0,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun buildActionPendingIntent(action: String, requestCode: Int): PendingIntent {
    val intent = Intent(this, VlcMediaPlaybackService::class.java).setAction(action)
    return PendingIntent.getService(
      this,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  private fun applySessionUpdate(
    update: VlcSessionUpdate,
    forceNotify: Boolean,
    startForeground: Boolean,
  ) {
    if (isShuttingDown) return

    val session = mediaSession ?: return
    val previousState = currentState
    currentState = update

    val durationMs = if (update.durationSeconds > 0.0 && update.durationSeconds.isFinite()) {
      (update.durationSeconds * 1000.0).toLong()
    } else {
      -1L
    }
    val rawPositionMs = if (update.positionSeconds > 0.0 && update.positionSeconds.isFinite()) {
      (update.positionSeconds * 1000.0).toLong()
    } else {
      0L
    }
    val clampedPositionMs = if (durationMs > 0L) {
      rawPositionMs.coerceIn(0L, durationMs)
    } else {
      rawPositionMs
    }
    val effectiveRate = if (update.playbackRate.isFinite() && update.playbackRate > 0f) {
      update.playbackRate
    } else {
      1.0f
    }

    val normalizedArtworkUrl = update.artworkUrl?.trim()?.takeIf { it.isNotEmpty() }
    if (normalizedArtworkUrl != currentArtworkUrl) {
      currentArtworkUrl = normalizedArtworkUrl
      currentArtwork = null
      if (normalizedArtworkUrl != null) {
        loadArtworkAsync(normalizedArtworkUrl)
      }
    }

    val metadataKey = "${update.title}|${update.subtitle}|$durationMs|${normalizedArtworkUrl ?: ""}"
    val metadataChanged = metadataKey != lastMetadataKey
    if (metadataChanged || forceNotify) {
      lastMetadataKey = metadataKey
      updateMediaMetadata(session, update, durationMs)
    }

    val nowElapsedMs = SystemClock.elapsedRealtime()
    val expectedPositionMs = if (lastStatePlaying == true && lastPlaybackUpdateElapsedMs > 0L) {
      lastPlaybackPositionMs + ((nowElapsedMs - lastPlaybackUpdateElapsedMs) * lastStateRate).toLong()
    } else {
      lastPlaybackPositionMs
    }
    val positionDriftMs = abs(clampedPositionMs - expectedPositionMs)
    val playingChanged = lastStatePlaying != update.isPlaying
    val rateChanged = abs(lastStateRate - effectiveRate) > 0.01f
    val durationChanged = lastStateDurationMs != durationMs

    if (forceNotify || playingChanged || rateChanged || durationChanged || positionDriftMs > POSITION_DRIFT_THRESHOLD_MS) {
      lastStatePlaying = update.isPlaying
      lastStateRate = effectiveRate
      lastStateDurationMs = durationMs
      lastPlaybackPositionMs = clampedPositionMs
      lastPlaybackUpdateElapsedMs = nowElapsedMs
      updatePlaybackState(session, update.isPlaying, clampedPositionMs, effectiveRate, durationMs > 0L)
    }

    if (!session.isActive) {
      session.isActive = true
    }

    val shouldRefreshNotification =
      startForeground ||
      !isForegroundStarted ||
      forceNotify ||
      metadataChanged ||
      playingChanged ||
      previousState.title != update.title ||
      previousState.subtitle != update.subtitle

    if (shouldRefreshNotification) {
      val notification = buildNotification(update)
      if (startForeground || !isForegroundStarted) {
        promoteToForeground(notification)
      } else {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(NOTIFICATION_ID, notification)
      }
    }
  }

  private fun updateMediaMetadata(
    session: MediaSessionCompat,
    state: VlcSessionUpdate,
    durationMs: Long,
  ) {
    val safeTitle = state.title.ifBlank { "CineShelf · VLC" }
    val safeSubtitle = state.subtitle.ifBlank {
      if (state.isPlaying) "Reproduciendo · VLC en PC" else "En pausa · VLC en PC"
    }

    val builder = MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, safeTitle)
      .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_TITLE, safeTitle)
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, safeSubtitle)
      .putString(MediaMetadataCompat.METADATA_KEY_DISPLAY_SUBTITLE, safeSubtitle)
      .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, "CineShelf")

    if (durationMs > 0L) {
      builder.putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs)
    }

    currentArtwork?.let { bitmap ->
      builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, bitmap)
      builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, bitmap)
    }

    session.setMetadata(builder.build())
  }

  private fun updatePlaybackState(
    session: MediaSessionCompat,
    isPlaying: Boolean,
    positionMs: Long,
    playbackRate: Float,
    canSeek: Boolean,
  ) {
    val stateCode = if (isPlaying) {
      PlaybackStateCompat.STATE_PLAYING
    } else {
      PlaybackStateCompat.STATE_PAUSED
    }
    val speed = if (isPlaying) playbackRate else 0f

    var actions =
      PlaybackStateCompat.ACTION_PLAY or
      PlaybackStateCompat.ACTION_PAUSE or
      PlaybackStateCompat.ACTION_PLAY_PAUSE or
      PlaybackStateCompat.ACTION_STOP or
      PlaybackStateCompat.ACTION_REWIND or
      PlaybackStateCompat.ACTION_FAST_FORWARD
    if (canSeek) {
      actions = actions or PlaybackStateCompat.ACTION_SEEK_TO
    }

    val rewindAction = PlaybackStateCompat.CustomAction.Builder(
      CUSTOM_ACTION_REWIND_10,
      "Retroceder 10s",
      R.drawable.ic_vlc_replay_10
    ).build()

    val forwardAction = PlaybackStateCompat.CustomAction.Builder(
      CUSTOM_ACTION_FORWARD_10,
      "Adelantar 10s",
      R.drawable.ic_vlc_forward_10
    ).build()

    val stopAction = PlaybackStateCompat.CustomAction.Builder(
      CUSTOM_ACTION_STOP_VLC,
      "Detener",
      R.drawable.ic_vlc_stop
    ).build()

    val playbackState = PlaybackStateCompat.Builder()
      .setActions(actions)
      .setState(stateCode, positionMs, speed, SystemClock.elapsedRealtime())
      .addCustomAction(rewindAction)
      .addCustomAction(forwardAction)
      .addCustomAction(stopAction)
      .build()

    session.setPlaybackState(playbackState)
  }

  private fun buildNotification(state: VlcSessionUpdate): Notification {
    val safeTitle = state.title.ifBlank { "CineShelf · VLC" }
    val safeSubtitle = state.subtitle.ifBlank {
      if (state.isPlaying) "Reproduciendo · VLC en PC" else "En pausa · VLC en PC"
    }

    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.ic_vlc_notification)
      .setContentTitle(safeTitle)
      .setContentText(safeSubtitle)
      .setSubText("VLC en PC")
      .setLargeIcon(currentArtwork)
      .setContentIntent(buildContentIntent())
      .setDeleteIntent(buildActionPendingIntent(ACTION_DISMISS, 105))
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setOnlyAlertOnce(true)
      .setOngoing(state.isPlaying)
      .setShowWhen(false)
      .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
      .addAction(
        NotificationCompat.Action(
          R.drawable.ic_vlc_replay_10,
          "Retroceder 10s",
          buildActionPendingIntent(ACTION_REWIND_10, 101)
        )
      )
      .addAction(
        NotificationCompat.Action(
          if (state.isPlaying) R.drawable.ic_vlc_pause else R.drawable.ic_vlc_play,
          if (state.isPlaying) "Pausar" else "Reproducir",
          buildActionPendingIntent(ACTION_PLAY_PAUSE, 102)
        )
      )
      .addAction(
        NotificationCompat.Action(
          R.drawable.ic_vlc_forward_10,
          "Adelantar 10s",
          buildActionPendingIntent(ACTION_FORWARD_10, 103)
        )
      )
      .addAction(
        NotificationCompat.Action(
          R.drawable.ic_vlc_stop,
          "Detener",
          buildActionPendingIntent(ACTION_STOP_VLC, 104)
        )
      )

    val mediaStyle = MediaNotificationCompat.MediaStyle()
      .setShowActionsInCompactView(0, 1, 2)
    mediaSession?.sessionToken?.let { token ->
      mediaStyle.setMediaSession(token)
    }
    builder.setStyle(mediaStyle)

    return builder.build()
  }

  private fun loadArtworkAsync(urlString: String) {
    artworkExecutor.execute {
      val bitmap = try {
        val connection = (URL(urlString).openConnection() as HttpURLConnection).apply {
          connectTimeout = 5000
          readTimeout = 5000
          instanceFollowRedirects = true
        }
        try {
          if (connection.responseCode in 200..299) {
            connection.inputStream.use { stream ->
              BitmapFactory.decodeStream(stream)
            }
          } else {
            null
          }
        } finally {
          connection.disconnect()
        }
      } catch (_: Exception) {
        null
      }

      if (bitmap == null) return@execute

      mainHandler.post {
        if (isShuttingDown || currentArtworkUrl != urlString) {
          return@post
        }
        currentArtwork = bitmap
        val session = mediaSession ?: return@post
        val durationMs = if (currentState.durationSeconds > 0.0 && currentState.durationSeconds.isFinite()) {
          (currentState.durationSeconds * 1000.0).toLong()
        } else {
          -1L
        }
        updateMediaMetadata(session, currentState, durationMs)
        if (isForegroundStarted) {
          val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
          manager.notify(NOTIFICATION_ID, buildNotification(currentState))
        }
      }
    }
  }

  private fun handleRemoteAction(action: String, seekSeconds: Long? = null) {
    val snapshot = currentState
    val baseUrl = snapshot.baseUrl?.trim()?.takeIf { it.isNotEmpty() }
    val token = snapshot.token?.trim()?.takeIf { it.isNotEmpty() }

    if (baseUrl == null || token == null) {
      dispatchActionEvent(
        VlcLockScreenActionEvent(
          action = action,
          handledNatively = false,
          seekSeconds = seekSeconds?.toDouble()
        )
      )
      if (action == "stop") {
        shutdownService()
      }
      return
    }

    val payloadJson = when (action) {
      "play" -> """{"action":"play"}"""
      "pause" -> """{"action":"pause"}"""
      "toggle_pause" -> """{"action":"toggle_pause"}"""
      "stop" -> """{"action":"stop"}"""
      "rewind_10" -> """{"action":"seek","seconds":-10,"relative":true}"""
      "forward_10" -> """{"action":"seek","seconds":10,"relative":true}"""
      "seek_to" -> """{"action":"seek","seconds":${seekSeconds ?: 0L},"relative":false}"""
      else -> return
    }

    commandExecutor.execute {
      val responseJson = sendVlcCommandHttp(baseUrl, token, payloadJson)

      mainHandler.post {
        if (action == "stop") {
          dispatchActionEvent(
            VlcLockScreenActionEvent(
              action = "stop",
              handledNatively = responseJson != null,
              statusJson = responseJson
            )
          )
          shutdownService()
          return@post
        }

        if (responseJson == null) {
          dispatchActionEvent(
            VlcLockScreenActionEvent(
              action = action,
              handledNatively = false,
              seekSeconds = seekSeconds?.toDouble()
            )
          )
          return@post
        }

        val parsed = parseStatusUpdate(responseJson, currentState)
        dispatchActionEvent(
          VlcLockScreenActionEvent(
            action = action,
            handledNatively = true,
            statusJson = responseJson,
            seekSeconds = seekSeconds?.toDouble()
          )
        )

        if (parsed == null) {
          shutdownService()
        } else {
          latestUpdate = parsed
          applySessionUpdate(parsed, forceNotify = true, startForeground = false)
        }
      }
    }
  }

  private fun sendVlcCommandHttp(baseUrl: String, token: String, bodyJson: String): String? {
    val endpoint = "${baseUrl.trimEnd('/')}/command"
    var connection: HttpURLConnection? = null
    return try {
      connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
        requestMethod = "POST"
        connectTimeout = HTTP_TIMEOUT_MS
        readTimeout = HTTP_TIMEOUT_MS
        doOutput = true
        useCaches = false
        setRequestProperty("Content-Type", "application/json; charset=utf-8")
        setRequestProperty("Accept", "application/json")
        setRequestProperty("X-Remote-Token", token)
      }

      OutputStreamWriter(connection.outputStream, Charsets.UTF_8).use { writer ->
        writer.write(bodyJson)
        writer.flush()
      }

      val statusCode = connection.responseCode
      if (statusCode !in 200..299) {
        null
      } else {
        BufferedReader(InputStreamReader(connection.inputStream, Charsets.UTF_8)).use { reader ->
          reader.readText()
        }
      }
    } catch (e: Exception) {
      Log.w(TAG, "Failed to send lock screen command to $endpoint", e)
      null
    } finally {
      connection?.disconnect()
    }
  }

  private fun parseStatusUpdate(jsonText: String, fallback: VlcSessionUpdate): VlcSessionUpdate? {
    return try {
      val json = JSONObject(jsonText)
      val vlcRunning = json.optBoolean("vlcRunning", false)
      val state = json.optNonEmptyString("state") ?: "stopped"
      if (!vlcRunning || (state != "playing" && state != "paused")) {
        return null
      }

      val isPlaying = state == "playing"
      val rawTitle = json.optNonEmptyString("title") ?: json.optNonEmptyString("filename")
      val nextTitle = if (fallback.title.isNotBlank() && fallback.title != DEFAULT_TITLE) {
        fallback.title
      } else {
        rawTitle ?: DEFAULT_TITLE
      }
      val nextSubtitle = if (isPlaying) {
        "Reproduciendo · VLC en PC"
      } else {
        "En pausa · VLC en PC"
      }
      val timeSeconds = json.optDouble("timeSeconds", fallback.positionSeconds)
      val durationSeconds = json.optDouble("durationSeconds", fallback.durationSeconds)
      val rate = json.optDouble("rate", fallback.playbackRate.toDouble()).toFloat()

      fallback.copy(
        title = nextTitle,
        subtitle = nextSubtitle,
        isPlaying = isPlaying,
        positionSeconds = if (timeSeconds.isFinite()) timeSeconds else fallback.positionSeconds,
        durationSeconds = if (durationSeconds.isFinite()) durationSeconds else fallback.durationSeconds,
        playbackRate = if (rate.isFinite() && rate > 0f) rate else 1.0f,
      )
    } catch (_: Exception) {
      fallback
    }
  }

  private fun shutdownService() {
    if (isShuttingDown) return
    isShuttingDown = true
    latestUpdate = null

    mediaSession?.let { session ->
      try {
        val stoppedState = PlaybackStateCompat.Builder()
          .setActions(0L)
          .setState(PlaybackStateCompat.STATE_STOPPED, 0L, 0f)
          .build()
        session.setPlaybackState(stoppedState)
        session.isActive = false
        session.release()
      } catch (_: Exception) {
        // Ignore cleanup errors
      }
    }
    mediaSession = null

    try {
      stopForeground(STOP_FOREGROUND_REMOVE)
    } catch (_: Exception) {
      // Ignore if not currently in foreground
    }
    isForegroundStarted = false

    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.cancel(NOTIFICATION_ID)

    if (activeInstance === this) {
      activeInstance = null
    }
    stopSelf()
  }

  companion object {
    private const val TAG = "VlcMediaPlaybackSvc"
    private const val DEFAULT_TITLE = "CineShelf · VLC"
    private const val CHANNEL_ID = "cineshelf_vlc_remote_controls"
    private const val MEDIA_SESSION_TAG = "CineShelfVlcRemote"
    private const val NOTIFICATION_ID = 87651
    private const val HTTP_TIMEOUT_MS = 4000
    private const val POSITION_DRIFT_THRESHOLD_MS = 2500L

    private const val SLOT_RESERVATION_SKIP_TO_PREV =
      "android.media.playback.ALWAYS_RESERVE_SPACE_FOR.ACTION_SKIP_TO_PREVIOUS"
    private const val SLOT_RESERVATION_SKIP_TO_NEXT =
      "android.media.playback.ALWAYS_RESERVE_SPACE_FOR.ACTION_SKIP_TO_NEXT"

    private const val ACTION_START_OR_UPDATE = "com.cineshelf.vlcmedia.action.START_OR_UPDATE"
    private const val ACTION_PLAY_PAUSE = "com.cineshelf.vlcmedia.action.PLAY_PAUSE"
    private const val ACTION_REWIND_10 = "com.cineshelf.vlcmedia.action.REWIND_10"
    private const val ACTION_FORWARD_10 = "com.cineshelf.vlcmedia.action.FORWARD_10"
    private const val ACTION_STOP_VLC = "com.cineshelf.vlcmedia.action.STOP_VLC"
    private const val ACTION_DISMISS = "com.cineshelf.vlcmedia.action.DISMISS"

    private const val CUSTOM_ACTION_REWIND_10 = "com.cineshelf.vlcmedia.custom.REWIND_10"
    private const val CUSTOM_ACTION_FORWARD_10 = "com.cineshelf.vlcmedia.custom.FORWARD_10"
    private const val CUSTOM_ACTION_STOP_VLC = "com.cineshelf.vlcmedia.custom.STOP_VLC"

    private val DEFAULT_STATE = VlcSessionUpdate(
      title = "CineShelf · VLC",
      subtitle = "VLC en PC",
      isPlaying = false,
      positionSeconds = 0.0,
      durationSeconds = 0.0,
      playbackRate = 1.0f,
      artworkUrl = null,
      baseUrl = null,
      token = null,
    )

    @Volatile
    private var activeInstance: VlcMediaPlaybackService? = null

    @Volatile
    private var latestUpdate: VlcSessionUpdate? = null

    private val mainHandler = Handler(Looper.getMainLooper())
    private val actionListeners = CopyOnWriteArraySet<(VlcLockScreenActionEvent) -> Unit>()

    fun addActionListener(listener: (VlcLockScreenActionEvent) -> Unit) {
      actionListeners.add(listener)
    }

    fun removeActionListener(listener: (VlcLockScreenActionEvent) -> Unit) {
      actionListeners.remove(listener)
    }

    private fun dispatchActionEvent(event: VlcLockScreenActionEvent) {
      for (listener in actionListeners) {
        try {
          listener(event)
        } catch (_: Exception) {
          // Never let a listener failure break native media controls
        }
      }
    }

    fun startOrUpdate(context: Context, update: VlcSessionUpdate) {
      latestUpdate = update
      val instance = activeInstance
      if (instance != null && !instance.isShuttingDown) {
        mainHandler.post {
          if (!instance.isShuttingDown) {
            instance.applySessionUpdate(update, forceNotify = false, startForeground = false)
          }
        }
        return
      }

      val appContext = context.applicationContext
      val intent = Intent(appContext, VlcMediaPlaybackService::class.java).apply {
        action = ACTION_START_OR_UPDATE
      }
      try {
        ContextCompat.startForegroundService(appContext, intent)
      } catch (e: Exception) {
        Log.w(TAG, "Could not start VlcMediaPlaybackService in foreground", e)
      }
    }

    fun stop(context: Context) {
      latestUpdate = null
      val instance = activeInstance
      if (instance != null) {
        mainHandler.post {
          instance.shutdownService()
        }
        return
      }

      val appContext = context.applicationContext
      try {
        appContext.stopService(Intent(appContext, VlcMediaPlaybackService::class.java))
      } catch (_: Exception) {
        // Ignore if service is not running
      }
      try {
        val manager = appContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.cancel(NOTIFICATION_ID)
      } catch (_: Exception) {
        // Ignore cleanup errors
      }
    }
  }
}

private fun JSONObject.optNonEmptyString(key: String): String? {
  if (isNull(key)) return null
  return optString(key, "").trim().takeIf { it.isNotEmpty() }
}
