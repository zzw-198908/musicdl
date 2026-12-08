(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const DEFAULT_SOURCE_COUNT = 1;
  const state = {
    user: null,
    mode: 'login',
    cfg: null,
    sources: [],
    searchId: '',
    groups: {},
    selected: {},
    favorites: [],
    taskTitles: {},
    taskTracks: {},
    localTasks: [],
    currentTrack: null,
    lyricLines: [],
    lyricsTrackKey: '',
    poll: null,
  };

  function readStorage(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch (_) { return fallback; }
  }

  function profileKey(name) {
    return `musicdl.${state.user ? state.user.id : 'guest'}.${name}`;
  }

  function favoriteKey(track) {
    return [track.source || '', track.title || '', track.artist || ''].join('|');
  }

  function trackFromSong(source, song) {
    const url = playUrlOf(song);
    let ext = String(song.ext || song.file_ext || '').replace(/^\./, '');
    if (!ext) {
      try { ext = new URL(url).pathname.split('.').pop().toLowerCase(); } catch (_) {}
    }
    return {
      source,
      title: titleOf(song),
      artist: artistOf(song),
      album: song.album || '',
      duration: durationOf(song),
      lyric: song.lyric || '',
      playUrl: url,
      ext: /^(mp3|flac|m4a|aac|wav|ogg|ape)$/.test(ext) ? ext : 'mp3',
    };
  }

  function hasNativeDownload() {
    return Boolean(
      (window.musicdlDesktop && window.musicdlDesktop.startDownload) ||
      (window.MusicDLNative && window.MusicDLNative.saveUrl)
    );
  }

  function safeFileName(track) {
    return `${track.title} - ${track.artist}.${track.ext}`
      .replace(/[\\/:*?"<>|]/g, '_').slice(0, 160);
  }

  function createLocalTask(tracks) {
    const taskId = `local_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const title = tracks.length > 2
      ? `${tracks.slice(0, 2).map((track) => track.title).join(' / ')} 等 ${tracks.length} 首`
      : tracks.map((track) => track.title).join(' / ');
    const task = {
      task_id: taskId,
      title,
      tracks,
      status: 'queued',
      total: tracks.length,
      succeeded: 0,
      created_at: Date.now(),
    };
    state.localTasks.unshift(task);
    state.taskTitles[taskId] = title;
    state.taskTracks[taskId] = tracks;
    persistLocalTasks();
    return task;
  }

  function persistLocalTasks() {
    localStorage.setItem(profileKey('localTasks'), JSON.stringify(state.localTasks.slice(0, 50)));
    localStorage.setItem(profileKey('taskTitles'), JSON.stringify(state.taskTitles));
    localStorage.setItem(profileKey('taskTracks'), JSON.stringify(state.taskTracks));
  }

  function updateLocalTask(taskId, trackIndex, stateName) {
    const task = state.localTasks.find((item) => item.task_id === taskId);
    if (!task) return;
    if (stateName === 'done' || stateName === 'completed') {
      task.succeeded = Math.min(task.total, Math.max(task.succeeded, trackIndex + 1));
      task.status = task.succeeded >= task.total ? 'success' : 'downloading';
    } else if (stateName === 'failed' || stateName === 'error') {
      task.status = 'failed';
    } else {
      task.status = 'downloading';
    }
    persistLocalTasks();
    renderTasks(state.localTasks);
  }

  function saveFavorites() {
    localStorage.setItem(profileKey('favorites'), JSON.stringify(state.favorites));
    $('#favoriteCount').textContent = state.favorites.length;
    renderFavorites();
  }

  function isFavorite(track) {
    const key = favoriteKey(track);
    return state.favorites.some((item) => favoriteKey(item) === key);
  }

  function toggleFavorite(track) {
    const key = favoriteKey(track);
    const existing = state.favorites.findIndex((item) => favoriteKey(item) === key);
    if (existing >= 0) state.favorites.splice(existing, 1);
    else state.favorites.unshift(track);
    saveFavorites();
    toast(existing >= 0 ? '已取消喜欢' : '已加入喜欢');
  }

  async function request(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
    let data = null;
    try { data = await response.json(); } catch (_) {}
    if (!response.ok) {
      const detail = data && data.detail;
      const message = Array.isArray(detail) ? detail.map((x) => x.msg).join('；') : detail;
      const error = new Error(message || `请求失败（${response.status}）`);
      error.status = response.status;
      throw error;
    }
    return data || {};
  }

  let toastTimer;
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[char]));
  }

  function titleOf(song) {
    return song.title || song.song_name || song.songname || song.name || '未知曲目';
  }
  function artistOf(song) {
    const value = song.singers || song.singer || song.artist || song.artists || '';
    return Array.isArray(value) ? value.join(' / ') : String(value || '未知歌手');
  }
  function durationOf(song) {
    const raw = song.duration || song.duration_s || song.time || '';
    if (typeof raw === 'number') {
      const n = Math.round(raw);
      return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
    }
    return raw ? String(raw) : '—';
  }
  function sourceShort(name) {
    return String(name).replace('MusicClient', '').replace('music', '') || name;
  }
  function playUrlOf(song) {
    const value = song.download_url || song.play_url || song.url || '';
    try { return value ? new URL(String(value), location.origin).toString() : ''; } catch (_) { return ''; }
  }

  function showAuth() {
    $('#authView').hidden = false;
    $('#appView').hidden = true;
    document.body.classList.remove('logged-in');
    if (window.MusicDLNative && window.MusicDLNative.setBottomNavVisible) {
      window.MusicDLNative.setBottomNavVisible(false);
    }
  }

  function showApp(user) {
    state.user = user;
    $('#authView').hidden = true;
    $('#appView').hidden = false;
    document.body.classList.add('logged-in');
    $('#userName').textContent = user.username;
    $('#userAvatar').textContent = user.username.slice(0, 1).toUpperCase();
    $('#welcomeTitle').textContent = `${user.username}，今晚想听点什么？`;
    if (window.MusicDLNative && window.MusicDLNative.setBottomNavVisible) {
      window.MusicDLNative.setBottomNavVisible(true);
    }
  }

  function setAuthMode(mode) {
    state.mode = mode;
    const register = mode === 'register';
    $('#loginTab').classList.toggle('active', !register);
    $('#registerTab').classList.toggle('active', register);
    $('#authTitle').textContent = register ? '创建你的账号' : '登录你的音乐空间';
    $('#authSubtitle').textContent = register ? '注册后即可使用私人音乐服务。' : '账号仅用于保护你的私人服务。';
    $('#authSubmit').textContent = register ? '注册并进入' : '进入音乐空间';
    $('#confirmField').hidden = !register;
    $('#confirmPassword').required = register;
    $('#password').autocomplete = register ? 'new-password' : 'current-password';
    $('#authError').textContent = '';
  }

  async function handleAuth(event) {
    event.preventDefault();
    const username = $('#username').value.trim();
    const password = $('#password').value;
    if (state.mode === 'register' && password !== $('#confirmPassword').value) {
      $('#authError').textContent = '两次输入的密码不一致';
      return;
    }
    const button = $('#authSubmit');
    button.disabled = true;
    button.textContent = state.mode === 'register' ? '正在注册…' : '正在登录…';
    $('#authError').textContent = '';
    try {
      const data = await request(`/api/auth/${state.mode}`, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      showApp(data.user);
      await initializeApp();
    } catch (error) {
      $('#authError').textContent = error.message;
    } finally {
      button.disabled = false;
      setAuthMode(state.mode);
    }
  }

  function renderSources() {
    const box = $('#sourceList');
    box.innerHTML = '';
    (state.cfg.sources || []).forEach((name) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `source-chip${state.sources.includes(name) ? ' on' : ''}`;
      button.textContent = sourceShort(name);
      button.onclick = () => {
        if (state.sources.includes(name)) {
          if (state.sources.length === 1) return toast('至少保留一个音乐源');
          state.sources = state.sources.filter((item) => item !== name);
        } else state.sources.push(name);
        renderSources();
      };
      box.appendChild(button);
    });
  }

  function renderFavorites() {
    const section = $('#favorites');
    const list = $('#favoriteList');
    $('#favoriteCount').textContent = state.favorites.length;
    section.hidden = state.favorites.length === 0;
    if (!state.favorites.length) {
      list.innerHTML = '';
      return;
    }
    list.innerHTML = state.favorites.map((track, index) => `
      <article class="favorite-card" data-favorite-index="${index}">
        <span class="cover">${esc(track.title.slice(0, 1))}</span>
        <div><strong>${esc(track.title)}</strong><span>${esc(track.artist)}</span></div>
        <button class="mini-action favorited" type="button" data-remove-favorite="${index}" title="取消喜欢">♥</button>
      </article>`).join('');
    list.querySelectorAll('.favorite-card').forEach((card) => {
      card.addEventListener('click', (event) => {
        if (event.target.closest('[data-remove-favorite]')) return;
        playTrack(state.favorites[Number(card.dataset.favoriteIndex)]);
      });
    });
    list.querySelectorAll('[data-remove-favorite]').forEach((button) => {
      button.addEventListener('click', () => {
        state.favorites.splice(Number(button.dataset.removeFavorite), 1);
        saveFavorites();
      });
    });
  }

  function showLyrics(track) {
    const lyric = String(track.lyric || '').trim();
    if (!lyric) {
      toast('该歌曲暂时没有歌词');
      return;
    }
    $('#lyricsTitle').textContent = track.title;
    $('#lyricsArtist').textContent = track.artist;
    state.lyricsTrackKey = favoriteKey(track);
    const body = $('#lyricsBody');
    body.innerHTML = '';
    state.lyricLines = [];
    const timed = [];
    const pattern = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
    lyric.replace(/\r/g, '').split('\n').forEach((line) => {
      const stamps = [...line.matchAll(pattern)];
      const text = line.replace(/\[[^\]]+\]/g, '').trim();
      if (!text) return;
      if (stamps.length) {
        stamps.forEach((match) => {
          const fraction = match[3] ? Number(`0.${match[3].padEnd(3, '0').slice(0, 3)}`) : 0;
          timed.push({ time: Number(match[1]) * 60 + Number(match[2]) + fraction, text });
        });
      } else timed.push({ time: null, text });
    });
    timed.sort((a, b) => (a.time == null ? Number.MAX_SAFE_INTEGER : a.time) -
                         (b.time == null ? Number.MAX_SAFE_INTEGER : b.time));
    const hasTimes = timed.some((line) => line.time != null);
    if (!hasTimes && timed.length) {
      const duration = Number.isFinite($('#audio').duration) && $('#audio').duration > 0
        ? $('#audio').duration : timed.length * 4;
      timed.forEach((line, index) => {
        line.time = timed.length === 1 ? 0 : duration * index / (timed.length - 1);
      });
    }
    if (!timed.length) {
      body.textContent = lyric.replace(/\r/g, '');
      return;
    }
    state.lyricLines = timed;
    timed.forEach((line) => {
      const item = document.createElement('p');
      item.className = 'lyric-line';
      item.dataset.time = String(line.time);
      item.textContent = line.text;
      item.addEventListener('click', () => {
        const audio = $('#audio');
        if (Number.isFinite(Number(line.time))) audio.currentTime = Number(line.time);
      });
      body.appendChild(item);
    });
    $('#lyricsBackdrop').hidden = false;
    $('#lyricsPanel').hidden = false;
    syncLyrics();
  }

  function hideLyrics() {
    $('#lyricsBackdrop').hidden = true;
    $('#lyricsPanel').hidden = true;
    state.lyricsTrackKey = '';
  }

  function syncLyrics() {
    if ($('#lyricsPanel').hidden || !state.lyricLines.length || !state.currentTrack) return;
    if (favoriteKey(state.currentTrack) !== state.lyricsTrackKey) return;
    const current = Number($('#audio').currentTime || 0);
    let active = 0;
    for (let i = 0; i < state.lyricLines.length; i++) {
      if (Number(state.lyricLines[i].time) <= current) active = i;
      else break;
    }
    document.querySelectorAll('.lyric-line').forEach((line, index) => {
      line.classList.toggle('active', index === active);
    });
    const activeLine = document.querySelectorAll('.lyric-line')[active];
    if (activeLine) {
      const body = $('#lyricsBody');
      const top = activeLine.offsetTop - body.clientHeight * 0.35;
      body.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }

  function selectedCount() {
    return Object.values(state.selected).reduce((n, arr) => n + arr.length, 0);
  }

  function updateSelection() {
    const count = selectedCount();
    $('#downloadBtn').textContent = count ? `下载选中 · ${count}` : '下载选中';
    $('#downloadBtn').disabled = !count || !state.searchId;
    $('#resultMeta').textContent = state.searchId ? `已选 ${count} 首` : '没有搜索结果';
    document.querySelectorAll('.song-row').forEach((row) => {
      const key = Number(row.dataset.index);
      const source = row.dataset.source;
      const checked = (state.selected[source] || []).includes(key);
      row.classList.toggle('selected', checked);
      const box = row.querySelector('input');
      if (box) box.checked = checked;
    });
  }

  function renderResults(data) {
    state.searchId = data.search_id || '';
    state.groups = data.groups || {};
    state.selected = {};
    let total = 0;
    Object.values(state.groups).forEach((arr) => { total += arr.length; });
    if (!total) {
      $('#results').innerHTML = '<div class="empty-state"><span>∅</span><h3>没有匹配结果</h3><p>换一个关键词，或选择更多音乐源。</p></div>';
      updateSelection();
      return;
    }
    const sections = [];
    Object.keys(state.groups).forEach((source) => {
      const songs = state.groups[source] || [];
      if (!songs.length) return;
      const rows = songs.map((song, index) => {
        const playable = Boolean(playUrlOf(song));
        const track = trackFromSong(source, song);
        const loved = isFavorite(track);
        return `<label class="song-row" data-source="${esc(source)}" data-index="${index}">
          <input type="checkbox" tabindex="-1">
          <button class="play-button" type="button" data-play-source="${esc(source)}" data-play-index="${index}" ${playable ? '' : 'disabled'}>${playable ? '▶' : '·'}</button>
          <span class="cover">${esc(titleOf(song).slice(0, 1))}</span>
          <span class="song-main"><span class="song-name">${esc(titleOf(song))}</span><span class="artist">${esc(artistOf(song))}</span></span>
          <span class="album-name">${esc(song.album || '—')}</span>
          <span class="duration">${esc(durationOf(song))}</span>
          <span class="row-actions">
            <button class="mini-action ${loved ? 'favorited' : ''}" type="button" data-like-source="${esc(source)}" data-like-index="${index}" title="${loved ? '取消喜欢' : '喜欢'}">♥</button>
            <button class="mini-action" type="button" data-lyrics-source="${esc(source)}" data-lyrics-index="${index}" title="查看歌词">词</button>
          </span>
        </label>`;
      }).join('');
      sections.push(`<section class="group"><div class="group-head"><strong>${esc(sourceShort(source))}</strong><span>${songs.length} 首</span><button type="button" data-select-all="${esc(source)}">全选</button></div><div class="song-list">${rows}</div></section>`);
    });
    $('#results').innerHTML = sections.join('');
    document.querySelectorAll('.song-row').forEach((row) => {
      row.addEventListener('change', () => {
        const source = row.dataset.source;
        const index = Number(row.dataset.index);
        const list = state.selected[source] || (state.selected[source] = []);
        if (row.querySelector('input').checked) {
          if (!list.includes(index)) list.push(index);
        } else state.selected[source] = list.filter((x) => x !== index);
        updateSelection();
      });
    });
    document.querySelectorAll('[data-select-all]').forEach((button) => {
      button.onclick = () => {
        const source = button.dataset.selectAll;
        state.selected[source] = (state.groups[source] || []).map((_, i) => i);
        updateSelection();
      };
    });
    document.querySelectorAll('[data-play-source]').forEach((button) => {
      button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        playSong(button.dataset.playSource, Number(button.dataset.playIndex));
      };
    });
    document.querySelectorAll('[data-like-source]').forEach((button) => {
      button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const source = button.dataset.likeSource;
        const song = (state.groups[source] || [])[Number(button.dataset.likeIndex)];
        if (!song) return;
        toggleFavorite(trackFromSong(source, song));
        button.classList.toggle('favorited');
      };
    });
    document.querySelectorAll('[data-lyrics-source]').forEach((button) => {
      button.onclick = (event) => {
        event.preventDefault();
        event.stopPropagation();
        const source = button.dataset.lyricsSource;
        const song = (state.groups[source] || [])[Number(button.dataset.lyricsIndex)];
        if (song) showLyrics(trackFromSong(source, song));
      };
    });
    updateSelection();
  }

  async function search() {
    const keyword = $('#keyword').value.trim();
    if (!keyword) return toast('请输入歌曲、歌手或专辑');
    if (!state.sources.length) return toast('请至少选择一个音乐源');
    const button = $('#searchBtn');
    button.disabled = true;
    button.textContent = '搜索中';
    $('#results').innerHTML = '<div class="empty-state"><span class="searching">◌</span><h3>正在搜索</h3><p>不同音乐源的响应速度会有所不同。</p></div>';
    const cacheKey = `musicdl.search.${state.user ? state.user.id : 'guest'}.${keyword}.${state.sources.slice().sort().join(',')}`;
    try {
      const cached = readStorage(cacheKey, null);
      if (cached && Date.now() - cached.created < 10 * 60 * 1000) {
        renderResults(cached.data);
        toast('已使用 10 分钟内的搜索缓存');
        return;
      }
      const data = await request('/api/search', {
        method: 'POST',
        body: JSON.stringify({ keyword, sources: state.sources }),
      });
      renderResults(data);
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ created: Date.now(), data }));
      } catch (_) {}
    } catch (error) {
      $('#results').innerHTML = `<div class="empty-state"><span>!</span><h3>搜索失败</h3><p>${esc(error.message)}</p></div>`;
      toast(error.message);
    } finally {
      button.disabled = false;
      button.textContent = '搜索';
    }
  }

  async function downloadSelected() {
    if (!selectedCount()) return;
    $('#downloadBtn').disabled = true;
    const names = [];
    const tracksToSave = [];
    Object.entries(state.selected).forEach(([source, indexes]) => {
      (state.groups[source] || []).forEach((song, index) => {
        if (indexes.includes(index)) {
          const track = trackFromSong(source, song);
          names.push(track.title);
          tracksToSave.push(track);
        }
      });
    });
    try {
      if (hasNativeDownload()) {
        const playableTracks = tracksToSave.filter((track) => track.playUrl);
        if (!playableTracks.length) throw new Error('所选歌曲没有可下载地址');
        const task = createLocalTask(playableTracks);
        for (let index = 0; index < playableTracks.length; index++) {
          const track = playableTracks[index];
          if (window.musicdlDesktop && window.musicdlDesktop.startDownload) {
            await window.musicdlDesktop.startDownload({
              url: track.playUrl,
              filename: safeFileName(track),
              taskId: task.task_id,
              trackIndex: index,
            });
          } else {
            window.MusicDLNative.saveUrl(
              track.playUrl,
              safeFileName(track),
              task.task_id,
              index
            );
          }
        }
        toast(`已提交 ${playableTracks.length} 首到设备下载目录`);
        renderTasks(state.localTasks);
        return;
      }
      const result = await request('/api/download', {
        method: 'POST',
        body: JSON.stringify({ search_id: state.searchId, selections: state.selected }),
      });
      if (result.task_id) {
        const label = names.length > 2
          ? `${names.slice(0, 2).join(' / ')} 等 ${names.length} 首`
          : names.join(' / ');
        state.taskTitles[result.task_id] = label || '未命名歌曲';
        state.taskTracks[result.task_id] = tracksToSave;
        localStorage.setItem(profileKey('taskTitles'), JSON.stringify(state.taskTitles));
        localStorage.setItem(profileKey('taskTracks'), JSON.stringify(state.taskTracks));
      }
      toast('已加入下载任务');
      await loadTasks();
      $('#downloads').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      toast(error.message);
      $('#downloadBtn').disabled = false;
    }
  }

  function renderTasks(tasks) {
    $('#taskCount').textContent = tasks.length;
    $('#tasks').innerHTML = tasks.length ? tasks.map((task) => {
        const status = String(task.status || 'unknown').toLowerCase();
        const total = Number(task.total || 0);
        const done = Number(task.succeeded || 0);
        const tracks = state.taskTracks[task.task_id] || [];
        const songButtons = tracks.map((track, index) => `
          <button class="task-track" type="button" data-task-id="${esc(task.task_id)}" data-track-index="${index}" ${track.playUrl ? '' : 'disabled'}>
            ${track.playUrl ? '▶' : '·'} ${esc(track.title)}
          </button>`).join('');
        return `<div class="task-row"><span class="task-title">${esc(state.taskTitles[task.task_id])}</span><span class="status-pill ${esc(status)}">${esc(status)}</span><span class="task-meta">${total ? `${done} / ${total} 首` : esc(task.error || '处理中')}</span><div class="task-tracks">${songButtons}</div></div>`;
    }).join('') : '<p class="muted">暂无任务</p>';
    document.querySelectorAll('.task-track').forEach((button) => {
      button.onclick = () => {
        const tracks = state.taskTracks[button.dataset.taskId] || [];
        playTrack(tracks[Number(button.dataset.trackIndex)]);
      };
    });
  }

  async function loadTasks(silent = false) {
    try {
      const tasks = state.localTasks.slice();
      if (!hasNativeDownload()) {
        const data = await request('/api/tasks');
        (data.tasks || []).filter((task) => state.taskTitles[task.task_id]).forEach((task) => {
          if (!tasks.some((item) => item.task_id === task.task_id)) tasks.push(task);
        });
      }
      renderTasks(tasks);
    } catch (error) {
      if (!silent) toast(error.message);
    }
  }

  async function playSong(source, index) {
    const song = (state.groups[source] || [])[index];
    if (!song) return;
    playTrack(trackFromSong(source, song));
  }

  async function playTrack(track) {
    const url = track && track.playUrl;
    if (!url) return toast('该曲目没有可播放地址，请下载后收听');
    $('#playerTitle').textContent = track.title;
    $('#playerArtist').textContent = track.artist;
    state.currentTrack = track;
    $('#playerBar').hidden = false;
    const audio = $('#audio');
    if (audio.src !== url) audio.src = url;
    try { await audio.play(); } catch (_) { toast('浏览器未能开始播放，可尝试下载'); }
    if (!$('#lyricsPanel').hidden) showLyrics(track);
    syncLyrics();
  }

  async function initializeApp() {
    const cfg = await request('/api/config');
    state.cfg = cfg;
    state.favorites = readStorage(profileKey('favorites'), []);
    state.taskTitles = readStorage(profileKey('taskTitles'), {});
    state.taskTracks = readStorage(profileKey('taskTracks'), {});
    state.localTasks = readStorage(profileKey('localTasks'), []);
    if (!state.sources.length) state.sources = (cfg.sources || []).slice(0, DEFAULT_SOURCE_COUNT);
    renderSources();
    renderFavorites();
    await loadTasks(true);
    if (state.poll) clearInterval(state.poll);
    state.poll = setInterval(() => loadTasks(true), 4000);
  }

  async function boot() {
    try {
      const me = await request('/api/auth/me');
      showApp(me.user);
      await initializeApp();
    } catch (_) {
      showAuth();
      setAuthMode('login');
    }
  }

  $('#loginTab').onclick = () => setAuthMode('login');
  $('#registerTab').onclick = () => setAuthMode('register');
  $('#authForm').addEventListener('submit', handleAuth);
  $('#searchForm').addEventListener('submit', (event) => { event.preventDefault(); search(); });
  $('#downloadBtn').addEventListener('click', downloadSelected);
  $('#clearResults').addEventListener('click', () => {
    state.searchId = '';
    state.selected = {};
    $('#results').innerHTML = '<div class="empty-state"><span>⌕</span><h3>开始搜索音乐</h3><p>支持多个音乐源，勾选后可以批量下载。</p></div>';
    updateSelection();
  });
  $('#refreshTasks').addEventListener('click', () => loadTasks());
  $('#logoutBtn').addEventListener('click', async () => {
    await request('/api/auth/logout', { method: 'POST' }).catch(() => {});
    if (state.poll) clearInterval(state.poll);
    state.user = null;
    showAuth();
  });
  $('#closePlayer').addEventListener('click', () => {
    $('#audio').pause();
    $('#audio').removeAttribute('src');
    $('#playerBar').hidden = true;
  });
  $('#closeLyrics').addEventListener('click', hideLyrics);
  $('#lyricsBackdrop').addEventListener('click', hideLyrics);
  $('#audio').addEventListener('timeupdate', syncLyrics);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hideLyrics();
  });
  $('#selectAllSources').addEventListener('click', () => {
    if (!state.cfg) return;
    state.sources = (state.cfg.sources || []).slice();
    renderSources();
  });
  $('#storageBtn').addEventListener('click', async () => {
    if (window.musicdlDesktop && window.musicdlDesktop.chooseDownloadDir) {
      const selected = await window.musicdlDesktop.chooseDownloadDir();
      if (selected) toast(`下载目录：${selected}`);
      return;
    }
    if (window.MusicDLNative && window.MusicDLNative.openDownloadSettings) {
      window.MusicDLNative.openDownloadSettings();
      return;
    }
    toast('请在 Windows 或 Android 客户端中修改下载目录');
  });
  document.querySelectorAll('.quick-searches button').forEach((button) => {
    button.onclick = () => { $('#keyword').value = button.dataset.query; search(); };
  });
  document.querySelectorAll('[data-scroll]').forEach((button) => {
    button.onclick = () => {
      if (button.dataset.scroll === 'favorites' && !state.favorites.length) {
        toast('还没有喜欢的歌曲');
        return;
      }
      document.querySelectorAll('.nav-link').forEach((item) => item.classList.remove('active'));
      button.classList.add('active');
      $('#' + button.dataset.scroll).scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });

  if (window.musicdlDesktop && window.musicdlDesktop.onDownloadEvent) {
    window.musicdlDesktop.onDownloadEvent((event) => {
      if (event && event.taskId) {
        updateLocalTask(event.taskId, Number(event.trackIndex || 0), event.state);
      }
    });
  }
  window.addEventListener('musicdl-native-download', (event) => {
    const detail = event.detail || {};
    if (detail.taskId) {
      updateLocalTask(detail.taskId, Number(detail.trackIndex || 0), detail.state || 'done');
    }
  });

  boot();
})();
