import { parseLrc } from "./lrc.js";

const DB_NAME = "videoke-offline-library";
const DB_VERSION = 1;
const BUILT_IN_SONGS = [
  {
    id: "builtin-sabay-sa-liwanag",
    key: "sabay sa liwanag",
    title: "Sabay sa Liwanag",
    audioPath: "./songs/sabay-sa-liwanag.wav",
    lyricsPath: "./songs/sabay-sa-liwanag.lrc",
    audioName: "Sabay sa Liwanag.wav",
  },
];

const elements = {
  audioFiles: document.querySelector("#audio-files"),
  lyricFiles: document.querySelector("#lyric-files"),
  libraryList: document.querySelector("#library-list"),
  emptyLibrary: document.querySelector("#empty-library"),
  songCount: document.querySelector("#song-count"),
  search: document.querySelector("#search-input"),
  audio: document.querySelector("#audio-player"),
  songTitle: document.querySelector("#song-title"),
  songArtist: document.querySelector("#song-artist"),
  lyricsBadge: document.querySelector("#lyrics-badge"),
  previousLine: document.querySelector("#previous-line"),
  currentLine: document.querySelector("#current-line"),
  nextLine: document.querySelector("#next-line"),
  nowPlaying: document.querySelector("#now-playing-label"),
  stageHint: document.querySelector("#stage-hint"),
  playButton: document.querySelector("#play-button"),
  currentTime: document.querySelector("#current-time"),
  duration: document.querySelector("#duration"),
  seekBar: document.querySelector("#seek-bar"),
  volume: document.querySelector("#volume-control"),
  offsetValue: document.querySelector("#offset-value"),
  message: document.querySelector("#player-message"),
  connectionStatus: document.querySelector("#connection-status"),
  installButton: document.querySelector("#install-button"),
  stage: document.querySelector("#stage"),
};

let database;
let tracks = [];
let selectedTrack = null;
let parsedLyrics = { lines: [], embeddedOffsetMs: 0 };
let audioUrl = null;
let seekInProgress = false;
let deferredInstallPrompt = null;
let lastRenderedState = "";

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("tracks")) {
        request.result.createObjectStore("tracks", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function storeRequest(mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("tracks", mode);
    const request = operation(transaction.objectStore("tracks"));
    let result;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error || new Error("Library storage transaction failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Library storage transaction failed."));
  });
}

function getAllTracks() {
  return storeRequest("readonly", (store) => store.getAll());
}

function saveTrack(track) {
  return storeRequest("readwrite", (store) => store.put(track));
}

function deleteTrack(id) {
  return storeRequest("readwrite", (store) => store.delete(id));
}

async function loadBuiltInSongs() {
  for (const song of BUILT_IN_SONGS) {
    let track = tracks.find((item) => item.id === song.id || item.key === song.key);
    if (track && track.audioBlob) continue;

    const [audioResponse, lyricsResponse] = await Promise.all([
      fetch(song.audioPath),
      fetch(song.lyricsPath),
    ]);
    if (!audioResponse.ok) throw new Error(`Could not load ${song.audioName} (${audioResponse.status}).`);
    if (!lyricsResponse.ok) throw new Error(`Could not load lyrics for ${song.title} (${lyricsResponse.status}).`);

    const audioBlob = await audioResponse.blob();
    const lrcText = await lyricsResponse.text();
    if (!track) {
      track = {
        id: song.id,
        key: song.key,
        title: song.title,
        offsetMs: 0,
        updatedAt: Date.now(),
      };
      tracks.push(track);
    }

    track.title = song.title;
    track.audioName = song.audioName;
    track.audioType = audioBlob.type || "audio/wav";
    track.audioBlob = audioBlob;
    track.lrcText = track.lrcText || lrcText;
    const metadata = parseLrc(track.lrcText);
    track.artist = metadata.artist || track.artist || "";
    track.title = metadata.title || song.title;
    track.builtIn = true;
    track.updatedAt = Date.now();
    await saveTrack(track);
  }
}

function baseName(filename) {
  return filename.replace(/\.[^.]+$/, "").trim();
}

function trackKey(filename) {
  return baseName(filename).normalize("NFKC").toLocaleLowerCase();
}

function createTrack(filename) {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    key: trackKey(filename),
    title: baseName(filename) || filename,
    audioName: "",
    audioType: "",
    audioBlob: null,
    lrcText: "",
    offsetMs: 0,
    updatedAt: Date.now(),
  };
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function setMessage(message, isError = false) {
  elements.message.textContent = message;
  elements.message.classList.toggle("error", isError);
}

function renderLibrary() {
  const query = elements.search.value.trim().toLocaleLowerCase();
  const visibleTracks = tracks
    .filter((track) => `${track.title} ${track.artist || ""}`.toLocaleLowerCase().includes(query))
    .sort((a, b) => a.title.localeCompare(b.title));

  elements.songCount.textContent = String(tracks.filter((track) => track.audioBlob).length);
  elements.libraryList.replaceChildren();
  elements.emptyLibrary.classList.toggle("hidden", tracks.length > 0);

  for (const track of visibleTracks) {
    const row = document.createElement("button");
    row.type = "button";
    row.className = `song-row${selectedTrack && selectedTrack.id === track.id ? " selected" : ""}`;
    row.disabled = !track.audioBlob;
    row.setAttribute("aria-label", `${track.title}${track.artist ? `, by ${track.artist}` : ""}${track.lrcText ? ", synced lyrics available" : ", no lyrics yet"}`);

    const icon = document.createElement("span");
    icon.className = "song-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "♫";
    const copy = document.createElement("span");
    copy.className = "song-copy";
    const name = document.createElement("span");
    name.className = "song-name";
    name.textContent = track.title;
    const meta = document.createElement("span");
    meta.className = "song-meta";
    const trackStatus = track.builtIn
      ? `Original demo${track.lrcText ? " · Synced lyrics" : ""}`
      : track.audioBlob ? (track.lrcText ? "Synced lyrics" : "No lyrics") : "Audio missing";
    meta.textContent = [track.artist, trackStatus].filter(Boolean).join(" · ");
    const status = document.createElement("span");
    status.className = "song-status";
    status.textContent = selectedTrack && selectedTrack.id === track.id ? "●" : "";

    copy.append(name, meta);
    row.append(icon, copy, status);
    row.addEventListener("click", () => selectTrack(track.id));
    elements.libraryList.append(row);
  }
}

function renderLyrics(force = false) {
  if (!selectedTrack || parsedLyrics.lines.length === 0) {
    elements.previousLine.textContent = "";
    elements.currentLine.textContent = selectedTrack ? "Lyrics not added yet" : "Pick a song and let’s sing";
    elements.nextLine.textContent = selectedTrack ? "Add a matching .lrc file to sync lyrics" : "Your synced lyrics will appear here";
    return;
  }

  const effectiveTime = (elements.audio.currentTime * 1000) - parsedLyrics.embeddedOffsetMs - selectedTrack.offsetMs;
  let index = -1;
  let low = 0;
  let high = parsedLyrics.lines.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (parsedLyrics.lines[middle].timeMs <= effectiveTime) {
      index = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  const current = parsedLyrics.lines[index];
  const next = parsedLyrics.lines[index + 1];
  const previous = parsedLyrics.lines[index - 1];
  const wordIndex = current && current.words.length
    ? current.words.reduce((active, word, wordPosition) => word.timeMs <= effectiveTime ? wordPosition : active, -1)
    : -1;
  const state = `${index}:${wordIndex}`;
  if (!force && state === lastRenderedState) return;
  lastRenderedState = state;
  elements.previousLine.textContent = previous ? previous.text : "";
  elements.nextLine.textContent = current ? (next ? next.text : "") : parsedLyrics.lines[0].text;
  elements.currentLine.replaceChildren();
  if (!current) {
    elements.currentLine.textContent = "";
    return;
  }

  if (current.words.length > 0) {
    current.words.forEach((word, position) => {
      const span = document.createElement("span");
      span.textContent = word.text;
      if (position === wordIndex) span.className = "word-highlight";
      elements.currentLine.append(span);
    });
  } else {
    elements.currentLine.textContent = current.text;
  }
}

function updateSelectedLyrics(track) {
  selectedTrack = track;
  parsedLyrics = track.lrcText ? parseLrc(track.lrcText) : { lines: [], embeddedOffsetMs: 0 };
  track.title = parsedLyrics.title || track.title;
  track.artist = parsedLyrics.artist || track.artist || "";
  lastRenderedState = "";
  elements.songTitle.textContent = track.title;
  elements.songArtist.textContent = track.artist;
  elements.songArtist.classList.toggle("hidden", !track.artist);
  elements.lyricsBadge.textContent = track.lrcText ? (parsedLyrics.lines.length ? "SYNCED LYRICS" : "CHECK LYRICS") : "NO LYRICS";
  elements.lyricsBadge.classList.toggle("has-lyrics", parsedLyrics.lines.length > 0);
  elements.stageHint.textContent = parsedLyrics.lines.length
    ? "Lyrics sync from your .lrc file · adjust timing below"
    : "Add a matching .lrc file to show synced lyrics";
  elements.offsetValue.textContent = `${(track.offsetMs / 1000).toFixed(1)}s`;
  renderLyrics(true);
}

async function selectTrack(id) {
  const track = tracks.find((item) => item.id === id);
  if (!track || !track.audioBlob) return;
  updateSelectedLyrics(track);

  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = URL.createObjectURL(track.audioBlob);
  elements.audio.src = audioUrl;
  elements.audio.load();
  elements.audio.pause();
  elements.nowPlaying.textContent = "READY TO SING";
  elements.playButton.textContent = "▶";
  elements.playButton.setAttribute("aria-label", "Play");
  elements.seekBar.value = "0";
  renderLibrary();
  setMessage(parsedLyrics.lines.length ? "" : "No timed lyrics found. Add or check this song’s .lrc file.");
}

async function importAudio(files) {
  for (const file of files) {
    const key = trackKey(file.name);
    const existing = tracks.find((track) => track.key === key);
    const track = existing || createTrack(file.name);
    const metadata = track.lrcText ? parseLrc(track.lrcText) : {};
    track.title = metadata.title || track.title || baseName(file.name) || file.name;
    track.artist = metadata.artist || track.artist || "";
    track.audioName = file.name;
    track.audioType = file.type || "audio/mpeg";
    track.audioBlob = file;
    track.builtIn = false;
    track.updatedAt = Date.now();
    await saveTrack(track);
    if (!existing) tracks.push(track);
  }
  renderLibrary();
  setMessage(`${files.length} song${files.length === 1 ? "" : "s"} added to your offline song book.`);
  const selectedWasReplaced = selectedTrack && files.some((file) => trackKey(file.name) === selectedTrack.key);
  if (selectedWasReplaced) {
    await selectTrack(selectedTrack.id);
  } else if (!selectedTrack && tracks.some((track) => track.audioBlob)) {
    const first = tracks.find((track) => track.audioBlob);
    await selectTrack(first.id);
  }
}

async function importLyrics(files) {
  let matched = 0;
  for (const file of files) {
    const key = trackKey(file.name);
    let track = tracks.find((item) => item.key === key);
    if (!track) {
      track = createTrack(file.name);
      tracks.push(track);
    }
    track.lrcText = await file.text();
    const metadata = parseLrc(track.lrcText);
    track.title = metadata.title || track.title;
    track.artist = metadata.artist || track.artist || "";
    track.updatedAt = Date.now();
    await saveTrack(track);
    if (track.audioBlob) matched += 1;
  }
  renderLibrary();
  if (selectedTrack) {
    const updated = tracks.find((track) => track.id === selectedTrack.id);
    if (updated) updateSelectedLyrics(updated);
  }
  setMessage(matched === files.length
    ? `${files.length} lyric file${files.length === 1 ? "" : "s"} matched to audio.`
    : `${files.length} lyric file${files.length === 1 ? "" : "s"} saved. Add audio with the same filename to pair them.`);
}

function adjustOffset(deltaMs) {
  if (!selectedTrack) {
    setMessage("Select a song before adjusting lyric timing.");
    return;
  }
  selectedTrack.offsetMs += deltaMs;
  elements.offsetValue.textContent = `${(selectedTrack.offsetMs / 1000).toFixed(1)}s`;
  saveTrack(selectedTrack).catch((error) => {
    setMessage(`Could not save timing adjustment: ${error.message}`, true);
  });
  lastRenderedState = "";
  renderLyrics(true);
}

function togglePlayback() {
  if (!selectedTrack) {
    setMessage("Add and select a song first.");
    return;
  }
  if (elements.audio.paused) {
    elements.audio.play().catch((error) => setMessage(`Could not play this audio file: ${error.message}`, true));
  } else {
    elements.audio.pause();
  }
}

function setFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch((error) => setMessage(`Could not exit full screen: ${error.message}`, true));
  } else if (elements.stage.requestFullscreen) {
    elements.stage.requestFullscreen().catch((error) => setMessage(`Could not enter full screen: ${error.message}`, true));
  }
}

function updateConnectionStatus() {
  elements.connectionStatus.textContent = navigator.onLine ? "Offline-ready" : "Offline";
}

elements.audioFiles.addEventListener("change", async (event) => {
  const files = [...event.target.files];
  event.target.value = "";
  if (!files.length) return;
  try {
    await importAudio(files);
  } catch (error) {
    setMessage(`Could not save songs to this device: ${error.message}`, true);
  }
});

elements.lyricFiles.addEventListener("change", async (event) => {
  const files = [...event.target.files];
  event.target.value = "";
  if (!files.length) return;
  try {
    await importLyrics(files);
  } catch (error) {
    setMessage(`Could not save lyrics to this device: ${error.message}`, true);
  }
});

elements.search.addEventListener("input", renderLibrary);
elements.playButton.addEventListener("click", togglePlayback);
document.querySelector("#back-button").addEventListener("click", () => { elements.audio.currentTime = Math.max(0, elements.audio.currentTime - 5); });
document.querySelector("#forward-button").addEventListener("click", () => { elements.audio.currentTime = Math.min(elements.audio.duration || 0, elements.audio.currentTime + 5); });
document.querySelector("#fullscreen-button").addEventListener("click", setFullscreen);
elements.volume.addEventListener("input", () => { elements.audio.volume = Number(elements.volume.value); });
elements.seekBar.addEventListener("input", () => {
  seekInProgress = true;
  const duration = elements.audio.duration || 0;
  elements.currentTime.textContent = formatTime((Number(elements.seekBar.value) / 1000) * duration);
});
elements.seekBar.addEventListener("change", () => {
  const duration = elements.audio.duration || 0;
  elements.audio.currentTime = (Number(elements.seekBar.value) / 1000) * duration;
  seekInProgress = false;
  lastRenderedState = "";
  renderLyrics(true);
});
document.querySelector("#offset-minus-large").addEventListener("click", () => adjustOffset(-1000));
document.querySelector("#offset-minus-small").addEventListener("click", () => adjustOffset(-100));
document.querySelector("#offset-plus-small").addEventListener("click", () => adjustOffset(100));
document.querySelector("#offset-plus-large").addEventListener("click", () => adjustOffset(1000));

elements.audio.addEventListener("loadedmetadata", () => {
  elements.duration.textContent = formatTime(elements.audio.duration);
});
elements.audio.addEventListener("timeupdate", () => {
  elements.currentTime.textContent = formatTime(elements.audio.currentTime);
  if (!seekInProgress && Number.isFinite(elements.audio.duration) && elements.audio.duration > 0) {
    elements.seekBar.value = String(Math.round((elements.audio.currentTime / elements.audio.duration) * 1000));
  }
  renderLyrics();
});
elements.audio.addEventListener("play", () => {
  elements.nowPlaying.textContent = "NOW SINGING";
  elements.playButton.textContent = "Ⅱ";
  elements.playButton.setAttribute("aria-label", "Pause");
});
elements.audio.addEventListener("pause", () => {
  elements.nowPlaying.textContent = "PAUSED";
  elements.playButton.textContent = "▶";
  elements.playButton.setAttribute("aria-label", "Play");
});
elements.audio.addEventListener("ended", () => {
  elements.nowPlaying.textContent = "SONG COMPLETE";
  elements.playButton.textContent = "▶";
  elements.playButton.setAttribute("aria-label", "Play");
});
elements.audio.addEventListener("error", () => {
  if (selectedTrack) setMessage(`This browser could not decode ${selectedTrack.audioName}. Try MP3, WAV, or M4A.`, true);
});
document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable) return;
  if (event.code === "Space") {
    event.preventDefault();
    togglePlayback();
  } else if (event.key.toLowerCase() === "f") {
    setFullscreen();
  } else if (event.key === "ArrowLeft") {
    elements.audio.currentTime = Math.max(0, elements.audio.currentTime - 5);
  } else if (event.key === "ArrowRight") {
    elements.audio.currentTime = Math.min(elements.audio.duration || 0, elements.audio.currentTime + 5);
  }
});
document.addEventListener("fullscreenchange", () => {
  elements.stage.classList.toggle("fullscreen-stage", Boolean(document.fullscreenElement));
  document.querySelector("#fullscreen-button").setAttribute("aria-label", document.fullscreenElement ? "Exit full screen" : "Enter full screen");
});
window.addEventListener("online", updateConnectionStatus);
window.addEventListener("offline", updateConnectionStatus);
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  elements.installButton.classList.remove("hidden");
});
elements.installButton.addEventListener("click", async () => {
  if (!deferredInstallPrompt) return;
  await deferredInstallPrompt.prompt();
  deferredInstallPrompt = null;
  elements.installButton.classList.add("hidden");
});

async function start() {
  updateConnectionStatus();
  let offlineSetupError = null;
  if ("serviceWorker" in navigator) {
    try {
      await navigator.serviceWorker.register("./sw.js");
      await navigator.serviceWorker.ready;
    } catch (error) {
      offlineSetupError = error;
    }
  }

  try {
    database = await openDatabase();
    tracks = await getAllTracks();
    let builtInSongError = null;
    try {
      await loadBuiltInSongs();
    } catch (error) {
      builtInSongError = error;
    }
    renderLibrary();
    const firstPlayable = tracks.find((track) => track.audioBlob);
    if (firstPlayable) await selectTrack(firstPlayable.id);
    if (builtInSongError) setMessage(`Could not load the included song: ${builtInSongError.message}`, true);
    else if (offlineSetupError) setMessage(`Offline app setup failed: ${offlineSetupError.message}`, true);
  } catch (error) {
    setMessage(`Could not open this device’s song library: ${error.message}`, true);
    elements.emptyLibrary.textContent = "Local storage is unavailable. Try opening this app in a supported browser.";
  }
}

start();
