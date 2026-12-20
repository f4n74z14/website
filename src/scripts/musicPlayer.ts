import {
  buildStreamUrl,
  clamp,
  computeFadeFactor,
  computeProgressPercent,
  computeSeekTime,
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
  buildWavePath,
  getSeekPhaseOffset,
  getThumbGapMetrics,
  getWaveStrokeWidth,
  getWaveWidthFactor,
  type SeekMode,
  type SeekSpringState,
  shouldAnimateWave,
  stepSeekProgress,
  stepWaveMorph,
  WAVE_AMPLITUDE,
} from "@/utils/musicWave";

const VOLUME_KEY = "fantazia:music-volume";
const DEFAULT_VOLUME = 0.7;
const STREAM_LOAD_TIMEOUT_MS = 8000;

const resolvedTracks = new Map<string, string>();
const serverPool = createServerPool();
let discoveryPromise: Promise<string[]> | null = null;

function warmDiscovery(): Promise<string[]> {
  if (!discoveryPromise) {
    discoveryPromise = fetchDiscoveryServers().then(servers => {
      serverPool.mergeServers(servers);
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

  const playButton = $<HTMLButtonElement>("music-play");
  const progress = $<HTMLInputElement>("music-progress");
  const seekContainer = player.querySelector<HTMLElement>(".music-seek");
  const wavePathEl = player.querySelector<SVGPathElement>("#music-wave-path");
  const trackLabel = player.querySelector<HTMLElement>("#music-track");
  const volume = $<HTMLInputElement>("music-volume");
  const currentLabel = $("music-current");
  const durationLabel = $("music-duration");
  const audiusLink = $<HTMLAnchorElement>("music-audius");
  const closeButton = $<HTMLButtonElement>("music-close");
  const loadingIndicator = player.querySelector("#music-loading");

  let userVolume = getSavedVolume();
  let fadeProgress = 1;
  let isFadingOut = false;
  let fadeRaf = 0;
  let fadeFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let fadeResolve: (() => void) | null = null;
  let fadePromise: Promise<void> | null = null;
  let isResolvingTrack = false;
  let isBuffering = false;
  let hasError = false;
  let requestId = 0;
  let resolveController: AbortController | null = null;

  let activeTrackId: string | null = null;
  let activeStreamServer: string | null = null;
  let attemptedStreamServers = new Set<string>();
  let streamWatchdog: ReturnType<typeof setTimeout> | null = null;
  let pendingResumeTime = 0;
  let shouldAutoPlay = false;
  let isScrubbing = false;
  let scrubInputsInGesture = 0;
  let committedScrubValue: number | null = null;

  let lastCurrentText = "0:00";
  let lastDurationText = "0:00";
  let actualPercentage = 0;
  let visualPercentage = 0;
  let seekTargetPercentage = 0;
  let seekState: SeekSpringState = { position: 0, velocity: 0 };
  let seekMode: SeekMode = "track";
  let seekSettled = true;
  let waveState = { morph: 0, velocity: 0, phase: 0 };
  let animRaf = 0;
  let lastAnimTs = 0;
  let lastProgressDisabled: boolean | null = null;
  let lastState = "";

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

  const showPlayer = () => {
    player.inert = false;
    player.setAttribute("aria-hidden", "false");
    player.dataset.open = "true";
  };

  const hidePlayer = () => {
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
      el.dataset.musicState =
        activeUrl && elUrl === activeUrl ? state : "idle";
    }
  };

  const updatePlayerUI = () => {
    const isPlaying = !audio.paused && !audio.ended && !isFadingOut;
    const isLoading = isResolvingTrack || isBuffering;
    const hasSrc = audio.hasAttribute("src");
    const state = hasError
      ? "error"
      : isLoading
        ? "loading"
        : isPlaying
          ? "playing"
          : hasSrc
            ? "paused"
            : "idle";

    if (state !== lastState) {
      lastState = state;
      player.dataset.state = state;
    }

    playButton.disabled = isResolvingTrack || (!hasError && !hasSrc);
    playButton.setAttribute(
      "aria-label",
      hasError ? strings.retry : isPlaying ? strings.pause : strings.play
    );
    playButton.title = hasError ? strings.serverUnavailable : "";
    playButton.setAttribute("aria-busy", String(isLoading));
    syncTrackButtons(state);
    syncPlayerMotion();
  };

  const setBuffering = (value: boolean) => {
    if (isBuffering === value) return;
    isBuffering = value;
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

  const getCurrentActiveWidth = (pct = visualPercentage): number => {
    const trackWidth = seekContainer?.clientWidth ?? 0;
    return getThumbGapMetrics(trackWidth, pct).activeWidth;
  };

  const renderSeekGeometry = () => {
    const trackWidth = seekContainer?.clientWidth ?? 0;
    const { activeWidth, inactiveLeft, thumbLeft } = getThumbGapMetrics(
      trackWidth,
      visualPercentage
    );
    seekContainer?.style.setProperty("--thumb-left", `${thumbLeft}px`);
    seekContainer?.style.setProperty("--active-width", `${activeWidth}px`);
    seekContainer?.style.setProperty("--inactive-left", `${inactiveLeft}px`);
    if (wavePathEl) {
      const effectiveMorph = waveState.morph * getWaveWidthFactor(activeWidth);
      const strokeWidth = getWaveStrokeWidth(effectiveMorph);
      const amplitude = WAVE_AMPLITUDE * effectiveMorph;
      wavePathEl.setAttribute("stroke-width", strokeWidth.toFixed(2));
      wavePathEl.setAttribute(
        "d",
        buildWavePath({
          width: activeWidth,
          phase: waveState.phase,
          amplitude,
          strokeWidth,
        })
      );
    }
  };

  const stopMotionLoop = () => {
    if (animRaf) {
      cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
    lastAnimTs = 0;
  };

  const getWaveTarget = (activeWidth: number): 0 | 1 =>
    shouldAnimateWave(
      activeWidth,
      lastState === "playing",
      waveState.morph >= 0.05
    );

  const applyActualSeekUI = (
    percentage: number,
    timeSeconds: number,
    syncInputValue = true
  ) => {
    const clamped = clamp(percentage, 0, 100);
    actualPercentage = clamped;
    if (syncInputValue) progress.value = String(clamped);
    progress.style.setProperty("--progress", `${clamped}%`);
    setTimeText(currentLabel, formatTime(timeSeconds), false);
  };

  const applyVisualSeekUI = (percentage: number) => {
    const clamped = clamp(percentage, 0, 100);
    visualPercentage = clamped;
    seekContainer?.style.setProperty("--progress", `${clamped}%`);
    renderSeekGeometry();
  };

  const setSeekingFlag = (active: boolean) => {
    if (active) {
      progress.dataset.seeking = "true";
    } else {
      delete progress.dataset.seeking;
    }
  };

  const snapSeekTo = (percentage: number, timeSeconds: number) => {
    const clamped = clamp(percentage, 0, 100);
    applyActualSeekUI(clamped, timeSeconds, true);
    seekTargetPercentage = clamped;
    seekState = { position: clamped, velocity: 0 };
    seekMode = "track";
    seekSettled = true;
    setSeekingFlag(false);
    applyVisualSeekUI(clamped);
  };

  const stepPlayerMotion = (ts: number) => {
    animRaf = 0;
    const duration = getValidDuration();

    if (prefersReducedMotion() || document.hidden) {
      waveState = { morph: 0, velocity: 0, phase: waveState.phase };
      const fallbackPct =
        duration !== null && !isScrubbing && !audio.seeking
          ? computeProgressPercent(audio.currentTime, duration)
          : actualPercentage;
      const fallbackTime =
        duration !== null ? computeSeekTime(fallbackPct, duration) : 0;
      snapSeekTo(fallbackPct, fallbackTime);
      return;
    }

    const dt = lastAnimTs ? Math.min(0.1, (ts - lastAnimTs) / 1000) : 0;
    lastAnimTs = ts;

    if (
      lastState === "playing" &&
      !isScrubbing &&
      !audio.seeking &&
      duration !== null
    ) {
      const livePct = computeProgressPercent(audio.currentTime, duration);
      applyActualSeekUI(livePct, audio.currentTime, true);
      seekTargetPercentage = livePct;
    }

    const seekRes = stepSeekProgress(
      seekState,
      seekTargetPercentage,
      dt,
      seekMode
    );
    seekState = seekRes.state;
    seekSettled = seekRes.settled;

    if (seekSettled && !isScrubbing) {
      seekMode = "track";
      setSeekingFlag(false);
    } else {
      setSeekingFlag(isScrubbing || seekMode !== "track");
    }

    const activeWidth = getCurrentActiveWidth(seekState.position);
    const waveTarget = getWaveTarget(activeWidth);
    const waveRes = stepWaveMorph(waveState, waveTarget, dt);
    const waveInfluence = Math.min(1, waveRes.state.morph);
    const phase =
      (waveRes.state.phase +
        getSeekPhaseOffset(seekState.velocity, dt) * waveInfluence +
        Math.PI * 2) %
      (Math.PI * 2);
    waveState = { ...waveRes.state, phase };

    applyVisualSeekUI(seekState.position);

    const needsMoreFrames =
      lastState === "playing" || !waveRes.settled || !seekSettled;
    if (needsMoreFrames) {
      animRaf = requestAnimationFrame(stepPlayerMotion);
    } else {
      lastAnimTs = 0;
    }
  };

  function syncPlayerMotion() {
    if (prefersReducedMotion() || document.hidden) {
      stopMotionLoop();
      waveState = { morph: 0, velocity: 0, phase: waveState.phase };
      const duration = getValidDuration();
      const time =
        duration !== null ? computeSeekTime(actualPercentage, duration) : 0;
      snapSeekTo(actualPercentage, time);
      return;
    }

    if (lastState === "playing" || waveState.morph > 0 || !seekSettled) {
      if (!animRaf) {
        renderSeekGeometry();
        lastAnimTs = 0;
        animRaf = requestAnimationFrame(stepPlayerMotion);
      }
    } else {
      stopMotionLoop();
      renderSeekGeometry();
    }
  }

  const setVisualSeekTarget = (percentage: number, mode: SeekMode) => {
    const clamped = clamp(percentage, 0, 100);
    seekTargetPercentage = clamped;
    seekMode = mode;

    if (prefersReducedMotion() || document.hidden) {
      const duration = getValidDuration();
      const time = duration !== null ? computeSeekTime(clamped, duration) : 0;
      snapSeekTo(clamped, time);
      return;
    }

    seekSettled =
      Math.abs(clamped - seekState.position) < 0.02 &&
      Math.abs(seekState.velocity) < 0.15;
    if (seekSettled && !isScrubbing) {
      seekMode = "track";
      setSeekingFlag(false);
      applyVisualSeekUI(clamped);
    } else {
      setSeekingFlag(isScrubbing || mode !== "track");
      syncPlayerMotion();
    }
  };

  if (seekContainer && typeof ResizeObserver !== "undefined") {
    new ResizeObserver(renderSeekGeometry).observe(seekContainer);
  }
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !isScrubbing && !audio.seeking) {
      const duration = getValidDuration();
      if (duration !== null) {
        snapSeekTo(
          computeProgressPercent(audio.currentTime, duration),
          audio.currentTime
        );
      }
    }
    syncPlayerMotion();
  });

  const resetProgressUI = () => {
    isScrubbing = false;
    scrubInputsInGesture = 0;
    committedScrubValue = null;
    setProgressDisabled(true);
    snapSeekTo(0, 0);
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
    isFadingOut = false;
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
        if (isFadingOut || audio.paused) return false;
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

  function fadeOutAndPause(duration = 220): Promise<void> {
    if (audio.paused) {
      cancelFade();
      fadeProgress = 1;
      audio.volume = userVolume;
      return Promise.resolve();
    }
    if (isFadingOut && fadePromise) return fadePromise;

    cancelFade();
    isFadingOut = true;
    updatePlayerUI();

    const startFactor = fadeProgress;

    fadePromise = new Promise(resolve => {
      fadeResolve = resolve;

      const finish = () => {
        clearFadeTimers();
        audio.pause();
        isFadingOut = false;
        fadeProgress = 1;
        audio.volume = userVolume;
        fadePromise = null;
        fadeResolve = null;
        updatePlayerUI();
        resolve();
      };

      fadeFallbackTimer = setTimeout(finish, duration + 50);
      animateFade(
        duration,
        ratio => {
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
  volume.value = String(userVolume);
  volume.style.setProperty("--progress", `${userVolume * 100}%`);

  volume.addEventListener("input", () => {
    userVolume = clamp(Number(volume.value));
    audio.volume = userVolume * fadeProgress;
    volume.style.setProperty("--progress", `${userVolume * 100}%`);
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

    if (isScrubbing || audio.seeking) return;

    const percentage =
      duration !== null
        ? computeProgressPercent(audio.currentTime, duration)
        : 0;
    applyActualSeekUI(percentage, audio.currentTime, true);
    const mode: SeekMode =
      seekMode === "jump" && !seekSettled ? "jump" : "track";
    setVisualSeekTarget(percentage, mode);
  }

  function commitSeek(percentage: number, mode: SeekMode): void {
    const duration = getValidDuration();
    if (duration === null) return;
    const clamped = clamp(percentage, 0, 100);
    const time = computeSeekTime(clamped, duration);
    audio.currentTime = time;
    applyActualSeekUI(clamped, time, false);
    setVisualSeekTarget(clamped, mode);
  }

  function cancelScrub(): void {
    if (!isScrubbing) return;
    isScrubbing = false;
    scrubInputsInGesture = 0;
    committedScrubValue = null;
    updateProgress();
  }

  function finishScrub(): void {
    if (!isScrubbing) return;
    isScrubbing = false;
    const hadInput = scrubInputsInGesture > 0;
    scrubInputsInGesture = 0;

    if (!hadInput) {
      updateProgress();
      return;
    }

    const percentage = clamp(Number(progress.value), 0, 100);
    committedScrubValue = percentage;
    commitSeek(percentage, "jump");
  }

  progress.addEventListener("pointerdown", () => {
    if (progress.disabled) return;
    isScrubbing = true;
    scrubInputsInGesture = 0;
    committedScrubValue = null;
  });

  progress.addEventListener("input", () => {
    const duration = getValidDuration();
    if (duration === null) return;
    committedScrubValue = null;
    const percentage = clamp(Number(progress.value), 0, 100);
    const time = computeSeekTime(percentage, duration);

    applyActualSeekUI(percentage, time, false);

    if (isScrubbing) {
      scrubInputsInGesture += 1;
      const mode: SeekMode = scrubInputsInGesture >= 2 ? "scrub" : "jump";
      setVisualSeekTarget(percentage, mode);
    } else {
      audio.currentTime = time;
      setVisualSeekTarget(percentage, "jump");
    }
  });

  progress.addEventListener("change", () => {
    isScrubbing = false;
    scrubInputsInGesture = 0;

    const percentage = clamp(Number(progress.value), 0, 100);
    if (
      committedScrubValue !== null &&
      Math.abs(percentage - committedScrubValue) < 1e-4
    ) {
      committedScrubValue = null;
      return;
    }

    committedScrubValue = null;
    commitSeek(percentage, "jump");
  });

  progress.addEventListener("pointercancel", cancelScrub);
  progress.addEventListener("blur", finishScrub);

  progress.addEventListener("pointerup", () => {
    requestAnimationFrame(finishScrub);
  });

  progress.addEventListener("keydown", event => {
    const duration = getValidDuration();
    if (progress.disabled || duration === null) {
      return;
    }

    const baseTime = audio.seeking
      ? computeSeekTime(actualPercentage, duration)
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
    isScrubbing = false;
    scrubInputsInGesture = 0;
    committedScrubValue = null;
    const targetPct = computeProgressPercent(targetTime, duration);
    audio.currentTime = targetTime;
    applyActualSeekUI(targetPct, targetTime, true);
    setVisualSeekTarget(targetPct, "jump");
  });

  async function playAudio(): Promise<void> {
    if (isResolvingTrack || !audio.hasAttribute("src")) return;
    if (audio.ended) audio.currentTime = 0;

    if (isFadingOut) {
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
      isBuffering = false;
      updatePlayerUI();
    }
  }

  function startStreamOnServer(trackId: string, server: string, reqId: number) {
    if (reqId !== requestId) return;

    clearWatchdog();
    hasError = false;
    activeTrackId = trackId;
    activeStreamServer = server;
    attemptedStreamServers.add(server);
    isBuffering = true;

    audio.src = buildStreamUrl(server, trackId);
    audio.load();
    updatePlayerUI();

    streamWatchdog = setTimeout(() => {
      if (reqId === requestId && isBuffering && audio.readyState < 2) {
        void failoverStream(reqId);
      }
    }, STREAM_LOAD_TIMEOUT_MS);

    if (shouldAutoPlay) {
      void playAudio();
    }
  }

  async function failoverStream(reqId: number): Promise<void> {
    if (reqId !== requestId || !activeTrackId) return;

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
      if (reqId !== requestId || !activeTrackId) return;
      nextServer = serverPool
        .getServers()
        .find(s => !attemptedStreamServers.has(s));
    }

    if (nextServer) {
      startStreamOnServer(activeTrackId, nextServer, reqId);
      return;
    }

    // All known servers failed for this stream.
    shouldAutoPlay = false;
    isBuffering = false;
    hasError = true;
    resetAudioElement();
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
    const duration = getValidDuration();
    if (resumed && duration !== null) {
      snapSeekTo(
        computeProgressPercent(audio.currentTime, duration),
        audio.currentTime
      );
    }
    updateProgress();
  });

  audio.addEventListener("durationchange", updateProgress);
  audio.addEventListener("timeupdate", updateProgress);
  audio.addEventListener("seeked", updateProgress);

  audio.addEventListener("play", updatePlayerUI);
  audio.addEventListener("pause", () => {
    isBuffering = false;
    updatePlayerUI();
  });
  audio.addEventListener("playing", () => {
    clearWatchdog();
    hasError = false;
    setBuffering(false);
  });
  audio.addEventListener("canplay", () => {
    clearWatchdog();
    hasError = false;
    setBuffering(false);
  });
  audio.addEventListener("waiting", () => {
    if (!audio.paused) setBuffering(true);
  });
  audio.addEventListener("stalled", () => {
    if (!audio.paused) setBuffering(true);
  });
  audio.addEventListener("error", () => {
    if (!audio.hasAttribute("src")) return;
    void failoverStream(requestId);
  });
  audio.addEventListener("ended", () => {
    audio.currentTime = 0;
    applyActualSeekUI(0, 0, true);
    setVisualSeekTarget(0, "jump");
    updatePlayerUI();
  });

  function togglePlayback() {
    if (isResolvingTrack) return;

    if (hasError && audio.dataset.track) {
      void loadTrack(audio.dataset.track, audio.loop);
      return;
    }

    if (!audio.hasAttribute("src")) return;

    if (audio.paused || isFadingOut) {
      shouldAutoPlay = true;
      void playAudio();
    } else {
      shouldAutoPlay = false;
      void fadeOutAndPause();
    }
  }

  playButton.addEventListener("click", togglePlayback);

  async function loadTrack(trackUrl: string, loop: boolean): Promise<void> {
    const currentRequest = ++requestId;
    resolveController?.abort();

    const controller = new AbortController();
    resolveController = controller;

    hasError = false;
    isResolvingTrack = true;
    isBuffering = false;
    activeTrackId = null;
    activeStreamServer = null;
    attemptedStreamServers = new Set();
    pendingResumeTime = 0;
    shouldAutoPlay = true;
    audio.dataset.track = trackUrl;
    audio.loop = loop;
    resetProgressUI();
    updatePlayerUI();

    const fadeDone = fadeOutAndPause(180);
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
          if (currentRequest !== requestId) return;
          ({ id: trackId, server: preferredServer } = await resolveTrack());
        }
        resolvedTracks.set(trackUrl, trackId);
      }

      await fadeDone;
      if (currentRequest !== requestId) return;
      resetAudioElement();
      resolveController = null;
      isResolvingTrack = false;

      startStreamOnServer(trackId, preferredServer, currentRequest);
    } catch (error) {
      if (currentRequest !== requestId) return;
      resolveController = null;
      isResolvingTrack = false;
      isBuffering = false;

      if (!isAbortError(error)) {
        hasError = true;
        shouldAutoPlay = false;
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

    showPlayer();
    setTrackLabel(link.dataset.artist, link.dataset.title);
    audiusLink.href = trackUrl;

    if (audio.dataset.track === trackUrl && !hasError) {
      if (!isResolvingTrack && audio.hasAttribute("src")) {
        togglePlayback();
      }
      return;
    }

    await loadTrack(trackUrl, link.dataset.loop === "true");
  }

  const clearTrackState = () => {
    const req = ++requestId;
    resolveController?.abort();
    resolveController = null;
    clearWatchdog();
    isResolvingTrack = false;
    isBuffering = false;
    hasError = false;
    shouldAutoPlay = false;
    delete audio.dataset.track;
    activeTrackId = null;
    activeStreamServer = null;
    audio.loop = false;
    hidePlayer();
    return req;
  };

  closeButton.addEventListener("click", async () => {
    const closeRequest = clearTrackState();

    await fadeOutAndPause(200);
    if (closeRequest !== requestId) return;

    resetAudioElement();
    resetProgressUI();
    setTrackLabel();
    updatePlayerUI();
  });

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
      void fadeOutAndPause(200).then(() => {
        if (swapRequest === requestId) resetAudioElement();
      });
    } else {
      resetAudioElement();
    }
  }

  player.dataset.waveReady = "true";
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

document.addEventListener("click", (event: MouseEvent) => {
  if (!(event.target instanceof Element)) return;
  const link = event.target.closest<HTMLElement>("[data-audius-track]");
  if (!link || !activePlayer) return;

  event.preventDefault();
  void activePlayer.selectTrack(link);
});

document.addEventListener("astro:before-swap", event => {
  activePlayer?.beforeSwap((event as { newDocument?: Document }).newDocument);
});

document.addEventListener("astro:before-preparation", () => {
  void activePlayer?.fadeOutAndPause(200);
});
