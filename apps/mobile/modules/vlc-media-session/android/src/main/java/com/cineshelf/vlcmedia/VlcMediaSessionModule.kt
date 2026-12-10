package com.cineshelf.vlcmedia

import androidx.core.os.bundleOf
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.lang.ref.WeakReference

class VlcSessionPayload : Record {
  @Field
  var title: String = "CineShelf · VLC"

  @Field
  var subtitle: String = "VLC en PC"

  @Field
  var isPlaying: Boolean = false

  @Field
  var positionSeconds: Double = 0.0

  @Field
  var durationSeconds: Double = 0.0

  @Field
  var playbackRate: Double = 1.0

  @Field
  var artworkUrl: String? = null

  @Field
  var baseUrl: String? = null

  @Field
  var token: String? = null
}

class VlcMediaSessionModule : Module() {
  private var actionObserver: ((VlcLockScreenActionEvent) -> Unit)? = null

  override fun definition() = ModuleDefinition {
    Name("VlcMediaSession")

    Events("onLockScreenAction")

    Function("isSupported") {
      true
    }

    Function("updateSession") { payload: VlcSessionPayload ->
      val context = appContext.reactContext ?: return@Function false
      val safeTitle = payload.title.trim().ifEmpty { "CineShelf · VLC" }
      val safeSubtitle = payload.subtitle.trim().ifEmpty {
        if (payload.isPlaying) "Reproduciendo · VLC en PC" else "En pausa · VLC en PC"
      }
      val rateFloat = payload.playbackRate.toFloat()

      VlcMediaPlaybackService.startOrUpdate(
        context,
        VlcSessionUpdate(
          title = safeTitle,
          subtitle = safeSubtitle,
          isPlaying = payload.isPlaying,
          positionSeconds = if (payload.positionSeconds.isFinite()) payload.positionSeconds else 0.0,
          durationSeconds = if (payload.durationSeconds.isFinite()) payload.durationSeconds else 0.0,
          playbackRate = if (rateFloat.isFinite() && rateFloat > 0f) rateFloat else 1.0f,
          artworkUrl = payload.artworkUrl?.trim()?.takeIf { it.isNotEmpty() },
          baseUrl = payload.baseUrl?.trim()?.takeIf { it.isNotEmpty() },
          token = payload.token?.trim()?.takeIf { it.isNotEmpty() },
        )
      )
      true
    }

    Function("clearSession") {
      val context = appContext.reactContext ?: return@Function false
      VlcMediaPlaybackService.stop(context)
      true
    }

    OnStartObserving("onLockScreenAction") {
      val weakModule = WeakReference(this@VlcMediaSessionModule)
      val observer: (VlcLockScreenActionEvent) -> Unit = { event ->
        val bundle = bundleOf(
          "action" to event.action,
          "handledNatively" to event.handledNatively,
          "statusJson" to event.statusJson,
          "seekSeconds" to event.seekSeconds,
        )
        weakModule.get()?.sendEvent("onLockScreenAction", bundle)
      }
      actionObserver?.let { VlcMediaPlaybackService.removeActionListener(it) }
      actionObserver = observer
      VlcMediaPlaybackService.addActionListener(observer)
    }

    OnStopObserving("onLockScreenAction") {
      actionObserver?.let { VlcMediaPlaybackService.removeActionListener(it) }
      actionObserver = null
    }

    OnDestroy {
      actionObserver?.let { VlcMediaPlaybackService.removeActionListener(it) }
      actionObserver = null
    }
  }
}
