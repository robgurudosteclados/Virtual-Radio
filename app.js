// ============================================================
// AURA Micro Hi-Fi System XR-9 — lógica do app
// ============================================================

// Registra o service worker para funcionar offline (app shell)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('Falha ao registrar o service worker:', err);
    });
  });
}

(function () {
  const unit = document.getElementById('unit');
  const powerBtn = document.getElementById('powerBtn');
  const fileInput = document.getElementById('fileInput');
  const playlistEl = document.getElementById('playlist');
  const trackCountEl = document.getElementById('trackCount');
  const titleText = document.getElementById('titleText');
  const artistText = document.getElementById('artistText');
  const lcdStatus = document.getElementById('lcdStatus');
  const lcdTrackNo = document.getElementById('lcdTrackNo');
  const seek = document.getElementById('seek');
  const curTimeEl = document.getElementById('curTime');
  const durTimeEl = document.getElementById('durTime');
  const playBtn = document.getElementById('playBtn');
  const playIcon = document.getElementById('playIcon');
  const prevBtn = document.getElementById('prevBtn');
  const nextBtn = document.getElementById('nextBtn');
  const shuffleBtn = document.getElementById('shuffleBtn');
  const repeatBtn = document.getElementById('repeatBtn');
  const knob = document.getElementById('knob');
  const knobIndicator = document.getElementById('knobIndicator');
  const canvas = document.getElementById('viz');
  const ctx = canvas.getContext('2d');

  let poweredOn = false;
  let playlist = [];
  let currentIndex = -1;
  let shuffle = false;
  let repeat = false;
  let volume = 0.75;
  let audioCtx, analyser, sourceNode, dataArray;
  const audio = new Audio();
  audio.crossOrigin = "anonymous";
  audio.volume = volume;

  const ICON_PLAY = '<path d="M8 5v14l11-7z"/>';
  const ICON_PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>';

  function fmtTime(s) {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60), sec = Math.floor(s % 60);
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function parseFilename(name) {
    const clean = name.replace(/\.[^/.]+$/, '');
    const parts = clean.split(/\s*-\s*/);
    if (parts.length >= 2) {
      return { artist: parts[0].trim(), title: parts.slice(1).join(' - ').trim() };
    }
    return { artist: 'Artista desconhecido', title: clean.trim() };
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * window.devicePixelRatio;
    canvas.height = rect.height * window.devicePixelRatio;
  }
  window.addEventListener('resize', resizeCanvas);

  // ---------- power ----------
  powerBtn.addEventListener('click', () => {
    poweredOn = !poweredOn;
    unit.classList.toggle('off', !poweredOn);
    document.body.classList.toggle('lit', poweredOn);
    if (!poweredOn) {
      audio.pause();
      unit.classList.remove('playing');
      lcdStatus.textContent = 'STANDBY';
      playIcon.innerHTML = ICON_PLAY;
    } else {
      lcdStatus.textContent = currentIndex >= 0 ? 'PRONTO' : 'STANDBY';
      ensureAudioGraph();
    }
  });

  // ---------- audio graph for visualizer ----------
  function ensureAudioGraph() {
    if (audioCtx) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      sourceNode = audioCtx.createMediaElementSource(audio);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      sourceNode.connect(analyser);
      analyser.connect(audioCtx.destination);
      dataArray = new Uint8Array(analyser.frequencyBinCount);
      resizeCanvas();
      requestAnimationFrame(draw);
    } catch (e) { console.warn('AudioContext indisponível', e); }
  }

  function draw() {
    requestAnimationFrame(draw);
    resizeCanvas();
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    let bars, playing = !audio.paused && !audio.ended;
    const n = 28;
    if (analyser && playing) {
      analyser.getByteFrequencyData(dataArray);
      bars = [];
      const step = Math.floor(dataArray.length / n) || 1;
      for (let i = 0; i < n; i++) { bars.push(dataArray[i * step] / 255); }
    } else {
      const t = Date.now() / 1000;
      bars = [];
      for (let i = 0; i < n; i++) {
        bars.push(poweredOn ? (0.06 + 0.03 * Math.sin(t * 1.5 + i * 0.7)) : 0);
      }
    }
    const gap = w * 0.006;
    const bw = (w - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const bh = Math.max(h * 0.03, bars[i] * h * 0.92);
      const x = i * (bw + gap);
      const y = h - bh;
      const grad = ctx.createLinearGradient(0, h, 0, 0);
      grad.addColorStop(0, '#00e6ff');
      grad.addColorStop(.55, '#c86bff');
      grad.addColorStop(1, '#ff2ec4');
      ctx.fillStyle = grad;
      ctx.shadowColor = i % 2 === 0 ? '#00e6ff' : '#ff2ec4';
      ctx.shadowBlur = 14;
      ctx.fillRect(x, y, bw, bh);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.fillRect(x, y, bw, Math.min(2, bh));
    }
  }

  // ---------- file loading ----------
  fileInput.addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    files.forEach(f => {
      const meta = parseFilename(f.name);
      playlist.push({
        url: URL.createObjectURL(f),
        title: meta.title,
        artist: meta.artist,
        fileName: f.name
      });
    });
    renderPlaylist();
    trackCountEl.textContent = playlist.length;
    if (currentIndex === -1 && playlist.length) {
      loadTrack(0, false);
      lcdStatus.textContent = 'PRONTO';
    }
    fileInput.value = '';
  });

  function renderPlaylist() {
    if (!playlist.length) {
      playlistEl.innerHTML = '<div class="empty">nenhuma faixa carregada ainda</div>';
      return;
    }
    playlistEl.innerHTML = playlist.map((t, i) => `
      <div class="track${i === currentIndex ? ' active' : ''}" data-i="${i}">
        <span class="idx">${String(i + 1).padStart(2, '0')}</span>
        <div class="meta">
          <div class="t">${escapeHtml(t.title)}</div>
          <div class="a">${escapeHtml(t.artist)}</div>
        </div>
        <div class="bars"><i></i><i></i><i></i></div>
      </div>
    `).join('');
    playlistEl.querySelectorAll('.track').forEach(el => {
      el.addEventListener('click', () => {
        loadTrack(parseInt(el.dataset.i, 10), true);
      });
    });
  }

  function escapeHtml(s) {
    const d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  // ---------- playback ----------
  function loadTrack(i, autoplay) {
    if (i < 0 || i >= playlist.length) return;
    currentIndex = i;
    const t = playlist[i];
    audio.src = t.url;
    titleText.textContent = t.title.toUpperCase();
    artistText.textContent = t.artist;
    lcdTrackNo.textContent = 'TRACK ' + String(i + 1).padStart(2, '0') + '/' + String(playlist.length).padStart(2, '0');
    setupMarquee();
    renderPlaylist();
    trackCountEl.textContent = playlist.length;
    if (autoplay && poweredOn) {
      ensureAudioGraph();
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      audio.play().catch(() => {});
    }
  }

  function setupMarquee() {
    const inner = titleText;
    inner.style.animation = 'none';
    inner.style.transform = 'translateX(0)';
    requestAnimationFrame(() => {
      const parentWidth = inner.parentElement.clientWidth;
      const textWidth = inner.scrollWidth;
      if (textWidth > parentWidth) {
        const dist = textWidth - parentWidth + 20;
        const duration = Math.max(4, dist / 28);
        inner.animate(
          [{ transform: 'translateX(0)' }, { transform: 'translateX(0)', offset: 0.15 }, { transform: `translateX(-${dist}px)`, offset: 0.85 }, { transform: `translateX(-${dist}px)` }],
          { duration: duration * 1000, iterations: Infinity }
        );
      }
    });
  }

  function togglePlay() {
    if (!poweredOn || currentIndex === -1) return;
    ensureAudioGraph();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    if (audio.paused) { audio.play().catch(() => {}); }
    else { audio.pause(); }
  }

  playBtn.addEventListener('click', togglePlay);

  audio.addEventListener('play', () => {
    unit.classList.add('playing');
    playIcon.innerHTML = ICON_PAUSE;
    lcdStatus.textContent = 'PLAY';
  });
  audio.addEventListener('pause', () => {
    unit.classList.remove('playing');
    playIcon.innerHTML = ICON_PLAY;
    if (poweredOn) lcdStatus.textContent = 'PAUSA';
  });
  audio.addEventListener('ended', () => {
    if (repeat) { audio.currentTime = 0; audio.play().catch(() => {}); }
    else { goNext(); }
  });
  audio.addEventListener('timeupdate', () => {
    if (!audio.duration) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    seek.value = pct;
    seek.style.setProperty('--pct', pct + '%');
    curTimeEl.textContent = fmtTime(audio.currentTime);
    durTimeEl.textContent = fmtTime(audio.duration);
  });
  audio.addEventListener('loadedmetadata', () => {
    durTimeEl.textContent = fmtTime(audio.duration);
  });

  seek.addEventListener('input', () => {
    if (!audio.duration) return;
    audio.currentTime = (seek.value / 100) * audio.duration;
  });

  function goNext() {
    if (!playlist.length) return;
    let i;
    if (shuffle) {
      do { i = Math.floor(Math.random() * playlist.length); } while (i === currentIndex && playlist.length > 1);
    } else {
      i = (currentIndex + 1) % playlist.length;
    }
    loadTrack(i, true);
  }
  function goPrev() {
    if (!playlist.length) return;
    let i;
    if (shuffle) {
      do { i = Math.floor(Math.random() * playlist.length); } while (i === currentIndex && playlist.length > 1);
    } else {
      i = (currentIndex - 1 + playlist.length) % playlist.length;
    }
    loadTrack(i, true);
  }
  nextBtn.addEventListener('click', goNext);
  prevBtn.addEventListener('click', goPrev);

  shuffleBtn.addEventListener('click', () => {
    shuffle = !shuffle;
    shuffleBtn.classList.toggle('active', shuffle);
  });
  repeatBtn.addEventListener('click', () => {
    repeat = !repeat;
    repeatBtn.classList.toggle('active', repeat);
  });

  // ---------- rotary volume knob ----------
  const KNOB_MIN = -135, KNOB_MAX = 135;
  function setVolumeFromAngle(deg) {
    deg = Math.max(KNOB_MIN, Math.min(KNOB_MAX, deg));
    const pct = (deg - KNOB_MIN) / (KNOB_MAX - KNOB_MIN);
    volume = pct;
    audio.volume = pct;
    knobIndicator.style.transform = `rotate(${deg}deg)`;
  }
  function angleFromEvent(clientX, clientY) {
    const rect = knob.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    let deg = Math.atan2(dx, -dy) * (180 / Math.PI);
    return deg;
  }
  let dragging = false;
  function pointerDown(e) {
    dragging = true;
    knob.setPointerCapture(e.pointerId);
  }
  function pointerMove(e) {
    if (!dragging) return;
    const deg = angleFromEvent(e.clientX, e.clientY);
    setVolumeFromAngle(deg);
  }
  function pointerUp(e) {
    dragging = false;
  }
  knob.addEventListener('pointerdown', pointerDown);
  knob.addEventListener('pointermove', pointerMove);
  knob.addEventListener('pointerup', pointerUp);
  knob.addEventListener('pointercancel', pointerUp);

  // init knob visual position
  setVolumeFromAngle(KNOB_MIN + (KNOB_MAX - KNOB_MIN) * volume);

  resizeCanvas();
  requestAnimationFrame(draw);
})();
