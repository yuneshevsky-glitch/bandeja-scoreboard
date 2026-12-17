/**
 * Bandeja Scoreboard — Scoreboard Display (TV)
 */
(function (root) {
  'use strict';

  var Scoreboard = {};
  var timerInterval = null;

  // Надёжность ТВ-экрана. Телевизор никто не трогает, поэтому экран обязан
  // сам восстанавливаться после любого обрыва связи:
  // - при каждом переподключении сокета заново входит в комнату корта;
  // - каждые RESYNC_MS перезапрашивает состояние (страховка от «тихого» обрыва);
  // - если сокет не поднимается, берёт состояние по HTTP;
  // - если связи нет дольше RELOAD_AFTER_MS, перезагружает страницу.
  var RESYNC_MS = 15000;
  var RELOAD_AFTER_MS = 90000;
  var MATCH_OVERLAY_MS = 10000;

  var live = null; // { socket, courtId, handlers, timers }
  var lastSeq = null;
  var wakeLock = null;

  // Режим 'stream' — плашка счёта для OBS (источник «Браузер»): прозрачный фон,
  // компактный счёт в углу кадра, без полноэкранных заставок.
  var mode = 'display';

  Scoreboard.render = function (container, socket, courtId, viewMode) {
    mode = viewMode === 'stream' ? 'stream' : 'display';
    document.body.classList.toggle('is-stream', mode === 'stream');
    container.innerHTML = mode === 'stream' ? streamTemplate(courtId) : [
      '<div class="tv" id="scoreboard-view">',
      '  <header class="tv-head">',
      '    <img class="tv-sign" src="brand/bal-sign.svg" alt="Bandeja Amateur League">',
      '    <div class="tv-head-text">',
      '      <span class="tv-league">Bandeja Amateur League</span>',
      '      <span class="tv-event" id="tv-event"></span>',
      '    </div>',
      '    <img class="tv-chevrons" src="brand/bal-chevrons.svg" alt="">',
      '    <div class="tv-court"><span>Корт</span><b>' + courtId + '</b></div>',
      '    <span class="sb-conn hidden" id="sb-conn">Нет связи</span>',
      '  </header>',
      '  <main class="tv-board" id="sb-table">',
      '    <section class="tv-team" id="sb-row-a"></section>',
      '    <section class="tv-team" id="sb-row-b"></section>',
      '  </main>',
      '  <div class="tv-stats hidden" id="sb-stats"></div>',
      '  <footer class="tv-foot">',
      '    <div class="tv-partners">',
      '      <img class="is-dept" src="brand/deptsport-white.svg" alt="Департамент спорта города Москвы">',
      '      <img class="is-mossport" src="brand/mossport-white.svg" alt="Московский спорт">',
      '      <img class="is-mfp" src="brand/mfp-white.svg" alt="МФП">',
      '      <img class="is-fonbet" src="brand/fonbet-white.svg" alt="FONBET">',
      '      <img class="is-ligapro" src="brand/ligapro-white.svg" alt="Лига Про">',
      '      <img class="is-padelclub" src="brand/padelclub-white.png" alt="Padel Club">',
      '      <img class="is-nevasport" src="brand/nevasport-white.png" alt="Neva Sport">',
      '      <img class="is-bullpadel" src="brand/bullpadel-white.png" alt="Bullpadel">',
      '    </div>',
      '    <div class="tv-status" id="sb-footer"></div>',
      '  </footer>',
      '</div>'
    ].join('\n');

    // Фото подгружаются один раз; до этого табло показывает фамилии без портретов.
    Players.load().then(function () { if (lastData) renderState(lastData.state, false); });

    lastSeq = null;
    var lastContact = Date.now();

    function join() {
      if (socket.connected) socket.emit('join-court', { courtId: courtId, mode: 'display' });
    }

    function onState(data) {
      if (String(data.courtId) !== String(courtId)) return;
      lastContact = Date.now();
      setConnBadge(false);
      applyState(data);
    }

    function onConnect() { lastContact = Date.now(); setConnBadge(false); join(); }
    function onDisconnect() { setConnBadge(true); }

    function onVisible() {
      if (document.visibilityState !== 'visible') return;
      requestWakeLock();
      if (!socket.connected) socket.connect();
      join();
    }

    function tick() {
      if (socket.connected) {
        join();
        return;
      }
      socket.connect();
      fetch('/court/' + courtId + '/state', { cache: 'no-store' })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (data) {
          if (data) { lastContact = Date.now(); applyState(data); }
        })
        .catch(function () { /* сервер недоступен — ждём следующей попытки */ });
      if (Date.now() - lastContact > RELOAD_AFTER_MS) location.reload();
    }

    live = {
      socket: socket,
      handlers: { 'state-update': onState, connect: onConnect, disconnect: onDisconnect },
      onVisible: onVisible,
      timer: setInterval(tick, RESYNC_MS)
    };
    socket.on('state-update', onState);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    document.addEventListener('visibilitychange', onVisible);

    setConnBadge(!socket.connected);
    requestWakeLock();
    join();
  };

  // seq растёт на каждое действие судьи. Анимации и заставки показываем только
  // для следующего по порядку действия: повторная выдача того же состояния
  // (переподключение, страховочный запрос) их не включает.
  var lastData = null;

  function applyState(data) {
    lastData = data;
    renderEvent(data.event);
    var seq = typeof data.seq === 'number' ? data.seq : null;
    var isNextAction = lastSeq !== null && seq !== null && seq === lastSeq + 1;
    if (seq !== null) lastSeq = seq;
    // Анимируем только начисление очка. Смена подачи, отмена, настройки
    // приходят с тем же lastEvent («гейм» и т.п.) — заставку повторять нельзя.
    var isPoint = data.action === 'POINT_TEAM_A' || data.action === 'POINT_TEAM_B';
    renderState(data.state, isNextAction && isPoint);
  }

  function setConnBadge(offline) {
    var el = document.getElementById('sb-conn');
    if (el) el.classList.toggle('hidden', !offline);
  }

  function requestWakeLock() {
    try {
      if (!navigator.wakeLock || (wakeLock && !wakeLock.released)) return;
      navigator.wakeLock.request('screen').then(function (lock) { wakeLock = lock; }).catch(function () {});
    } catch (e) { /* не поддерживается браузером телевизора */ }
  }

  function renderEvent(event) {
    var el = document.getElementById('tv-event');
    if (el) el.textContent = (event && event.title) || '';
  }

  function renderState(state, animate) {
    var d = ScoreEngine.getDisplayScore(state);
    var numSets = d.sets.length;

    var table = document.getElementById('sb-table');
    if (!table) return;
    table.style.setProperty('--num-sets', numSets);
    var hasPhotos = hasAnyPhoto(state);
    table.classList.toggle('no-photos', !hasPhotos);

    var row = mode === 'stream' ? renderStreamRow : renderRow;
    row('sb-row-a', d, state, 'A', numSets);
    row('sb-row-b', d, state, 'B', numSets);
    renderFooter(d, state);
    renderStats(d, state);
    // Заставка конца матча не должна пережить начало нового.
    if (d.status !== 'finished') hideOverlay();
    if (animate) {
      if (mode === 'stream') flashRow(d.lastEvent && d.lastEvent.team);
      else handleEvents(d);
    }
  }

  function streamTemplate(courtId) {
    return [
      '<div class="obs" id="scoreboard-view">',
      '  <div class="obs-bug">',
      '    <div class="obs-brand">',
      '      <img src="brand/bal-sign-white.svg" alt="BAL">',
      '      <span>Корт ' + courtId + '</span>',
      '    </div>',
      '    <div class="obs-rows" id="sb-table">',
      '      <div class="obs-row" id="sb-row-a"></div>',
      '      <div class="obs-row" id="sb-row-b"></div>',
      '    </div>',
      '  </div>',
      '  <div class="obs-status" id="sb-footer"></div>',
      '  <div class="obs-stats hidden" id="sb-stats"></div>',
      '</div>'
    ].join('\n');
  }

  // Строка плашки трансляции — та же логика, что у ТВ: по игроку на строку,
  // мяч у конкретного подающего, геймы по сетам и текущее очко.
  // Строки — display:contents внутри общей сетки #sb-table, поэтому клетки
  // обеих пар всегда стоят ровно одна под другой.
  function renderStreamRow(rowId, d, state, team, numSets) {
    var row = document.getElementById(rowId);
    if (!row) return;

    var live = d.status === 'in_progress';
    var isServerTeam = live && d.server === team;
    var ids = (team === 'A' ? state.playersA : state.playersB) || [null, null];
    var servingIdx = (state.servingPlayer && state.servingPlayer[team]) || 0;
    var players = ids.map(function (id) { return Players.get(id); });
    var won = d.status === 'finished' && d.winner === team;

    var point = team === 'A' ? d.pointA : d.pointB;
    if (d.isAdvantage === team) point = 'AD';
    else if (d.isAdvantage) point = '';

    row.className = 'obs-row' + (isServerTeam ? ' is-serving' : '') + (won ? ' is-winner' : '');

    var lines = [];
    if (players[0] || players[1]) {
      for (var i = 0; i < 2; i++) {
        lines.push({ name: players[i] ? players[i].surname || 'Игрок' : '—', serving: isServerTeam && servingIdx === i });
      }
    } else {
      lines.push({ name: (team === 'A' ? d.teamA : d.teamB) || '—', serving: isServerTeam });
    }

    var html = '<div class="obs-cell obs-names">';
    lines.forEach(function (l) {
      html += '<div class="obs-player' + (l.serving ? ' is-serving' : '') + '">' +
        '<span class="obs-ball">' + (l.serving ? '<i aria-label="Подаёт"></i>' : '') + '</span>' +
        '<span class="obs-name">' + escHtml(l.name) + '</span></div>';
    });
    html += '</div>';
    for (var s = 0; s < numSets; s++) {
      var games = team === 'A' ? d.sets[s].gamesA : d.sets[s].gamesB;
      var other = team === 'A' ? d.sets[s].gamesB : d.sets[s].gamesA;
      var cls = 'obs-cell obs-set';
      if (d.sets[s].isCurrentSet && live) cls += ' is-current';
      else if (games > other) cls += ' is-won';
      html += '<div class="' + cls + '">' + games + '</div>';
    }
    html += '<div class="obs-cell obs-point' + (point === 'AD' ? ' is-ad' : '') + '">' + (live ? point : '') + '</div>';
    row.innerHTML = html;
  }

  function hasAnyPhoto(state) {
    var ids = (state.playersA || []).concat(state.playersB || []);
    return ids.some(function (id) { return !!Players.get(id); });
  }

  function renderRow(rowId, d, state, team, numSets) {
    var row = document.getElementById(rowId);
    if (!row) return;

    var live = d.status === 'in_progress';
    var isServerTeam = live && d.server === team;
    var ids = (team === 'A' ? state.playersA : state.playersB) || [null, null];
    var servingIdx = (state.servingPlayer && state.servingPlayer[team]) || 0;
    var players = ids.map(function (id) { return Players.get(id); });
    var anyPlayer = players[0] || players[1];

    var point = team === 'A' ? d.pointA : d.pointB;
    var pointDisplay = point;
    if (d.isAdvantage === team) pointDisplay = 'AD';
    else if (d.isAdvantage) pointDisplay = '';

    var won = d.status === 'finished' && d.winner === team;
    row.className = 'tv-team' + (isServerTeam ? ' is-serving' : '') + (won ? ' is-winner' : '');

    var html = '';

    // Портреты
    html += '<div class="tv-photos">';
    for (var i = 0; i < 2; i++) {
      var p = players[i];
      var serving = isServerTeam && servingIdx === i;
      html += '<figure class="tv-photo' + (serving ? ' is-serving' : '') + (p ? '' : ' is-empty') + '">';
      html += p ? '<img src="' + p.photo + '" alt="' + escAttr(p.surname) + '">' : '<img class="tv-photo-mark" src="brand/bal-sign.svg" alt="">';
      if (serving) html += '<span class="tv-ball" aria-label="Подаёт"></span>';
      html += '</figure>';
    }
    html += '</div>';

    // Фамилии: по игроку на строку, мяч у подающего
    html += '<div class="tv-names">';
    if (anyPlayer) {
      for (var j = 0; j < 2; j++) {
        var pl = players[j];
        var srv = isServerTeam && servingIdx === j;
        html += '<div class="tv-player' + (srv ? ' is-serving' : '') + '">' +
          '<span class="tv-surname">' + escHtml(pl ? pl.surname || 'Игрок' : '—') + '</span>' +
          (srv ? '<span class="tv-ball tv-ball-inline" aria-label="Подаёт"></span>' : '') +
          '</div>';
      }
    } else {
      var name = team === 'A' ? d.teamA : d.teamB;
      html += '<div class="tv-player' + (isServerTeam ? ' is-serving' : '') + '">' +
        '<span class="tv-surname">' + escHtml(name || '—') + '</span>' +
        (isServerTeam ? '<span class="tv-ball tv-ball-inline" aria-label="Подаёт"></span>' : '') +
        '</div>';
    }
    html += '</div>';

    // Сеты
    for (var s = 0; s < numSets; s++) {
      var games = team === 'A' ? d.sets[s].gamesA : d.sets[s].gamesB;
      var other = team === 'A' ? d.sets[s].gamesB : d.sets[s].gamesA;
      var cls = 'tv-set';
      if (d.sets[s].isCurrentSet && live) cls += ' is-current';
      else if (games > other) cls += ' is-won';
      html += '<div class="' + cls + '">' + games + '</div>';
    }

    // Текущее очко
    html += '<div class="tv-point' + (pointDisplay === 'AD' ? ' is-ad' : '') + '">' +
      (live ? pointDisplay : '') + '</div>';

    row.innerHTML = html;
  }

  function renderFooter(d, state) {
    var footer = document.getElementById('sb-footer');
    if (!footer) return;

    var parts = [];

    var moment = d.keyMoment;
    var momentTeam = moment && moment.team ? (moment.team === 'A' ? d.teamA : d.teamB) : null;

    if (d.status === 'in_progress') {
      if (moment) {
        parts.push('<span class="tv-flag tv-flag-moment' + (moment.type === 'matchPoint' ? ' is-hot' : '') + '">' +
          escHtml(momentLabel(moment)) + '</span>');
        if (momentTeam) parts.push('<span class="tv-moment-team">' + escHtml(momentTeam) + '</span>');
      } else if (d.isSuperTiebreak) parts.push('<span class="tv-flag">Супер-тай-брейк</span>');
      else if (d.isTiebreak) parts.push('<span class="tv-flag">Тай-брейк</span>');
      else if (d.isDeuce) parts.push('<span class="tv-flag">Ровно</span>');

      parts.push('<span>Сет ' + d.currentSet + ' из ' + d.totalSets + '</span>');
      if (state.matchStartTime) parts.push('<span class="tv-timer" id="sb-timer"></span>');
    } else if (d.status === 'waiting') {
      parts.push('<span>Скоро начало</span>');
    } else if (d.status === 'finished') {
      parts.push('<span class="tv-flag">Матч завершён</span>');
    }

    var dot = '<span class="tv-dot" aria-hidden="true"></span>';
    if (mode === 'stream') {
      footer.innerHTML = parts.join(dot);
    } else if (d.status === 'in_progress' && parts[0].indexOf('tv-flag') !== -1) {
      // На ТВ флаг («Тай-брейк», «Ровно») стоит строкой выше сета и времени:
      // так статус уже, и логотипам партнёров хватает места.
      footer.innerHTML = parts[0] + '<div class="tv-status-line">' + parts.slice(1).join(dot) + '</div>';
    } else {
      footer.innerHTML = '<div class="tv-status-line">' + parts.join(dot) + '</div>';
    }

    clearInterval(timerInterval);
    if (state.matchStartTime && d.status === 'in_progress') {
      updateTimer(state.matchStartTime);
      timerInterval = setInterval(function () {
        updateTimer(state.matchStartTime);
      }, 1000);
    }
  }

  function momentLabel(moment) {
    if (moment.type === 'matchPoint') return 'Матч-пойнт';
    if (moment.type === 'setPoint') return 'Сет-пойнт';
    if (moment.type === 'goldenPoint') return 'Решающее очко';
    return 'Брейк-пойнт';
  }

  // Полосу статистики пока не показываем: у неё ещё нет оформления.
  // Счётчики при этом продолжают копиться в движке. Включить – true.
  var SHOW_STATS = false;

  // Полоса статистики под кортами. В режиме трансляции её нет: там важен
  // только счёт, а не разбор матча.
  function renderStats(d, state) {
    var el = document.getElementById('sb-stats');
    if (!el) return;

    if (!SHOW_STATS || mode === 'stream' || d.status === 'waiting') {
      el.innerHTML = '';
      el.classList.add('hidden');
      return;
    }

    var s = d.stats || {};
    var sa = s.A || {};
    var sb = s.B || {};

    var isStream = mode === 'stream';
    var items = isStream
      ? [
          ['Подача', sa.servePercent + '%', sb.servePercent + '%'],
          ['Брейки', sa.breaksMade, sb.breaksMade]
        ]
      : [
          ['Очки', sa.pointsWon, sb.pointsWon],
          ['На подаче', sa.servePercent + '%', sb.servePercent + '%'],
          ['Брейк-пойнты', sa.breaksMade + '/' + sa.breakPointsPlayed, sb.breaksMade + '/' + sb.breakPointsPlayed],
          ['Серия', sa.bestStreak, sb.bestStreak]
        ];

    var html = isStream ? '' : '<span class="tv-stats-title">Статистика</span>';
    items.forEach(function (item) {
      html += '<span class="tv-stat">' +
        '<b class="tv-stat-a">' + escHtml(String(item[1])) + '</b>' +
        '<span class="tv-stat-label">' + escHtml(item[0]) + '</span>' +
        '<b class="tv-stat-b">' + escHtml(String(item[2])) + '</b>' +
        '</span>';
    });

    el.innerHTML = html;
    el.classList.remove('hidden');
  }

  function updateTimer(startTime) {
    var el = document.getElementById('sb-timer');
    if (!el) return;
    var elapsed = Math.floor((Date.now() - startTime) / 1000);
    var m = Math.floor(elapsed / 60);
    var s = elapsed % 60;
    el.textContent = pad(m) + ':' + pad(s);
  }

  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function handleEvents(d) {
    var evt = d.lastEvent;
    if (!evt) return;

    if (evt.type === 'point' || evt.type === 'advantage' || evt.type === 'deuce') {
      flashRow(evt.team || (evt.type === 'deuce' ? null : null));
    }

    if (evt.type === 'game') {
      flashRow(evt.team);
      showOverlay('Гейм', evt.team === 'A' ? d.teamA : d.teamB, 1600);
    }

    if (evt.type === 'set') {
      var teamName = evt.team === 'A' ? d.teamA : d.teamB;
      showOverlay('Сет ' + (evt.setIndex + 1), teamName, 3000);
    }

    if (evt.type === 'match') {
      var winner = evt.team === 'A' ? d.teamA : d.teamB;
      showOverlay('Победа', winner, MATCH_OVERLAY_MS);
    }
  }

  function flashRow(team) {
    if (!team) return;
    var rowId = team === 'A' ? 'sb-row-a' : 'sb-row-b';
    var row = document.getElementById(rowId);
    if (!row) return;
    var cls = 'flash-' + team.toLowerCase();
    row.classList.remove(cls);
    void row.offsetWidth; // reflow
    row.classList.add(cls);
    setTimeout(function () { row.classList.remove(cls); }, 500);
  }

  function showOverlay(label, text, duration) {
    var overlay = document.getElementById('overlay');
    if (!overlay) return;

    overlay.innerHTML = [
      '<div class="overlay-content">',
      '  <img class="overlay-chevrons" src="brand/bal-chevrons-white.svg" alt="">',
      '  <div class="overlay-label">' + escHtml(label) + '</div>',
      '  <div class="overlay-team">' + escHtml(text) + '</div>',
      '</div>'
    ].join('\n');

    overlay.classList.remove('hidden');

    clearTimeout(overlayTimer);
    overlayTimer = setTimeout(hideOverlay, duration);
  }

  var overlayTimer = null;
  function hideOverlay() {
    clearTimeout(overlayTimer);
    var overlay = document.getElementById('overlay');
    if (overlay) overlay.classList.add('hidden');
  }

  function escAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  function escHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  Scoreboard.destroy = function (socket) {
    clearInterval(timerInterval);
    document.body.classList.remove('is-stream');
    if (live) {
      clearInterval(live.timer);
      Object.keys(live.handlers).forEach(function (evt) {
        socket.off(evt, live.handlers[evt]);
      });
      document.removeEventListener('visibilitychange', live.onVisible);
      live = null;
    }
    hideOverlay();
    if (wakeLock && !wakeLock.released) wakeLock.release().catch(function () {});
    wakeLock = null;
  };

  root.Scoreboard = Scoreboard;
})(self);
