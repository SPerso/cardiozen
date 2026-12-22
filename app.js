'use strict';
const $ = (id) => document.getElementById(id);
const DEFAULT = {
  scene: 'ocean',
  mode: 'coherence',
  customDuration: 5,
  inhale: 5,
  exhale: 5,
  nature: 'ocean',
  music: 'none',
  natureVolume: 55,
  musicVolume: 35,
  muted: false,
  waveColor: '#9debd9',
  waveAmplitude: 56,
  waveGlow: 75,
  brightness: 87,
  hideNumbers: false,
  night: false,
  reduceMotion: false,
  threshold: null,
  natureMix: {},
};
let storageAlert = false;
function restore(key, fallback) {
  try {
    const value = localStorage.getItem('cardiozen.' + key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}
function persist(key, value) {
  try {
    localStorage.setItem('cardiozen.' + key, JSON.stringify(value));
    return true;
  } catch {
    if (!storageAlert) {
      storageAlert = true;
      toast('Le navigateur ne permet pas de conserver les données localement.');
    }
    return false;
  }
}
let prefs = { ...DEFAULT, ...restore('preferences', {}) };
let history = restore('history', []);
if (!Array.isArray(history)) history = [];
let session = null,
  state = 'idle',
  pendingId = null,
  customImage = null,
  customMusic = null,
  customImageURL = null,
  mediaDB;
let bluetoothDevice = null,
  bluetoothCharacteristic = null,
  latestRate = null,
  beforeSource = 'manuel',
  afterSource = 'manuel';
let toastTimer,
  installPrompt = null,
  focusMode = false,
  wakeLock = null;
const sound = new Soundscape((message) => toast(message));
function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4200);
}
function savePrefs() {
  persist('preferences', prefs);
}
function number(value, min, max, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : fallback;
}
function rate(input) {
  if (!input.value.trim()) return null;
  const value = Number(input.value);
  return Number.isInteger(value) && value >= 1 && value <= 300 ? value : null;
}
function formatTime(seconds) {
  seconds = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function mode() {
  return MODES.find((item) => item.id === prefs.mode) || MODES[1];
}
function duration() {
  return (mode().minutes || prefs.customDuration) * 60;
}
function scene() {
  return (
    SCENES.find((item) => item.id === prefs.scene) || {
      id: 'custom',
      name: 'Mon paysage',
      caption: customImage?.name || 'Image personnelle',
    }
  );
}
function tracks() {
  const natural = NATURAL[prefs.nature]?.tracks || [];
  return [
    natural.map(([id, level]) => [id, prefs.natureMix?.[`${prefs.nature}.${id}`] ?? level]),
    prefs.music === 'custom' && customMusic
      ? [['custom', 1]]
      : MUSIC[prefs.music]?.tracks || [],
  ];
}
function buildModes() {
  $('modes').replaceChildren();
  for (const item of MODES) {
    const button = document.createElement('button');
    button.className = 'mode-button';
    button.dataset.mode = item.id;
    button.type = 'button';
    button.textContent = item.name;
    const info = document.createElement('small');
    info.textContent = item.minutes ? `${item.minutes} min` : 'À votre rythme';
    button.append(info);
    button.addEventListener('click', () => {
      if (state !== 'idle') return;
      prefs.mode = item.id;
      savePrefs();
      renderPreferences();
      renderSession();
    });
    $('modes').append(button);
  }
}
function buildScenes() {
  const grid = $('sceneGrid');
  grid.replaceChildren();
  const all = customImage ? [...SCENES, { id: 'custom', name: 'Mon image' }] : SCENES;
  for (const item of all) {
    const button = document.createElement('button');
    button.className = 'scene-card' + (item.id === 'custom' ? ' custom' : '');
    button.dataset.scene = item.id;
    button.textContent = item.name;
    button.style.backgroundImage = `url("${item.id === 'custom' ? customImageURL : `assets/images/${item.id}.jpg`}")`;
    button.addEventListener('click', () => changeScene(item.id, true));
    grid.append(button);
  }
  renderSceneCards();
}
function renderSceneCards() {
  for (const button of $('sceneGrid').children)
    button.setAttribute('aria-pressed', String(button.dataset.scene === prefs.scene));
}
function changeScene(id, applyAudio) {
  if (id === 'custom' && !customImage) return;
  const item = SCENES.find((s) => s.id === id);
  prefs.scene = id;
  if (applyAudio && item) {
    prefs.nature = item.nature;
    prefs.music = item.music;
  }
  renderScene();
  renderPreferences();
  savePrefs();
  updateAudio();
}
let motionImage = null,
  motionToken = 0;
function renderScene() {
  const current = scene();
  $('landscape').className = 'landscape ' + current.id;
  $('sceneImage').style.backgroundImage =
    `url("${current.id === 'custom' ? customImageURL : `assets/images/${current.id}.jpg`}")`;
  loadMotionImage(
    current.id === 'custom' ? customImageURL : `assets/images/${current.id}.jpg`,
  );
  $('sceneName').textContent = current.name;
  $('sceneCaption').textContent = current.caption;
  renderSceneCards();
  resetMotion();
}
function buildSelects() {
  for (const [el, options] of [
    [$('natureSelect'), NATURAL],
    [$('musicSelect'), MUSIC],
  ]) {
    el.replaceChildren();
    for (const [id, entry] of Object.entries(options)) el.add(new Option(entry.name, id));
    if (el === $('musicSelect') && customMusic)
      el.add(new Option(`Importée · ${customMusic.name}`, 'custom'));
  }
}
function renderPreferences() {
  for (const button of $('modes').children) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === prefs.mode));
    button.disabled = state !== 'idle';
  }
  $('customDurationRow').hidden = prefs.mode !== 'custom';
  for (const id of [
    'customDuration',
    'inhale',
    'exhale',
    'natureVolume',
    'musicVolume',
    'waveColor',
    'waveAmplitude',
    'waveGlow',
    'brightness',
  ])
    $(id).value = prefs[id];
  $('natureSelect').value = prefs.nature;
  $('musicSelect').value = prefs.music;
  $('threshold').value = prefs.threshold ?? '';
  for (const id of ['hideNumbers', 'reduceMotion']) $(id).checked = prefs[id];
  $('nightSetting').checked = prefs.night;
  $('nightButton').setAttribute('aria-pressed', String(prefs.night));
  $('muteButton').setAttribute('aria-pressed', String(prefs.muted));
  $('muteIcon').textContent = prefs.muted ? '⊘' : '♫';
  $('muteLabel').textContent = prefs.muted ? 'Son coupé' : 'Son activé';
  for (const [id, val] of [
    ['natureValue', prefs.natureVolume],
    ['musicValue', prefs.musicVolume],
    ['amplitudeValue', prefs.waveAmplitude],
    ['glowValue', prefs.waveGlow],
    ['brightnessValue', prefs.brightness],
  ])
    $(id).textContent = val + ' %';
  document.body.classList.toggle('night', prefs.night);
  document.body.classList.toggle('reduced', prefs.reduceMotion);
  document.body.classList.toggle('hide-numbers', prefs.hideNumbers && state !== 'idle');
  document.documentElement.style.setProperty('--wave', prefs.waveColor);
  document.documentElement.style.setProperty('--scene-bright', prefs.brightness / 100);
  renderNatureMix();
  sound.mute = prefs.muted;
  sound.volumes = { nature: prefs.natureVolume / 100, music: prefs.musicVolume / 100 };
  sound.refresh();
  thresholdSuggestion();
}
let visibleMix = '';
function renderNatureMix() {
  const box = $('natureMix'),
    list = NATURAL[prefs.nature]?.tracks || [];
  const mult = list.length > 1;
  box.hidden = !mult;
  if (!mult || visibleMix === prefs.nature) return;
  visibleMix = prefs.nature;
  box.replaceChildren();
  const names = { birds: 'Oiseaux', wind: 'Vent', brook: 'Ruisseau' };
  for (const [id, level] of list) {
    const key = `${prefs.nature}.${id}`,
      row = document.createElement('label');
    row.className = 'mix-row';
    const label = document.createElement('span');
    label.textContent = names[id] || id;
    const range = document.createElement('input');
    range.type = 'range';
    range.min = '0';
    range.max = '100';
    range.value = Math.round((prefs.natureMix?.[key] ?? level) * 100);
    range.setAttribute('aria-label', 'Volume ' + label.textContent);
    const value = document.createElement('output');
    value.textContent = range.value + ' %';
    range.addEventListener('input', () => {
      prefs.natureMix ??= {};
      prefs.natureMix[key] = Number(range.value) / 100;
      value.textContent = range.value + ' %';
      savePrefs();
      sound.setTrackVolume('nature', id, prefs.natureMix[key]);
    });
    row.append(label, range, value);
    box.append(row);
  }
}
function updateAudio() {
  if (state === 'running') {
    const [nature, music] = tracks();
    sound.setChannel('nature', nature);
    sound.setChannel('music', music);
  }
}
function thresholdSuggestion() {
  const value = rate($('beforeRate'));
  const show =
    state === 'idle' &&
    Number.isInteger(prefs.threshold) &&
    value !== null &&
    value >= prefs.threshold;
  $('thresholdHint').hidden = !show;
  $('thresholdHint').textContent = show
    ? 'Votre repère personnel est atteint. Si vous en avez envie, prenez un moment de respiration.'
    : '';
}
function elapsed() {
  if (!session) return 0;
  return Math.min(
    session.total,
    session.elapsed + (state === 'running' ? (performance.now() - session.started) / 1000 : 0),
  );
}
function newID() {
  return (
    globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
  );
}
async function requestWake() {
  try {
    if (
      'wakeLock' in navigator &&
      document.visibilityState === 'visible' &&
      state === 'running'
    )
      wakeLock = await navigator.wakeLock.request('screen');
  } catch {}
}
function releaseWake() {
  wakeLock?.release().catch(() => {});
  wakeLock = null;
}
function startSession() {
  if (state === 'running') return;
  if (state === 'idle') {
    if ($('beforeRate').value && !$('beforeRate').checkValidity()) {
      $('beforeRate').reportValidity();
      return;
    }
    session = {
      id: newID(),
      date: new Date().toISOString(),
      mode: mode().name,
      scene: scene().name,
      total: duration(),
      inhale: prefs.inhale,
      exhale: prefs.exhale,
      elapsed: 0,
      started: 0,
      before: rate($('beforeRate')),
      beforeSource: rate($('beforeRate')) === null ? null : beforeSource,
    };
  }
  state = 'running';
  session.started = performance.now();
  const [nature, music] = tracks();
  sound.start(nature, music, session.total - session.elapsed);
  requestWake();
  renderPreferences();
  renderSession();
}
function pauseSession() {
  if (state !== 'running') return;
  session.elapsed = elapsed();
  state = 'paused';
  sound.stop(0.7);
  releaseWake();
  renderPreferences();
  renderSession();
}
function endSession(completed = false) {
  if (state === 'idle' || !session) return;
  const actual = completed ? session.total : Math.min(session.total, elapsed());
  const entry = {
    id: session.id,
    date: session.date,
    endDate: new Date().toISOString(),
    mode: session.mode,
    scene: session.scene,
    planned: session.total,
    seconds: Math.round(actual),
    inhale: session.inhale,
    exhale: session.exhale,
    completed,
    before: session.before,
    beforeSource: session.beforeSource,
    after: null,
    afterSource: null,
  };
  history.push(entry);
  persist('history', history);
  pendingId = entry.id;
  state = 'idle';
  session = null;
  sound.stop(completed ? 0.7 : 2);
  releaseWake();
  renderPreferences();
  renderSession();
  $('doneTitle').textContent = completed
    ? 'Votre séance est terminée.'
    : 'Vous avez terminé votre séance.';
  $('doneDescription').textContent =
    `${entry.mode} · ${formatTime(entry.seconds)} de respiration`;
  afterSource = 'manuel';
  $('afterRate').value = '';
  updateBluetoothUI();
  if ($('settingsDialog').open) $('settingsDialog').close();
  if ($('historyDialog').open) $('historyDialog').close();
  if ($('aboutDialog').open) $('aboutDialog').close();
  if ($('installDialog').open) $('installDialog').close();
  $('doneDialog').showModal();
}
function saveAfter(skip = false) {
  const entry = history.find((item) => item.id === pendingId);
  if (entry && !skip) {
    if ($('afterRate').value && !$('afterRate').checkValidity()) {
      $('afterRate').reportValidity();
      return;
    }
    entry.after = rate($('afterRate'));
    entry.afterSource = entry.after === null ? null : afterSource;
    persist('history', history);
  }
  pendingId = null;
  $('doneDialog').close();
  $('beforeRate').value = '';
  beforeSource = 'manuel';
  thresholdSuggestion();
  toast('Séance enregistrée dans votre historique.');
}
function renderSession() {
  const active = state !== 'idle';
  const total = active ? session.total : duration();
  const e = elapsed();
  const inhale = active ? session.inhale : prefs.inhale,
    exhale = active ? session.exhale : prefs.exhale;
  const phase = e % (inhale + exhale);
  const breath = phase < inhale;
  $('sessionLabel').textContent = `${active ? session.mode : mode().name} · ${total / 60} min`;
  const title =
    state === 'idle'
      ? 'Respirez à votre rythme.'
      : state === 'paused'
        ? 'Prenez votre temps.'
        : breath
          ? 'Inspirez'
          : 'Expirez';
  if ($('phaseTitle').textContent !== title) $('phaseTitle').textContent = title;
  const detail =
    state === 'idle'
      ? 'Installez-vous confortablement et suivez la vague.'
      : state === 'paused'
        ? 'Votre séance est en pause.'
        : breath
          ? 'Laissez l’air entrer, doucement.'
          : 'Relâchez, sans forcer.';
  if ($('phaseDetail').textContent !== detail) $('phaseDetail').textContent = detail;
  const time = formatTime(total - e);
  if ($('timer').textContent !== time) $('timer').textContent = time;
  const percent = total ? (e / total) * 100 : 0;
  $('progressFill').style.width = percent + '%';
  $('progress').setAttribute('aria-valuenow', String(Math.round(percent)));
  $('timingCaption').textContent = `${inhale} s d’inspiration · ${exhale} s d’expiration`;
  $('startButton').disabled = state === 'running';
  $('startButton').lastChild.textContent = state === 'paused' ? ' Reprendre' : ' Démarrer';
  $('pauseButton').disabled = state !== 'running';
  $('endButton').disabled = !active;
  $('inhale').disabled = active;
  $('exhale').disabled = active;
  $('customDuration').disabled = active;
  $('beforeRate').disabled = active;
  if (state === 'running') {
    const factor = Math.min(1, Math.max(0, (total - e) / 7));
    if (Math.abs(sound.fade - factor) > 0.012) {
      sound.fade = factor;
      sound.refresh();
    }
  }
}
function tick() {
  if (state === 'running' && elapsed() >= session.total) {
    endSession(true);
  }
  renderSession();
  updateBluetoothUI();
}
setInterval(tick, 120);
function canvasSize(canvas) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return null;
  const d = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(d, 0, 0, d, 0, 0);
  return { ctx, w, h };
}
function breathValue(t, i, e) {
  const period = i + e;
  const position = ((t % period) + period) % period;
  return position < i
    ? (1 - Math.cos((Math.PI * position) / i)) / 2
    : (1 + Math.cos((Math.PI * (position - i)) / e)) / 2;
}
function drawWave() {
  const size = canvasSize($('breathWave'));
  if (!size) return;
  const { ctx, w, h } = size;
  ctx.clearRect(0, 0, w, h);
  const i = session?.inhale || prefs.inhale,
    e = session?.exhale || prefs.exhale;
  const t = state === 'idle' ? i * 0.4 : elapsed();
  const marker = w * 0.61,
    px = w / 22;
  const amp = ((h * prefs.waveAmplitude) / 100) * 0.78,
    center = h * 0.5;
  const y = (x) => center + amp / 2 - amp * breathValue(t + (x - marker) / px, i, e);
  const color = prefs.waveColor;
  const glow = prefs.waveGlow / 100;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.75;
  ctx.strokeStyle = 'rgba(230,255,247,.11)';
  ctx.beginPath();
  ctx.moveTo(0, center);
  ctx.lineTo(w, center);
  ctx.stroke();
  const line = (from, to, alpha) => {
    ctx.beginPath();
    for (let x = from; x <= to + 1; x += 2) {
      if (x === from) ctx.moveTo(x, y(x));
      else ctx.lineTo(x, y(x));
    }
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 2 + glow * 1.1;
    ctx.shadowColor = color;
    ctx.shadowBlur = glow * 16;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  };
  line(0, marker, 0.75);
  line(marker, w, 0.24);
  const pointY = y(marker);
  const halo = ctx.createRadialGradient(marker, pointY, 1, marker, pointY, 18 + glow * 9);
  halo.addColorStop(0, color + 'c0');
  halo.addColorStop(1, color + '00');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(marker, pointY, 18 + glow * 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = color;
  ctx.shadowBlur = 8 + glow * 17;
  ctx.fillStyle = '#f0fff8';
  ctx.beginPath();
  ctx.arc(marker, pointY, 4.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
}
function loadMotionImage(url) {
  motionImage = null;
  const token = ++motionToken;
  const image = new Image();
  image.onload = () => {
    if (token === motionToken) motionImage = image;
  };
  image.src = url;
}
function drawLandscape(ctx, w, h, t, type) {
  if (!motionImage) return false;
  const image = motionImage;
  const zoom = 1.07 + 0.012 * Math.sin(t * 0.07);
  const scale = Math.max(w / image.width, h / image.height) * zoom;
  const sw = w / scale,
    sh = h / scale;
  const sx = (image.width - sw) * 0.5 + Math.sin(t * 0.045) * (image.width - sw) * 0.17,
    sy = (image.height - sh) * 0.5 + Math.cos(t * 0.052) * (image.height - sh) * 0.13;
  if (type === 'ocean' || type === 'mountain' || type === 'forest') {
    const count = Math.ceil(h / 18);
    for (let n = 0; n < count; n++) {
      const y = (n * h) / count,
        dh = Math.min(h - y, h / count + 1);
      const fraction = y / h;
      let shift = 0;
      if (type === 'forest') {
        shift = (1 - fraction) * 2.7 * Math.sin(t * 0.6 + fraction * 4);
      } else if (fraction > 0.43) {
        shift = (fraction - 0.43) * 4.4 * Math.sin(t * 0.7 + fraction * 37);
      }
      const sampleWidth = sw;
      const xSource = Math.max(0, Math.min(image.width - sampleWidth, sx + shift / scale));
      ctx.drawImage(image, xSource, sy + y / scale, sampleWidth, dh / scale, 0, y, w, dh);
    }
  } else {
    ctx.drawImage(image, sx, sy, sw, sh, 0, 0, w, h);
  }
  return true;
}
// Soft scene-specific overlays animate at a low frame rate while the guide uses requestAnimationFrame.
let particles = [],
  lastMotion = 0;
function resetMotion() {
  particles = Array.from({ length: 65 }, () => ({
    x: Math.random(),
    y: Math.random(),
    speed: 0.12 + Math.random() * 0.6,
    phase: Math.random() * Math.PI * 2,
    size: 0.5 + Math.random() * 2,
  }));
  lastMotion = 0;
}
function drawMotion(now) {
  if (
    prefs.reduceMotion ||
    matchMedia('(prefers-reduced-motion: reduce)').matches ||
    now - lastMotion < 45
  )
    return;
  lastMotion = now;
  const data = canvasSize($('sceneMotion'));
  if (!data) return;
  const { ctx, w, h } = data;
  const t = now / 1000;
  ctx.clearRect(0, 0, w, h);
  const type = prefs.scene;
  if (drawLandscape(ctx, w, h, t, type)) $('landscape').classList.add('motion-ready');
  ctx.lineCap = 'round';
  if (type === 'night') {
    for (const p of particles) {
      const alpha = 0.1 + 0.4 * ((Math.sin(t * 0.4 + p.phase) + 1) / 2);
      ctx.fillStyle = `rgba(220,238,255,${alpha})`;
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h * 0.57, p.size * 0.65, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (type === 'rain') {
    for (const p of particles) {
      const x = p.x * w + Math.sin(t * 0.1 + p.phase) * 3,
        y = ((p.y + t * 0.021 * p.speed) % 1) * h;
      const gradient = ctx.createLinearGradient(x, y, x - 2, y + 22);
      gradient.addColorStop(0, 'rgba(215,239,248,0)');
      gradient.addColorStop(1, 'rgba(215,239,248,.26)');
      ctx.strokeStyle = gradient;
      ctx.lineWidth = p.size * 0.55;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x - 1, y + 15, x - 2, y + 28 * p.speed);
      ctx.stroke();
    }
  }
  if (type === 'ocean' || type === 'mountain') {
    for (const p of particles.slice(0, 34)) {
      const x = p.x * w + Math.sin(t * 0.19 + p.phase) * 23,
        y = h * (0.51 + p.y * 0.46) + Math.sin(t * 0.38 + p.phase) * 4;
      const width = (18 + p.size * 24) * (p.y + 0.3);
      const alpha = 0.025 + (0.09 * (Math.sin(t * 0.4 + p.phase) + 1)) / 2;
      const gradient = ctx.createLinearGradient(x - width, y, x + width, y);
      gradient.addColorStop(0, 'transparent');
      gradient.addColorStop(0.5, `rgba(230,246,236,${alpha})`);
      gradient.addColorStop(1, 'transparent');
      ctx.strokeStyle = gradient;
      ctx.lineWidth = 1 + p.y;
      ctx.beginPath();
      ctx.moveTo(x - width, y);
      ctx.quadraticCurveTo(x, y + 1, x + width, y);
      ctx.stroke();
    }
  }
  if (type === 'forest' || type === 'zen') {
    for (const p of particles.slice(0, 25)) {
      const x = ((p.x + t * 0.003 * p.speed) % 1) * w,
        y = p.y * h + Math.sin(t * 0.31 + p.phase) * 12;
      ctx.fillStyle = `rgba(225,245,187,${0.06 + (0.1 * (Math.sin(t * 0.5 + p.phase) + 1)) / 2})`;
      ctx.beginPath();
      ctx.arc(x, y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (type === 'zen') {
    for (const p of particles.slice(0, 32)) {
      const x = w * (0.5 + p.x * 0.18),
        y = h * (0.18 + ((p.y + t * 0.05 * p.speed) % 1) * 0.39);
      ctx.strokeStyle = 'rgba(228,248,238,.10)';
      ctx.lineWidth = 0.6 + p.size * 0.38;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 0.7, y + 6 * p.size);
      ctx.stroke();
    }
  }
  if (type === 'clouds') {
    for (const p of particles.slice(0, 5)) {
      const x = ((p.x + t * 0.0015 * p.speed) % 1) * w,
        y = h * (0.3 + p.y * 0.5);
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, w * 0.2);
      gradient.addColorStop(0, 'rgba(255,235,229,.08)');
      gradient.addColorStop(1, 'transparent');
      ctx.fillStyle = gradient;
      ctx.fillRect(x - w * 0.2, y - w * 0.2, w * 0.4, w * 0.4);
    }
  }
}
function animate(now) {
  drawWave();
  drawMotion(now);
  requestAnimationFrame(animate);
}
function openDatabase() {
  if (!indexedDB) return Promise.reject(new Error('IndexedDB absent'));
  if (!mediaDB)
    mediaDB = new Promise((resolve, reject) => {
      const req = indexedDB.open('cardiozen-media', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('files');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  return mediaDB;
}
async function savedMedia(key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('files', 'readonly').objectStore('files').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function putMedia(key, file) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite');
    tx.objectStore('files').put(file, key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
async function importMedia(kind, file) {
  if (!file) return;
  const expected = kind === 'image' ? 'image/' : 'audio/';
  if (file.type && !file.type.startsWith(expected)) {
    toast('Format de fichier incompatible.');
    return;
  }
  if (file.size > 75 * 1024 * 1024) {
    toast('Choisissez un fichier de moins de 75 Mo.');
    return;
  }
  if (kind === 'image') {
    const testURL = URL.createObjectURL(file);
    try {
      const test = new Image();
      test.src = testURL;
      await test.decode();
    } catch {
      URL.revokeObjectURL(testURL);
      toast('Cette image ne peut pas être ouverte.');
      return;
    }
    if (customImageURL) URL.revokeObjectURL(customImageURL);
    customImage = file;
    customImageURL = testURL;
    buildScenes();
    changeScene('custom', false);
  } else {
    customMusic = file;
    sound.changeCustom(file);
    if (sound.channels.music?.key === JSON.stringify([['custom', 1]])) {
      sound.retire(sound.channels.music);
      delete sound.channels.music;
    }
    prefs.music = 'custom';
    buildSelects();
    renderPreferences();
    updateAudio();
    savePrefs();
  }
  try {
    await putMedia(kind, file);
    toast('Fichier importé et conservé sur cet appareil.');
  } catch {
    toast('Fichier importé pour cette visite. Espace de stockage indisponible.');
  }
}
function renderHistory() {
  const stats = $('historyStats');
  stats.replaceChildren();
  for (const [v, label] of [
    [history.length, 'Séances enregistrées'],
    [
      Math.round(history.reduce((sum, h) => sum + h.seconds, 0) / 60),
      'Minutes de respiration',
    ],
  ]) {
    const item = document.createElement('div');
    item.className = 'stat';
    const n = document.createElement('strong');
    n.textContent = v;
    const l = document.createElement('span');
    l.textContent = label;
    item.append(n, l);
    stats.append(item);
  }
  const list = $('historyList');
  list.replaceChildren();
  if (!history.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'Votre historique apparaîtra ici après votre première séance.';
    list.append(empty);
  }
  for (const entry of [...history].reverse()) {
    const row = document.createElement('div');
    row.className = 'history-item';
    const left = document.createElement('div'),
      right = document.createElement('div');
    right.className = 'measurements';
    const title = document.createElement('strong');
    title.textContent = entry.mode;
    const desc = document.createElement('small');
    desc.textContent = `${new Date(entry.date).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} · ${formatTime(entry.seconds)} · ${entry.completed ? 'Terminée' : 'Arrêtée'}`;
    left.append(title, desc);
    const measure = document.createElement('strong');
    measure.textContent =
      entry.before !== null || entry.after !== null
        ? `${entry.before ?? '—'} → ${entry.after ?? '—'} bpm`
        : '—';
    const source = document.createElement('small');
    source.textContent =
      entry.before !== null || entry.after !== null
        ? `Avant → après · ${[...new Set([entry.beforeSource, entry.afterSource].filter(Boolean))].join(' / ')}`
        : 'Aucune mesure';
    right.append(measure, source);
    row.append(left, right);
    list.append(row);
  }
  $('exportHistory').disabled = !history.length;
  $('clearHistory').disabled = !history.length;
  renderChart();
}
function renderChart() {
  const points = [];
  for (const entry of history) {
    if (Number.isInteger(entry.before))
      points.push({ value: entry.before, kind: 'Avant', date: entry.date });
    if (Number.isInteger(entry.after))
      points.push({ value: entry.after, kind: 'Après', date: entry.endDate || entry.date });
  }
  points.sort((a, b) => new Date(a.date) - new Date(b.date));
  const recent = points.slice(-40);
  $('chartEmpty').hidden = !!recent.length;
  $('historyChart').hidden = !recent.length;
  if (!recent.length) {
    $('chartNote').textContent = 'Mesures réellement enregistrées, en bpm.';
    return;
  }
  $('chartNote').textContent =
    `${recent.length} mesure${recent.length === 1 ? '' : 's'} ${points.length > 40 ? 'les plus récentes · ' : '· '}● Avant  ◇ Après · bpm`;
  const size = canvasSize($('historyChart'));
  if (!size) return;
  const { ctx, w, h } = size;
  ctx.clearRect(0, 0, w, h);
  const pad = { left: 34, right: 18, top: 15, bottom: 32 };
  const lo = Math.max(0, Math.floor((Math.min(...recent.map((p) => p.value)) - 5) / 10) * 10),
    hi = Math.max(lo + 10, Math.ceil((Math.max(...recent.map((p) => p.value)) + 5) / 10) * 10);
  const chartW = w - pad.left - pad.right,
    chartH = h - pad.top - pad.bottom;
  const x = (j) =>
      pad.left + (recent.length === 1 ? chartW * 0.5 : (j / (recent.length - 1)) * chartW),
    y = (v) => pad.top + ((hi - v) / (hi - lo)) * chartH;
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let j = 0; j <= 4; j++) {
    const v = lo + ((hi - lo) * j) / 4;
    ctx.fillStyle = '#b8d0ca';
    ctx.fillText(Math.round(v), pad.left - 6, y(v));
    ctx.strokeStyle = 'rgba(200,245,230,.12)';
    ctx.beginPath();
    ctx.moveTo(pad.left, y(v));
    ctx.lineTo(w - pad.right, y(v));
    ctx.stroke();
  }
  ctx.strokeStyle = '#a5dccc';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  recent.forEach((p, j) => (j ? ctx.lineTo(x(j), y(p.value)) : ctx.moveTo(x(j), y(p.value))));
  ctx.stroke();
  recent.forEach((p, j) => {
    ctx.beginPath();
    ctx.fillStyle = p.kind === 'Avant' ? '#9ae0ca' : '#f1ccac';
    const xx = x(j),
      yy = y(p.value);
    if (p.kind === 'Avant') ctx.arc(xx, yy, 4, 0, Math.PI * 2);
    else {
      ctx.moveTo(xx, yy - 5);
      ctx.lineTo(xx + 5, yy);
      ctx.lineTo(xx, yy + 5);
      ctx.lineTo(xx - 5, yy);
      ctx.closePath();
    }
    ctx.fill();
    if (recent.length <= 12) {
      ctx.fillStyle = '#edf9f5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(p.value, xx, yy - 7);
    }
  });
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#b8d0ca';
  const first = new Date(recent[0].date).toLocaleDateString('fr-FR');
  const last = new Date(recent.at(-1).date).toLocaleDateString('fr-FR');
  ctx.fillText(first, pad.left, h - pad.bottom + 9);
  if (first !== last) {
    ctx.textAlign = 'right';
    ctx.fillText(last, w - pad.right, h - pad.bottom + 9);
  }
  $('historyChart').setAttribute(
    'aria-label',
    `Mesures enregistrées : ${recent.map((p) => `${p.kind} ${p.value} bpm`).join(', ')}`,
  );
}
function exportHistory() {
  const header = [
    'Date',
    'Date de fin',
    'Séance',
    'Paysage',
    'Durée prévue (s)',
    'Durée réelle (s)',
    'Complète',
    'Avant (bpm)',
    'Source avant',
    'Après (bpm)',
    'Source après',
  ];
  const rows = history.map((h) => [
    h.date,
    h.endDate,
    h.mode,
    h.scene,
    h.planned,
    h.seconds,
    h.completed ? 'Oui' : 'Non',
    h.before,
    h.beforeSource,
    h.after,
    h.afterSource,
  ]);
  const csv = [header, ...rows]
    .map((row) => row.map((v) => '"' + String(v ?? '').replaceAll('"', '""') + '"').join(';'))
    .join('\r\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'CardioZen-historique.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function parseHeartRate(data) {
  if (!data || data.byteLength < 2) return null;
  const flags = data.getUint8(0);
  if (flags & 4 && !(flags & 2)) return null;
  if (flags & 1 && data.byteLength < 3) return null;
  const value = flags & 1 ? data.getUint16(1, true) : data.getUint8(1);
  return value >= 1 && value <= 300 ? value : null;
}
function onHeartRate(event) {
  const value = parseHeartRate(event.target.value);
  if (value === null) return;
  latestRate = { value, at: Date.now() };
  updateBluetoothUI();
}
function freshRate() {
  return latestRate && bluetoothDevice?.gatt?.connected && Date.now() - latestRate.at < 15000
    ? latestRate
    : null;
}
function updateBluetoothUI() {
  const measure = freshRate(),
    connected = bluetoothDevice?.gatt?.connected;
  const display =
    measure && !(prefs.hideNumbers && state !== 'idle')
      ? `Capteur connecté · ${measure.value} bpm`
      : connected
        ? 'Capteur connecté · En attente de mesure'
        : '';
  if (connected) $('bluetoothStatus').textContent = display;
  $('useBluetooth').hidden = !measure || state !== 'idle';
  $('useAfterBluetooth').hidden = !measure;
}
function disconnected() {
  latestRate = null;
  bluetoothCharacteristic = null;
  $('bluetoothButton').textContent = 'Bluetooth';
  $('bluetoothStatus').textContent = 'Capteur déconnecté.';
  updateBluetoothUI();
}
async function connectBluetooth() {
  if (bluetoothDevice?.gatt?.connected) {
    bluetoothDevice.gatt.disconnect();
    disconnected();
    return;
  }
  if (!navigator.bluetooth) {
    $('bluetoothStatus').textContent =
      'Web Bluetooth indisponible sur ce navigateur. La saisie manuelle reste disponible.';
    return;
  }
  try {
    $('bluetoothButton').disabled = true;
    $('bluetoothStatus').textContent = 'Recherche du capteur…';
    bluetoothDevice = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }],
    });
    bluetoothDevice.addEventListener('gattserverdisconnected', disconnected);
    const server = await bluetoothDevice.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    bluetoothCharacteristic = await service.getCharacteristic('heart_rate_measurement');
    bluetoothCharacteristic.addEventListener('characteristicvaluechanged', onHeartRate);
    await bluetoothCharacteristic.startNotifications();
    $('bluetoothButton').textContent = 'Déconnecter';
    updateBluetoothUI();
  } catch (error) {
    if (bluetoothDevice?.gatt?.connected) bluetoothDevice.gatt.disconnect();
    $('bluetoothStatus').textContent =
      error.name === 'NotFoundError'
        ? 'Aucun capteur sélectionné.'
        : 'Connexion impossible. Vérifiez le capteur et sa compatibilité.';
  } finally {
    $('bluetoothButton').disabled = false;
  }
}
function showDialog(id) {
  const dialog = $(id);
  if (!dialog.open) dialog.showModal();
}
function setFocus(on) {
  focusMode = on;
  document.body.classList.toggle('focus-mode', on);
  $('focusButton').textContent = on ? 'Quitter l’immersion ↙' : 'Mode immersion ↗';
  $('focusButton').setAttribute('aria-pressed', String(on));
}
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    if (document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
      return;
    }
  } catch {}
  setFocus(!focusMode);
  if (focusMode) toast('Mode immersion activé. Le plein écran natif dépend du navigateur.');
}
function install() {
  if (installPrompt) {
    installPrompt.prompt();
    installPrompt.userChoice.then(() => {
      installPrompt = null;
    });
    return;
  }
  const apple =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('installInstruction').textContent =
    location.protocol === 'file:'
      ? 'Ouvrez CardioZen avec le lanceur local ou sur un hébergement HTTPS pour pouvoir installer la PWA.'
      : apple
        ? 'Dans Safari, touchez le bouton Partager, puis « Sur l’écran d’accueil ».'
        : 'Dans Chrome ou Edge, ouvrez le menu du navigateur et choisissez « Installer cette application » ou « Installer la page en tant qu’application ». Sur Safari Mac compatible, utilisez Fichier → Ajouter au Dock.';
  showDialog('installDialog');
}
function setupPWA() {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    toast('CardioZen est installé.');
    $('installButton').textContent = 'Installé';
  });
  if (matchMedia('(display-mode: standalone)').matches)
    $('installButton').textContent = 'Installé';
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker
      .register('./sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then(() => {
        $('offlineStatus').textContent = 'Hors connexion prêt';
      })
      .catch(() => {
        $('offlineStatus').textContent = 'Cache hors connexion indisponible';
      });
  } else $('offlineStatus').textContent = 'Fichiers locaux · PWA via lanceur';
}
function wireEvents() {
  for (const id of ['customDuration', 'inhale', 'exhale'])
    $(id).addEventListener('change', () => {
      if (state !== 'idle') return;
      const max = id === 'customDuration' ? 120 : 30;
      prefs[id] = number($(id).value, 1, max, prefs[id]);
      savePrefs();
      renderPreferences();
      renderSession();
    });
  for (const id of ['natureVolume', 'musicVolume', 'waveAmplitude', 'waveGlow', 'brightness'])
    $(id).addEventListener('input', () => {
      prefs[id] = Number($(id).value);
      savePrefs();
      renderPreferences();
    });
  for (const id of ['natureSelect', 'musicSelect'])
    $(id).addEventListener('change', () => {
      prefs[id === 'natureSelect' ? 'nature' : 'music'] = $(id).value;
      savePrefs();
      renderPreferences();
      updateAudio();
    });
  $('waveColor').addEventListener('input', () => {
    prefs.waveColor = $('waveColor').value;
    savePrefs();
    renderPreferences();
  });
  for (const id of ['hideNumbers', 'reduceMotion', 'nightSetting'])
    $(id).addEventListener('change', () => {
      prefs[id === 'nightSetting' ? 'night' : id] = $(id).checked;
      savePrefs();
      renderPreferences();
    });
  $('threshold').addEventListener('change', () => {
    prefs.threshold = rate($('threshold'));
    savePrefs();
    renderPreferences();
  });
  $('beforeRate').addEventListener('input', () => {
    beforeSource = 'manuel';
    thresholdSuggestion();
  });
  $('afterRate').addEventListener('input', () => {
    afterSource = 'manuel';
  });
  $('startButton').addEventListener('click', startSession);
  $('pauseButton').addEventListener('click', pauseSession);
  $('endButton').addEventListener('click', () => endSession(false));
  $('muteButton').addEventListener('click', () => {
    prefs.muted = !prefs.muted;
    savePrefs();
    renderPreferences();
  });
  $('nightButton').addEventListener('click', () => {
    prefs.night = !prefs.night;
    savePrefs();
    renderPreferences();
  });
  $('fullscreenButton').addEventListener('click', toggleFullscreen);
  $('focusButton').addEventListener('click', () => setFocus(!focusMode));
  $('settingsButton').addEventListener('click', () => showDialog('settingsDialog'));
  $('historyButton').addEventListener('click', () => {
    if (prefs.hideNumbers && state !== 'idle') {
      toast('L’historique sera accessible après la séance.');
      return;
    }
    showDialog('historyDialog');
    renderHistory();
  });
  $('aboutButton').addEventListener('click', () => showDialog('aboutDialog'));
  $('installButton').addEventListener('click', install);
  for (const dialog of document.querySelectorAll('dialog'))
    for (const close of dialog.querySelectorAll('.close'))
      close.addEventListener('click', () => dialog.close());
  $('doneDialog').addEventListener('cancel', (e) => {
    e.preventDefault();
    saveAfter(true);
  });
  $('doneForm').addEventListener('submit', (e) => {
    e.preventDefault();
    saveAfter(false);
  });
  $('skipAfter').addEventListener('click', () => saveAfter(true));
  $('exportHistory').addEventListener('click', exportHistory);
  $('clearHistory').addEventListener('click', () => {
    if (confirm('Effacer définitivement toutes vos séances et mesures sur cet appareil ?')) {
      history = [];
      persist('history', history);
      renderHistory();
    }
  });
  $('bluetoothButton').addEventListener('click', connectBluetooth);
  $('useBluetooth').addEventListener('click', () => {
    const measure = freshRate();
    if (measure && state === 'idle') {
      $('beforeRate').value = measure.value;
      beforeSource = 'bluetooth';
      thresholdSuggestion();
    }
  });
  $('useAfterBluetooth').addEventListener('click', () => {
    const measure = freshRate();
    if (measure) {
      $('afterRate').value = measure.value;
      afterSource = 'bluetooth';
    }
  });
  for (const [kind, id, btn] of [
    ['image', 'imageFile', 'importImageButton'],
    ['music', 'musicFile', 'importMusicButton'],
  ]) {
    $(btn).addEventListener('click', () => $(id).click());
    $(id).addEventListener('change', (event) => {
      importMedia(kind, event.target.files[0]);
      event.target.value = '';
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      tick();
      requestWake();
    }
  });
  window.addEventListener('resize', () => {
    if ($('historyDialog').open) renderChart();
  });
  document.addEventListener('fullscreenchange', () => {
    $('fullscreenButton').setAttribute(
      'aria-label',
      document.fullscreenElement ? 'Quitter le plein écran' : 'Plein écran',
    );
  });
  window.addEventListener('pagehide', () => {
    if (state === 'running' || state === 'paused') {
      const actual = elapsed();
      if (actual > 0) {
        history.push({
          id: session.id,
          date: session.date,
          endDate: new Date().toISOString(),
          mode: session.mode,
          scene: session.scene,
          planned: session.total,
          seconds: Math.round(actual),
          inhale: session.inhale,
          exhale: session.exhale,
          completed: false,
          before: session.before,
          beforeSource: session.beforeSource,
          after: null,
          afterSource: null,
        });
        persist('history', history);
      }
      state = 'idle';
      session = null;
      sound.stop();
    }
  });
}
async function init() {
  buildModes();
  buildSelects();
  wireEvents();
  try {
    [customImage, customMusic] = await Promise.all([savedMedia('image'), savedMedia('music')]);
    if (customImage) customImageURL = URL.createObjectURL(customImage);
    if (customMusic) sound.changeCustom(customMusic);
  } catch {}
  if (prefs.scene === 'custom' && !customImage) prefs.scene = 'ocean';
  if (prefs.music === 'custom' && !customMusic) prefs.music = 'none';
  buildSelects();
  buildScenes();
  renderScene();
  renderPreferences();
  renderSession();
  resetMotion();
  requestAnimationFrame(animate);
  setupPWA();
}
init();
