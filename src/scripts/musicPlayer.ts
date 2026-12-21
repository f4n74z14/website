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
  readDatasetJson,
  safeStorageGet,
  safeStorageSet,
} from "@/utils/client";
import { bindSwipeToDismiss, playFlipEntrance } from "@/scripts/motion";

type M3eControlElement = HTMLElement & {
  disabled: boolean;
};

type M3eSeekbarHost = M3eControlElement & {
  value: number;
  max: number;
  readonly seeking?: boolean;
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

  let lastCurrentText = "0:00";
  let lastDurationText = "0:00";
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

  const showPlayer = (originRect?: DOMRect) => {
    const wasClosed = player.dataset.open !== "true";
    player.inert = false;
    player.setAttribute("aria-hidden", "false");
    player.dataset.open = "true";
    if (wasClosed && originRect && dock) {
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

  const resetProgressUI = () => {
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
    if (progress.seeking) return;

    const current =
      duration !== null ? clamp(audio.currentTime, 0, duration) : 0;
    setTimeText(currentLabel, formatTime(current), false);
  }

  progress.addEventListener("input", () => {
    const duration = getValidDuration();
    if (duration === null) return;
    setTimeText(
      currentLabel,
      formatTime(clamp(progress.value, 0, duration)),
      false
    );
  });

  // Override M3E's default 1s keyboard step when step="0" so Arrow keys scrub in 5s jumps.
  progress.addEventListener(
    "keydown",
    event => {
      const duration = getValidDuration();
      if (progress.disabled || duration === null) return;

      let targetTime: number | null = null;
      if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
        targetTime = clamp(audio.currentTime - 5, 0, duration);
      } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
        targetTime = clamp(audio.currentTime + 5, 0, duration);
      } else if (event.key === "Home") {
        targetTime = 0;
      } else if (event.key === "End") {
        targetTime = duration;
      }

      if (targetTime === null) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      audio.currentTime = targetTime;
      progress.value = targetTime;
      setTimeText(currentLabel, formatTime(targetTime), false);
    },
    { capture: true }
  );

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
    setTimeText(currentLabel, "0:00", false);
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

    showPlayer(link.getBoundingClientRect());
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

  const closePlayer = async () => {
    const closeRequest = clearTrackState();

    await fadeOutAndPause(200);
    if (closeRequest !== requestId) return;

    resetAudioElement();
    resetProgressUI();
    setTrackLabel();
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
      void fadeOutAndPause(200).then(() => {
        if (swapRequest === requestId) resetAudioElement();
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
