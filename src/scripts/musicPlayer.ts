import {
  buildStreamUrl,
  clamp,
  computeFadeFactor,
  createServerPool,
  fetchDiscoveryServers,
  formatTime,
  getAudiusTrackUrl,
  isAbortError,
  resolveTrackIdWithFailover,
} from "@/utils/audius";
import {
  prefersReducedMotion,
  readDatasetJson,
  safeStorageGet,
  safeStorageSet,
} from "@/utils/client";
import {
  SPRING_PRESETS,
  isSpringSettled,
  stepSpring,
  type SpringState,
} from "@/utils/motion";
import { bindSwipeToDismiss, playFlipEntrance } from "@/scripts/motion";
import { ensureMusicPlayerM3e } from "@/scripts/m3e";
import { createPlaybackFsm, createSeekbarFsm } from "@/utils/musicPlayerFsm";

type M3eControlElement = HTMLElement & {
  disabled: boolean;
};

type M3eSeekbarHost = M3eControlElement & {
  value: number;
  max: number;
  readonly seeking?: boolean;
  _pointerFocused?: boolean;
  _focusRing?: { hide?: () => void };
};

type M3eSliderThumbHost = M3eControlElement & {
  value: number | null;
};

const VOLUME_KEY = "fantazia:music-volume";
const DEFAULT_VOLUME = 0.7;
const STREAM_LOAD_TIMEOUT_MS = 8000;

const resolvedTracks = new Map<string, string>();
const serverPool = createServerPool();
let discoveryPromise: Promise<string[]> | null = null;

function warmDiscovery(): Promise<string[]> {
  if (!discoveryPromise) {
    discoveryPromise = fetchDiscoveryServers().then(servers => {
      if (servers.length > 0) {
        serverPool.mergeServers(servers);
      } else {
        discoveryPromise = null;
      }
      return servers;
    });
  }
  return discoveryPromise;
}

function getSavedVolume(): number {
  const saved = safeStorageGet(localStorage, VOLUME_KEY);
  if (saved === null) return DEFAULT_VOLUME;
  const parsed = Number(saved);
  return Number.isFinite(parsed) ? clamp(parsed) : DEFAULT_VOLUME;
}

type MusicStrings = {
  play: string;
  pause: string;
  retry: string;
  serverUnavailable: string;
  playbackPosition: string;
  loading: string;
  volume: string;
  openOnAudius: string;
  close: string;
};

const DEFAULT_MUSIC_STRINGS: MusicStrings = {
  play: "Play",
  pause: "Pause",
  retry: "Retry audio",
  serverUnavailable: "Audio server unavailable — click to retry",
  playbackPosition: "Playback position",
  loading: "Loading audio",
  volume: "Volume",
  openOnAudius: "Open on Audius",
  close: "Close player",
};

type MusicPlayerController = {
  player: HTMLElement;
  audio: HTMLAudioElement;
  selectTrack: (link: HTMLElement) => Promise<void>;
  beforeSwap: (newDocument?: Document) => void;
  fadeOutAndPause: (duration?: number) => Promise<void>;
};

function createMusicPlayer(
  player: HTMLElement,
  audio: HTMLAudioElement
): MusicPlayerController {
  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const el = player.querySelector(`#${id}`);
    if (!el) throw new Error(`Music player: element #${id} not found`);
    return el as T;
  };

  const playButton = $<M3eControlElement>("music-play");
  const progress = $<M3eSeekbarHost>("music-progress");
  const trackLabel = player.querySelector<HTMLElement>("#music-track");
  const volume = $<M3eSliderThumbHost>("music-volume");
  const currentLabel = $("music-current");
  const durationLabel = $("music-duration");
  const audiusLink = $<HTMLElement & { href: string }>("music-audius");
  const closeButton = $<HTMLElement>("music-close");
  const dock = player.querySelector<HTMLElement>(".music-dock");
  const loadingIndicator = player.querySelector("#music-loading");
  let stopFlip: (() => void) | null = null;

  const playbackFsm = createPlaybackFsm();
  const seekbarFsm = createSeekbarFsm();
  let userVolume = getSavedVolume();
  let fadeProgress = 1;
  let fadeRaf = 0;
  let fadeFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeResolve: (() => void) | null = null;
  let fadePromise: Promise<void> | null = null;
  let resolveController: AbortController | null = null;

  let activeTrackId: string | null = null;
  let activeStreamServer: string | null = null;
  let attemptedStreamServers = new Set<string>();
  let streamWatchdog: ReturnType<typeof setTimeout> | null = null;
  let pendingResumeTime = 0;
  let shouldAutoPlay = false;

  let lastCurrentText = "0:00";
  let lastDurationText = "0:00";
  let lastProgressDisabled: boolean | null = null;
  let lastState = "";

  let seekSpringRaf = 0;
  let seekSpringTarget: number | null = null;
  let seekSpringState: SpringState = { position: 0, velocity: 0 };
  let pointerState: {
    id: number;
    startX: number;
    from: number;
    currentValue: number;
    dragging: boolean;
  } | null = null;
  let mediaGuardBound = false;
  let guardMicrotaskQueued = false;

  const MEDIA_SYNC_EVENTS = [
    "loadedmetadata",
    "durationchange",
    "progress",
    "timeupdate",
    "play",
    "playing",
    "pause",
    "waiting",
    "canplay",
    "seeking",
    "seeked",
    "ended",
    "emptied",
    "error",
  ] as const;

  const enforceSeekbarOverride = () => {
    const duration = getValidDuration();
    if (duration === null) return;
    if (pointerState) {
      progress.value = clamp(pointerState.currentValue, 0, duration);
      return;
    }
    if (seekSpringRaf && seekSpringTarget !== null) {
      progress.value = clamp(seekSpringState.position, 0, duration);
    }
  };

  const syncSeekbarVisualFromSpring = () => {
    enforceSeekbarOverride();
    if (!guardMicrotaskQueued && (pointerState || seekSpringRaf)) {
      guardMicrotaskQueued = true;
      queueMicrotask(() => {
        guardMicrotaskQueued = false;
        enforceSeekbarOverride();
      });
    }
  };

  const bindMediaSpringGuard = () => {
    if (mediaGuardBound) return;
    mediaGuardBound = true;
    for (const ev of MEDIA_SYNC_EVENTS) {
      audio.addEventListener(ev, syncSeekbarVisualFromSpring);
    }
  };

  const cancelSeekSpring = () => {
    if (seekSpringRaf) {
      cancelAnimationFrame(seekSpringRaf);
      seekSpringRaf = 0;
    }
    seekSpringTarget = null;
    if (seekbarFsm.isSpringing()) seekbarFsm.transition("CANCEL");
  };

  const animateSeekSpring = (from: number, to: number, duration: number) => {
    if (
      prefersReducedMotion() ||
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      Math.abs(to - from) < 0.15
    ) {
      cancelSeekSpring();
      progress.value = to;
      return;
    }

    const continuing = seekSpringRaf !== 0 && seekSpringTarget !== null;
    if (seekSpringRaf) cancelAnimationFrame(seekSpringRaf);
    const springTx = seekbarFsm.transition("COMMIT_TAP");
    const springGen = springTx.generation;

    seekSpringState = continuing
      ? seekSpringState
      : { position: from, velocity: 0 };
    seekSpringTarget = to;
    progress.value = clamp(seekSpringState.position, 0, duration);

    let lastTime = performance.now();
    const tick = (now: number) => {
      const target = seekSpringTarget;
      if (
        !seekbarFsm.isCurrent(springGen) ||
        target === null ||
        progress.seeking
      ) {
        seekSpringRaf = 0;
        seekSpringTarget = null;
        return;
      }
      const dt = (now - lastTime) / 1000;
      lastTime = now;
      seekSpringState = stepSpring(
        seekSpringState,
        target,
        SPRING_PRESETS.spatialFast,
        dt
      );
      progress.value = clamp(seekSpringState.position, 0, duration);

      const posEps = Math.max(0.05, duration * 0.0012);
      if (isSpringSettled(seekSpringState, target, posEps, posEps)) {
        progress.value = target;
        seekSpringRaf = 0;
        seekSpringTarget = null;
        seekbarFsm.transition("SPRING_SETTLED", springGen);
        return;
      }
      seekSpringRaf = requestAnimationFrame(tick);
    };
    seekSpringRaf = requestAnimationFrame(tick);
  };

  const clearWatchdog = () => {
    if (streamWatchdog !== null) {
      clearTimeout(streamWatchdog);
      streamWatchdog = null;
    }
  };

  const setTimeText = (el: HTMLElement, text: string, isDuration: boolean) => {
    if (isDuration) {
      if (text !== lastDurationText) {
        lastDurationText = text;
        el.textContent = text;
      }
    } else if (text !== lastCurrentText) {
      lastCurrentText = text;
      el.textContent = text;
    }
  };

  const setTrackLabel = (artist?: string, title?: string) => {
    const cleanArtist = artist?.trim() ?? "";
    const cleanTitle = title?.trim() ?? "";
    const label =
      cleanArtist && cleanTitle
        ? `${cleanArtist} – ${cleanTitle}`
        : cleanTitle || cleanArtist;

    player.dataset.hasTrack = label ? "true" : "false";
    if (trackLabel) {
      trackLabel.textContent = label;
      trackLabel.title = label;
    }
  };

  const showPlayer = (originRect: DOMRect) => {
    void ensureMusicPlayerM3e().then(() => {
      bindMediaSpringGuard();
    });
    const wasClosed = player.dataset.open !== "true";
    player.inert = false;
    player.setAttribute("aria-hidden", "false");
    player.dataset.open = "true";
    if (wasClosed && dock) {
      stopFlip?.();
      stopFlip = playFlipEntrance(dock, originRect);
    }
  };

  const hidePlayer = () => {
    stopFlip?.();
    stopFlip = null;
    player.setAttribute("aria-hidden", "true");
    player.inert = true;
    player.dataset.open = "false";
  };

  let strings = readDatasetJson(player, "i18n", DEFAULT_MUSIC_STRINGS);

  const applyStaticLabels = () => {
    progress.setAttribute("aria-label", strings.playbackPosition);
    volume.setAttribute("aria-label", strings.volume);
    loadingIndicator?.setAttribute("aria-label", strings.loading);
    audiusLink.setAttribute("aria-label", strings.openOnAudius);
    audiusLink.title = strings.openOnAudius;
    closeButton.setAttribute("aria-label", strings.close);
    closeButton.title = strings.close;
  };

  const syncTrackButtons = (state: string) => {
    const activeUrl = audio.dataset.track;
    for (const el of document.querySelectorAll<HTMLElement>(
      ".music-button[data-audius-track]"
    )) {
      const raw = el.dataset.audiusTrack?.trim();
      if (!raw) continue;
      let elUrl: string;
      try {
        elUrl = getAudiusTrackUrl(raw).href;
      } catch {
        continue;
      }
      el.dataset.musicState = activeUrl && elUrl === activeUrl ? state : "idle";
    }
  };

  const updatePlayerUI = () => {
    const hasSrc = audio.hasAttribute("src");
    const state = playbackFsm.deriveUiState({
      paused: audio.paused,
      ended: audio.ended,
      hasSrc,
    });
    const isPlaying = state === "playing";
    const isLoading = state === "loading";
    const hasError = state === "error";

    if (state !== lastState) {
      lastState = state;
      player.dataset.state = state;
    }

    playButton.disabled = playbackFsm.isResolving() || (!hasError && !hasSrc);
    playButton.setAttribute(
      "aria-label",
      hasError ? strings.retry : isPlaying ? strings.pause : strings.play
    );
    playButton.title = hasError ? strings.serverUnavailable : "";
    playButton.setAttribute("aria-busy", String(isLoading));
    syncTrackButtons(state);
  };

  const enterBuffering = () => {
    if (playbackFsm.isBuffering()) return;
    playbackFsm.transition("WAIT_BUFFER");
    updatePlayerUI();
  };

  const setProgressDisabled = (disabled: boolean) => {
    if (lastProgressDisabled === disabled) return;
    lastProgressDisabled = disabled;
    progress.disabled = disabled;
  };

  const getValidDuration = (): number | null => {
    const duration = audio.duration;
    return Number.isFinite(duration) && duration > 0 ? duration : null;
  };

  const resetProgressUI = () => {
    cancelSeekSpring();
    seekbarFsm.transition("CANCEL");
    pointerState = null;
    delete progress.dataset.dragging;
    setProgressDisabled(true);
    progress.value = 0;
    setTimeText(currentLabel, "0:00", false);
    setTimeText(durationLabel, "0:00", true);
  };

  const clearFadeTimers = () => {
    if (fadeRaf) {
      cancelAnimationFrame(fadeRaf);
      fadeRaf = 0;
    }
    if (fadeFallbackTimer !== null) {
      clearTimeout(fadeFallbackTimer);
      fadeFallbackTimer = null;
    }
  };

  const cancelFade = () => {
    clearFadeTimers();
    if (playbackFsm.isFadingOut()) {
      playbackFsm.transition("PAUSE");
    }
    fadePromise = null;
    const resolve = fadeResolve;
    fadeResolve = null;
    resolve?.();
  };

  const resetAudioElement = () => {
    cancelFade();
    clearWatchdog();
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    fadeProgress = 1;
    audio.volume = userVolume;
  };

  function animateFade(
    duration: number,
    onFrame: (ratio: number) => boolean | void,
    onComplete: () => void
  ): void {
    const startTime = performance.now();
    const step = (now: number) => {
      const ratio = duration > 0 ? clamp((now - startTime) / duration) : 1;
      if (onFrame(ratio) === false) {
        fadeRaf = 0;
        return;
      }
      if (ratio < 1) {
        fadeRaf = requestAnimationFrame(step);
      } else {
        fadeRaf = 0;
        onComplete();
      }
    };
    fadeRaf = requestAnimationFrame(step);
  }

  function fadeIn(duration = 120): void {
    const startFactor = fadeProgress;
    if (startFactor >= 1) {
      fadeProgress = 1;
      audio.volume = userVolume;
      return;
    }

    clearFadeTimers();
    animateFade(
      duration,
      ratio => {
        if (playbackFsm.isFadingOut() || audio.paused) return false;
        fadeProgress =
          startFactor + (1 - startFactor) * computeFadeFactor(ratio, "in");
        audio.volume = userVolume * fadeProgress;
      },
      () => {
        fadeProgress = 1;
        audio.volume = userVolume;
      }
    );
  }

  function fadeOutAndPause(
    duration = 220,
    options?: { transitionFsm?: boolean }
  ): Promise<void> {
    const shouldTransitionFsm = options?.transitionFsm !== false;
    if (audio.paused) {
      cancelFade();
      fadeProgress = 1;
      audio.volume = userVolume;
      return Promise.resolve();
    }
    if (fadePromise && (!shouldTransitionFsm || playbackFsm.isFadingOut())) {
      return fadePromise;
    }

    cancelFade();
    const fadeGen = playbackFsm.getGeneration();
    const enteredFadeState =
      shouldTransitionFsm && playbackFsm.transition("FADE_OUT_START").accepted;
    if (enteredFadeState) {
      updatePlayerUI();
    }

    const startFactor = fadeProgress;

    fadePromise = new Promise(resolve => {
      fadeResolve = resolve;

      const finish = () => {
        clearFadeTimers();
        if (!playbackFsm.isCurrent(fadeGen)) {
          fadePromise = null;
          fadeResolve = null;
          resolve();
          return;
        }
        audio.pause();
        if (enteredFadeState) {
          playbackFsm.transition("FADE_OUT_DONE", fadeGen);
          updatePlayerUI();
        }
        fadeProgress = 1;
        audio.volume = userVolume;
        fadePromise = null;
        fadeResolve = null;
        resolve();
      };

      fadeFallbackTimer = setTimeout(finish, duration + 50);
      animateFade(
        duration,
        ratio => {
          if (!playbackFsm.isCurrent(fadeGen)) return false;
          fadeProgress = startFactor * computeFadeFactor(ratio, "out");
          audio.volume = userVolume * fadeProgress;
        },
        finish
      );
    });

    return fadePromise;
  }

  // Volume controls
  audio.volume = userVolume;
  volume.value = userVolume;

  volume.addEventListener("input", () => {
    userVolume = clamp(volume.value ?? DEFAULT_VOLUME);
    audio.volume = userVolume * fadeProgress;
  });

  volume.addEventListener("change", () => {
    safeStorageSet(localStorage, VOLUME_KEY, String(userVolume));
  });

  function updateProgress() {
    const duration = getValidDuration();
    setProgressDisabled(duration === null);
    if (duration !== null) {
      setTimeText(durationLabel, formatTime(duration), true);
    }
    if (progress.seeking || pointerState) return;

    const current =
      duration !== null ? clamp(audio.currentTime, 0, duration) : 0;
    if (seekSpringRaf && seekSpringTarget !== null && duration !== null) {
      progress.value = clamp(seekSpringState.position, 0, duration);
      setTimeText(currentLabel, formatTime(seekSpringTarget), false);
      return;
    }
    setTimeText(currentLabel, formatTime(current), false);
  }

  const valueFromPointer = (event: PointerEvent, duration: number): number => {
    const track =
      progress.shadowRoot?.querySelector<HTMLElement>(".track") ?? progress;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return clamp(progress.value, 0, duration);
    let fraction = (event.clientX - rect.left) / rect.width;
    if (getComputedStyle(progress).direction === "rtl") {
      fraction = 1 - fraction;
    }
    return clamp(fraction, 0, 1) * duration;
  };

  // Intercept pointer events in capture phase so clicks spring smoothly from old -> new
  // without M3E jumping on pointerdown and snapping back on pointerup.
  progress.addEventListener(
    "pointerdown",
    event => {
      const duration = getValidDuration();
      if (progress.disabled || duration === null || event.button !== 0) return;
      event.stopImmediatePropagation();
      const from = seekSpringRaf
        ? clamp(seekSpringState.position, 0, duration)
        : clamp(progress.value, 0, duration);
      cancelSeekSpring();
      seekbarFsm.transition("POINTER_DOWN");
      pointerState = {
        id: event.pointerId,
        startX: event.clientX,
        from,
        currentValue: from,
        dragging: false,
      };
      progress.value = from;
      progress.dataset.pointerFocused = "true";
      progress._pointerFocused = true;
      if (event.pointerType !== "touch") {
        progress.focus({
          preventScroll: true,
          focusVisible: false,
        } as FocusOptions);
      }
      progress._focusRing?.hide?.();
      try {
        progress.setPointerCapture?.(event.pointerId);
      } catch {
        // Ignore capture failures for synthetic pointer events.
      }
    },
    { capture: true }
  );

  progress.addEventListener(
    "pointermove",
    event => {
      if (!pointerState || event.pointerId !== pointerState.id) return;
      const duration = getValidDuration();
      if (duration === null) return;
      event.stopImmediatePropagation();
      if (
        !pointerState.dragging &&
        Math.abs(event.clientX - pointerState.startX) > 4
      ) {
        pointerState.dragging = true;
        seekbarFsm.transition("DRAG_START");
        progress.dataset.dragging = "true";
      }
      if (pointerState.dragging) {
        const nextVal = valueFromPointer(event, duration);
        pointerState.currentValue = nextVal;
        progress.value = nextVal;
        setTimeText(currentLabel, formatTime(nextVal), false);
      }
    },
    { capture: true }
  );

  const finishPointerSeek = (event: PointerEvent, commit: boolean) => {
    if (!pointerState || event.pointerId !== pointerState.id) return;
    event.stopImmediatePropagation();
    const state = pointerState;
    pointerState = null;
    delete progress.dataset.dragging;
    try {
      progress.releasePointerCapture?.(event.pointerId);
    } catch {
      // Ignore if pointer capture was already released.
    }
    const duration = getValidDuration();
    if (!commit || duration === null) {
      seekbarFsm.transition("CANCEL");
      if (duration !== null && state.dragging) {
        progress.value = state.from;
        setTimeText(currentLabel, formatTime(state.from), false);
      }
      return;
    }

    const target = valueFromPointer(event, duration);
    if (state.dragging) {
      seekbarFsm.transition("COMMIT_DRAG");
      progress.value = target;
      audio.currentTime = target;
      setTimeText(currentLabel, formatTime(target), false);
      return;
    }

    setTimeText(currentLabel, formatTime(target), false);
    animateSeekSpring(state.from, target, duration);
    audio.currentTime = target;
  };

  progress.addEventListener(
    "pointerup",
    event => finishPointerSeek(event, true),
    { capture: true }
  );
  progress.addEventListener(
    "pointercancel",
    event => finishPointerSeek(event, false),
    { capture: true }
  );
  progress.addEventListener(
    "lostpointercapture",
    event => finishPointerSeek(event, false),
    { capture: true }
  );

  progress.addEventListener("input", () => {
    const duration = getValidDuration();
    if (duration === null) return;
    setTimeText(
      currentLabel,
      formatTime(clamp(progress.value, 0, duration)),
      false
    );
  });

  progress.addEventListener("blur", () => {
    delete progress.dataset.pointerFocused;
    progress._pointerFocused = false;
  });

  // Override M3E's default 1s keyboard step when step="0" so Arrow keys scrub in 5s jumps.
  progress.addEventListener(
    "keydown",
    event => {
      delete progress.dataset.pointerFocused;
      progress._pointerFocused = false;
      const duration = getValidDuration();
      if (progress.disabled || duration === null) return;

      const baseTime =
        seekSpringRaf && seekSpringTarget !== null
          ? seekSpringTarget
          : audio.currentTime;
      let targetTime: number | null = null;
      if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
        targetTime = clamp(baseTime - 5, 0, duration);
      } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
        targetTime = clamp(baseTime + 5, 0, duration);
      } else if (event.key === "Home") {
        targetTime = 0;
      } else if (event.key === "End") {
        targetTime = duration;
      }

      if (targetTime === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const from = seekSpringRaf ? seekSpringState.position : progress.value;
      audio.currentTime = targetTime;
      setTimeText(currentLabel, formatTime(targetTime), false);
      animateSeekSpring(from, targetTime, duration);
    },
    { capture: true }
  );

  async function playAudio(): Promise<void> {
    if (playbackFsm.isResolving() || !audio.hasAttribute("src")) return;
    if (audio.ended) audio.currentTime = 0;

    if (playbackFsm.isFadingOut()) {
      cancelFade();
      updatePlayerUI();
    }
    if (fadeProgress < 1) {
      fadeIn(120);
    } else {
      audio.volume = userVolume;
    }

    if (!audio.paused) return;

    try {
      await audio.play();
    } catch (error) {
      if (isAbortError(error)) return;
      if (playbackFsm.isBuffering()) playbackFsm.transition("PAUSE");
      updatePlayerUI();
    }
  }

  function startStreamOnServer(trackId: string, server: string, reqId: number) {
    if (!playbackFsm.isCurrent(reqId)) return;

    clearWatchdog();
    playbackFsm.transition("STREAM_START", reqId);
    activeTrackId = trackId;
    activeStreamServer = server;
    attemptedStreamServers.add(server);

    audio.src = buildStreamUrl(server, trackId);
    audio.load();
    updatePlayerUI();

    streamWatchdog = setTimeout(() => {
      if (
        playbackFsm.isCurrent(reqId) &&
        playbackFsm.isBuffering() &&
        audio.readyState < 2
      ) {
        void failoverStream(reqId);
      }
    }, STREAM_LOAD_TIMEOUT_MS);

    if (shouldAutoPlay) {
      void playAudio();
    }
  }

  async function failoverStream(reqId: number): Promise<void> {
    if (!playbackFsm.isCurrent(reqId) || !activeTrackId) return;

    clearWatchdog();
    if (activeStreamServer) {
      serverPool.markFailed(activeStreamServer);
    }

    if (audio.currentTime > 0 && Number.isFinite(audio.currentTime)) {
      pendingResumeTime = audio.currentTime;
    }

    let nextServer = serverPool
      .getServers()
      .find(s => !attemptedStreamServers.has(s));

    if (!nextServer) {
      await warmDiscovery();
      if (!playbackFsm.isCurrent(reqId) || !activeTrackId) return;
      nextServer = serverPool
        .getServers()
        .find(s => !attemptedStreamServers.has(s));
    }

    if (nextServer) {
      startStreamOnServer(activeTrackId, nextServer, reqId);
      return;
    }

    shouldAutoPlay = false;
    resetAudioElement();
    playbackFsm.transition("ERROR", reqId);
    resetProgressUI();
    updatePlayerUI();
  }

  audio.addEventListener("loadedmetadata", () => {
    clearWatchdog();
    const resumed =
      pendingResumeTime > 0 &&
      Number.isFinite(audio.duration) &&
      pendingResumeTime < audio.duration;
    if (resumed) {
      audio.currentTime = pendingResumeTime;
    }
    pendingResumeTime = 0;
    if (activeStreamServer) {
      serverPool.markSuccess(activeStreamServer);
    }
    updateProgress();
  });

  audio.addEventListener("durationchange", updateProgress);
  audio.addEventListener("timeupdate", updateProgress);
  audio.addEventListener("seeked", updateProgress);

  audio.addEventListener("play", () => {
    if (audio.readyState >= 3) {
      playbackFsm.transition("PLAYING");
    }
    updatePlayerUI();
  });
  audio.addEventListener("pause", () => {
    if (!playbackFsm.isResolving() && !shouldAutoPlay) {
      playbackFsm.transition("PAUSE");
    }
    updatePlayerUI();
  });
  audio.addEventListener("playing", () => {
    clearWatchdog();
    playbackFsm.transition("PLAYING");
    updatePlayerUI();
  });
  audio.addEventListener("canplay", () => {
    clearWatchdog();
    if (!audio.paused) {
      playbackFsm.transition("PLAYING");
    } else if (!(playbackFsm.isBuffering() && shouldAutoPlay)) {
      playbackFsm.transition("CAN_PLAY");
    }
    updatePlayerUI();
  });
  audio.addEventListener("waiting", () => {
    if (!audio.paused) enterBuffering();
  });
  audio.addEventListener("stalled", () => {
    if (!audio.paused) enterBuffering();
  });
  audio.addEventListener("error", () => {
    const phase = playbackFsm.getPhase();
    if (!audio.hasAttribute("src") || phase === "IDLE" || phase === "ERROR") {
      return;
    }
    void failoverStream(playbackFsm.getGeneration());
  });
  audio.addEventListener("ended", () => {
    playbackFsm.transition("ENDED");
    audio.currentTime = 0;
    setTimeText(currentLabel, "0:00", false);
    updatePlayerUI();
  });

  function togglePlayback() {
    if (playbackFsm.isResolving()) return;

    if (playbackFsm.hasError() && audio.dataset.track) {
      void loadTrack(audio.dataset.track, audio.loop);
      return;
    }

    if (!audio.hasAttribute("src")) return;

    if (audio.paused || playbackFsm.isFadingOut()) {
      shouldAutoPlay = true;
      void playAudio();
    } else {
      shouldAutoPlay = false;
      void fadeOutAndPause();
    }
  }

  playButton.addEventListener("click", togglePlayback);

  async function loadTrack(trackUrl: string, loop: boolean): Promise<void> {
    const currentRequest = playbackFsm.transition("LOAD_START").generation;
    resolveController?.abort();

    const controller = new AbortController();
    resolveController = controller;

    activeTrackId = null;
    activeStreamServer = null;
    attemptedStreamServers = new Set();
    pendingResumeTime = 0;
    shouldAutoPlay = true;
    audio.dataset.track = trackUrl;
    audio.loop = loop;
    resetProgressUI();
    updatePlayerUI();

    const fadeDone = fadeOutAndPause(180, { transitionFsm: false });
    void warmDiscovery();

    try {
      let trackId = resolvedTracks.get(trackUrl);
      let preferredServer = serverPool.getCurrent();

      if (!trackId) {
        const resolveTrack = () =>
          resolveTrackIdWithFailover({
            trackUrl,
            pool: serverPool,
            signal: controller.signal,
          });
        try {
          ({ id: trackId, server: preferredServer } = await resolveTrack());
        } catch (err) {
          if (isAbortError(err)) throw err;
          await warmDiscovery();
          if (!playbackFsm.isCurrent(currentRequest)) return;
          ({ id: trackId, server: preferredServer } = await resolveTrack());
        }
        resolvedTracks.set(trackUrl, trackId);
      }

      await fadeDone;
      if (!playbackFsm.isCurrent(currentRequest)) return;
      resetAudioElement();
      resolveController = null;

      startStreamOnServer(trackId, preferredServer, currentRequest);
    } catch (error) {
      if (!playbackFsm.isCurrent(currentRequest)) return;
      resolveController = null;

      if (!isAbortError(error)) {
        shouldAutoPlay = false;
        playbackFsm.transition("ERROR", currentRequest);
      } else {
        playbackFsm.transition("RESET", currentRequest);
      }

      resetAudioElement();
      resetProgressUI();
      updatePlayerUI();
    }
  }

  async function selectTrack(link: HTMLElement): Promise<void> {
    const rawTrackUrl = link.dataset.audiusTrack?.trim();
    if (!rawTrackUrl) return;

    let trackUrl: string;
    try {
      trackUrl = getAudiusTrackUrl(rawTrackUrl).href;
    } catch {
      return;
    }

    showPlayer(link.getBoundingClientRect());
    setTrackLabel(link.dataset.artist, link.dataset.title);
    audiusLink.href = trackUrl;

    if (audio.dataset.track === trackUrl && !playbackFsm.hasError()) {
      if (!playbackFsm.isResolving() && audio.hasAttribute("src")) {
        togglePlayback();
      }
      return;
    }

    await loadTrack(trackUrl, link.dataset.loop === "true");
  }

  const clearTrackState = () => {
    const req = playbackFsm.transition("RESET").generation;
    resolveController?.abort();
    resolveController = null;
    clearWatchdog();
    shouldAutoPlay = false;
    delete audio.dataset.track;
    activeTrackId = null;
    activeStreamServer = null;
    audio.loop = false;
    hidePlayer();
    return req;
  };

  const closePlayer = async () => {
    const closeRequest = clearTrackState();
    resetProgressUI();
    setTrackLabel();

    if (audio.paused) {
      resetAudioElement();
      updatePlayerUI();
      return;
    }

    await fadeOutAndPause(200, { transitionFsm: false });
    if (!playbackFsm.isCurrent(closeRequest)) return;

    resetAudioElement();
    updatePlayerUI();
  };

  closeButton.addEventListener("click", () => {
    void closePlayer();
  });

  if (dock) {
    bindSwipeToDismiss(dock, {
      onDismiss: () => {
        void closePlayer();
      },
    });
  }

  function beforeSwap(newDocument?: Document) {
    const swapRequest = clearTrackState();

    const nextI18n = newDocument?.getElementById("music-player")?.dataset.i18n;
    if (nextI18n) {
      player.dataset.i18n = nextI18n;
      strings = readDatasetJson(player, "i18n", DEFAULT_MUSIC_STRINGS);
      applyStaticLabels();
    }

    resetProgressUI();
    setTrackLabel();
    updatePlayerUI();

    if (!audio.paused) {
      void fadeOutAndPause(200, { transitionFsm: false }).then(() => {
        if (playbackFsm.isCurrent(swapRequest)) resetAudioElement();
      });
    } else {
      resetAudioElement();
    }
  }

  setProgressDisabled(true);
  applyStaticLabels();
  updatePlayerUI();

  return { player, audio, selectTrack, beforeSwap, fadeOutAndPause };
}

let activePlayer: MusicPlayerController | null = null;

function initMusicPlayer(): void {
  const player = document.getElementById("music-player");
  const audio = document.getElementById("music-audio");

  if (
    !(player instanceof HTMLElement) ||
    !(audio instanceof HTMLAudioElement)
  ) {
    activePlayer = null;
    return;
  }

  if (activePlayer?.player === player && activePlayer.audio === audio) {
    return;
  }

  activePlayer = createMusicPlayer(player, audio);
}

initMusicPlayer();
document.addEventListener("astro:page-load", initMusicPlayer);

document.addEventListener(
  "click",
  (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      !(event.target instanceof Element) ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    const link = event.target.closest<HTMLElement>("[data-audius-track]");
    if (!link || !activePlayer) return;

    event.preventDefault();
    void activePlayer.selectTrack(link);
  },
  { capture: true }
);

document.addEventListener("astro:before-swap", event => {
  activePlayer?.beforeSwap((event as { newDocument?: Document }).newDocument);
});

document.addEventListener("astro:before-preparation", () => {
  void activePlayer?.fadeOutAndPause(200);
});
