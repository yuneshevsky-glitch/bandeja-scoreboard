/**
 * Bandeja Scoreboard — Referee Control Panel (Mobile)
 */
(function (root) {
  'use strict';

  var Controller = {};
  var currentState = null;
  var currentCourtId = null;
  var currentSocket = null;
  var historyLength = 0;
  var soundEnabled = false;
  var audioCtx = null;
  var actionQueue = [];
  var isConnected = true;
  var timerInterval = null;

  Controller.render = function (container, socket, courtId) {
    currentCourtId = courtId;
    currentSocket = socket;

    container.innerHTML = [
      '<div class="controller">',
      '  <div class="controller-header">',
      '    <span class="controller-court-label"><img src="brand/bal-sign.svg" alt="">Корт ' + courtId + '</span>',
      '    <div style="display:flex;align-items:center;gap:12px;">',
      '      <button class="sound-toggle" id="sound-toggle" title="Sound">&#128264;</button>',
      '      <div class="connection-status">',
      '        <div class="connection-dot" id="conn-dot"></div>',
      '        <span id="conn-text">В сети</span>',
      '      </div>',
      '    </div>',
      '  </div>',
      '  <div class="disconnect-banner hidden" id="disconnect-banner">Нет связи с сервером. Очки сохранятся и уйдут, когда связь вернётся.</div>',
      '  <div class="mini-scoreboard" id="mini-sb"></div>',
      '  <div class="serve-picker hidden" id="serve-picker"></div>',
      '  <div class="score-buttons" id="score-buttons">',
      '    <button class="score-btn score-btn-a" id="btn-point-a" disabled>',
      '      <span class="score-btn-label">Очко</span>',
      '      <span class="score-btn-icon">+</span>',
      '      <span class="score-btn-name" id="btn-name-a">Пара A</span>',
      '    </button>',
      '    <button class="score-btn score-btn-b" id="btn-point-b" disabled>',
      '      <span class="score-btn-label">Очко</span>',
      '      <span class="score-btn-icon">+</span>',
      '      <span class="score-btn-name" id="btn-name-b">Пара B</span>',
      '    </button>',
      '  </div>',
      '  <div class="controller-bottom">',
      '    <button class="btn" id="btn-undo" disabled>&#8630; Отменить <span class="undo-count" id="undo-count"></span></button>',
      '    <button class="btn" id="btn-serve">Подача &#8644;</button>',
      '    <button class="btn" id="btn-settings">Матч</button>',
      '  </div>',
      '</div>',
      '<div class="modal-backdrop hidden" id="settings-modal"></div>'
    ].join('\n');

    bindEvents(socket, courtId);
    socket.emit('join-court', { courtId: courtId, mode: 'control' });
    Players.load().then(function () {
      if (currentState) {
        renderMiniScoreboard(currentState);
        updateButtons(currentState);
        renderServePicker(currentState);
      }
    });

    socket.on('state-update', function (data) {
      if (String(data.courtId) === String(courtId)) {
        currentState = data.state;
        historyLength = data.historyLength || 0;
        renderMiniScoreboard(data.state);
        updateButtons(data.state);
        renderServePicker(data.state);
      }
    });

    socket.on('connect', function () {
      isConnected = true;
      updateConnectionUI();
      socket.emit('join-court', { courtId: courtId, mode: 'control' });
      flushQueue();
    });

    socket.on('disconnect', function () {
      isConnected = false;
      updateConnectionUI();
    });
  };

  function bindEvents(socket, courtId) {
    document.getElementById('btn-point-a').addEventListener('click', function () {
      sendAction('POINT_TEAM_A');
      playSound('point');
    });

    document.getElementById('btn-point-b').addEventListener('click', function () {
      sendAction('POINT_TEAM_B');
      playSound('point');
    });

    document.getElementById('btn-undo').addEventListener('click', function () {
      sendAction('UNDO');
    });

    document.getElementById('btn-serve').addEventListener('click', function () {
      sendAction('TOGGLE_SERVICE');
    });

    document.getElementById('btn-settings').addEventListener('click', function () {
      openSettingsModal();
    });

    // Тап по игроку — он подаёт.
    document.getElementById('serve-picker').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-team]');
      if (!btn) return;
      sendAction('SET_SERVING_PLAYER', { team: btn.dataset.team, index: Number(btn.dataset.index) });
    });

    document.getElementById('sound-toggle').addEventListener('click', function () {
      soundEnabled = !soundEnabled;
      this.classList.toggle('active', soundEnabled);
      this.innerHTML = soundEnabled ? '&#128266;' : '&#128264;';
    });
  }

  function sendAction(action, payload) {
    var msg = { courtId: currentCourtId, action: action, payload: payload || {} };
    if (isConnected && currentSocket) {
      currentSocket.emit('score-action', msg);
    } else {
      actionQueue.push(msg);
    }
  }

  function flushQueue() {
    while (actionQueue.length > 0 && isConnected) {
      currentSocket.emit('score-action', actionQueue.shift());
    }
  }

  function updateConnectionUI() {
    var dot = document.getElementById('conn-dot');
    var text = document.getElementById('conn-text');
    var banner = document.getElementById('disconnect-banner');
    if (!dot) return;

    if (isConnected) {
      dot.classList.remove('disconnected');
      text.textContent = 'В сети';
      banner.classList.add('hidden');
    } else {
      dot.classList.add('disconnected');
      text.textContent = 'Нет связи';
      banner.classList.remove('hidden');
    }
  }

  function renderMiniScoreboard(state) {
    var el = document.getElementById('mini-sb');
    if (!el) return;
    var d = ScoreEngine.getDisplayScore(state);

    var setsA = '', setsB = '';
    for (var s = 0; s < d.sets.length; s++) {
      setsA += '<span>' + d.sets[s].gamesA + '</span>';
      setsB += '<span>' + d.sets[s].gamesB + '</span>';
    }

    var pointADisplay = d.pointA;
    var pointBDisplay = d.pointB;
    if (d.isAdvantage === 'A') { pointADisplay = 'AD'; pointBDisplay = ''; }
    if (d.isAdvantage === 'B') { pointBDisplay = 'AD'; pointADisplay = ''; }

    var html = [
      '<div class="mini-team-row">',
      '  <div class="mini-serve">' + (d.server === 'A' && d.status === 'in_progress' ? '<div class="mini-serve-dot"></div>' : '') + '</div>',
      '  <div class="mini-team-name">' + escHtml(d.teamA || '---') + '</div>',
      '  <div class="mini-sets">' + setsA + '</div>',
      '  <div class="mini-point">' + (d.status === 'in_progress' ? pointADisplay : '') + '</div>',
      '</div>',
      '<div class="mini-team-row">',
      '  <div class="mini-serve">' + (d.server === 'B' && d.status === 'in_progress' ? '<div class="mini-serve-dot"></div>' : '') + '</div>',
      '  <div class="mini-team-name">' + escHtml(d.teamB || '---') + '</div>',
      '  <div class="mini-sets">' + setsB + '</div>',
      '  <div class="mini-point">' + (d.status === 'in_progress' ? pointBDisplay : '') + '</div>',
      '</div>',
      '<div class="mini-info">'
    ];

    if (d.isSuperTiebreak) {
      html.push('<span class="text-danger">Супер-тай-брейк</span>');
    } else if (d.isTiebreak) {
      html.push('<span class="text-danger">Тай-брейк</span>');
    } else if (d.isDeuce && d.keyMoment && d.keyMoment.type === 'goldenPoint') {
      html.push('<span class="text-danger">Решающее очко</span>');
    } else if (d.isDeuce) {
      html.push('<span class="text-danger">Ровно</span>');
    }

    if (d.status === 'in_progress') {
      html.push('<span>Сет ' + d.currentSet + '/' + d.totalSets + '</span>');
      if (state.matchStartTime) {
        html.push('<span id="ctrl-timer"></span>');
      }
    } else if (d.status === 'waiting') {
      html.push('<span>' + d.formatName + '</span>');
    } else if (d.status === 'finished') {
      var winner = d.winner === 'A' ? d.teamA : d.teamB;
      html.push('<span class="text-accent">Победа: ' + escHtml(winner) + '</span>');
    }

    html.push('</div>');
    el.innerHTML = html.join('\n');

    clearInterval(timerInterval);
    if (state.matchStartTime && d.status === 'in_progress') {
      updateTimer(state.matchStartTime);
      timerInterval = setInterval(function () { updateTimer(state.matchStartTime); }, 1000);
    }
  }

  function updateTimer(startTime) {
    var el = document.getElementById('ctrl-timer');
    if (!el) return;
    var elapsed = Math.floor((Date.now() - startTime) / 1000);
    var m = Math.floor(elapsed / 60);
    var s = elapsed % 60;
    el.textContent = (m < 10 ? '0' + m : m) + ':' + (s < 10 ? '0' + s : s);
  }

  function updateButtons(state) {
    var btnA = document.getElementById('btn-point-a');
    var btnB = document.getElementById('btn-point-b');
    var btnUndo = document.getElementById('btn-undo');
    var nameA = document.getElementById('btn-name-a');
    var nameB = document.getElementById('btn-name-b');
    var undoCount = document.getElementById('undo-count');
    if (!btnA) return;

    var canScore = state.status === 'in_progress';
    btnA.disabled = !canScore;
    btnB.disabled = !canScore;
    btnUndo.disabled = historyLength === 0;

    nameA.textContent = state.teamA || 'Пара A';
    nameB.textContent = state.teamB || 'Пара B';
    undoCount.textContent = historyLength > 0 ? '(' + historyLength + ')' : '';
  }

  function renderServePicker(state) {
    var el = document.getElementById('serve-picker');
    if (!el) return;
    var ids = { A: state.playersA || [], B: state.playersB || [] };
    var any = ids.A.concat(ids.B).some(Boolean);
    el.classList.toggle('hidden', !any || state.status !== 'in_progress');
    if (!any) return;

    var serving = state.servingPlayer || { A: 0, B: 0 };
    var html = '<div class="serve-picker-title">Кто подаёт — нажмите на игрока</div><div class="serve-picker-grid">';
    ['A', 'B'].forEach(function (team) {
      for (var i = 0; i < 2; i++) {
        var p = Players.get(ids[team][i]);
        var active = state.server === team && (serving[team] || 0) === i;
        html += '<button type="button" class="serve-chip serve-chip-' + team.toLowerCase() + (active ? ' active' : '') + '" data-team="' + team + '" data-index="' + i + '">' +
          (p ? '<img src="' + p.photo + '" alt="">' : '<span class="serve-chip-empty"></span>') +
          '<span class="serve-chip-name">' + escHtml(p ? p.surname || 'Игрок' : 'Игрок ' + (i + 1)) + '</span>' +
          (active ? '<span class="serve-chip-ball" aria-label="Подаёт"></span>' : '') +
          '</button>';
      }
    });
    el.innerHTML = html + '</div>';
  }

  function playerSelect(id, value) {
    var groups = { m: 'Мужчины', f: 'Женщины' };
    var html = '<select class="form-select" id="' + id + '"><option value="">— не выбран —</option>';
    ['m', 'f'].forEach(function (g) {
      html += '<optgroup label="' + groups[g] + '">';
      Players.list.filter(function (p) { return p.gender === g; }).forEach(function (p) {
        html += '<option value="' + p.id + '"' + (p.id === value ? ' selected' : '') + '>' + escHtml(Players.optionLabel(p)) + '</option>';
      });
      html += '</optgroup>';
    });
    return html + '</select>';
  }

  function readPlayers() {
    function val(id) { var el = document.getElementById(id); return el && el.value ? el.value : null; }
    return {
      playersA: [val('set-pa1'), val('set-pa2')],
      playersB: [val('set-pb1'), val('set-pb2')]
    };
  }

  // Имя пары: вписанное вручную, иначе фамилии выбранных игроков.
  function teamNames(players) {
    var a = document.getElementById('set-team-a').value.trim();
    var b = document.getElementById('set-team-b').value.trim();
    return {
      teamA: a || Players.teamName(players.playersA) || 'Пара A',
      teamB: b || Players.teamName(players.playersB) || 'Пара B'
    };
  }

  // Вписанное вручную имя пары; если оно совпадает с фамилиями — поле пустое.
  function manualName(state, team) {
    var name = team === 'A' ? state.teamA : state.teamB;
    var auto = Players.teamName(team === 'A' ? state.playersA : state.playersB);
    if (!name || name === auto || name === 'Пара ' + team || name === 'Team ' + team) return '';
    return name;
  }

  // --- Матчи BAL из расписания финала ---
  // Переключатель «BAL / Любой турнир» запоминается для каждого корта, по умолчанию BAL.
  function tourMode() {
    try { return localStorage.getItem('tour-mode-' + currentCourtId) === 'any' ? 'any' : 'bal'; } catch (e) { return 'bal'; }
  }
  function setTourMode(mode) {
    try { localStorage.setItem('tour-mode-' + currentCourtId, mode); } catch (e) { /* ignore */ }
  }

  function normName(s) { return String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\./g, '').trim(); }

  // «Кортава Дм.» → игрок BAL с фамилией Кортава и именем на «Дм».
  function findBalPlayer(token) {
    var parts = String(token).trim().split(/\s+/);
    var sur = normName(parts[0]);
    var ini = parts[1] ? normName(parts[1]) : '';
    var pool = Players.list.filter(function (p) { return p.bal && normName(p.surname) === sur; });
    if (!pool.length) pool = Players.list.filter(function (p) { return normName(p.surname) === sur; });
    if (ini && pool.length > 1) {
      var byName = pool.filter(function (p) { return normName(p.name).indexOf(ini) === 0; });
      if (byName.length) pool = byName;
    }
    return pool.length ? pool[0].id : null;
  }

  function pairPlayers(pair) {
    var ids = String(pair || '').split('/').map(findBalPlayer);
    return [ids[0] || null, ids[1] || null];
  }

  function matchLabel(m, withCourt) {
    var head = (withCourt ? 'Корт ' + m.court + ' · ' : '') + m.start + ' · ' + m.id + ' · ' + m.round;
    if (!m.a || !m.b) return head + ' — ' + m.aSlot + ' – ' + m.bSlot + ' · пары ещё не известны';
    return (m.done ? '✓ ' : '') + head + ' — ' + m.a + ' – ' + m.b + (m.done ? ' (' + (m.score || 'сыгран') + ')' : '');
  }

  var balMatches = [];

  function fillBalSelect(state) {
    var sel = document.getElementById('set-bal-match');
    var hint = document.getElementById('bal-match-hint');
    if (!sel) return;
    var court = String(currentCourtId);
    balMatches.sort(function (x, y) { return x.start.localeCompare(y.start) || x.court - y.court; });
    var own = balMatches.filter(function (m) { return String(m.court) === court; });
    var other = balMatches.filter(function (m) { return String(m.court) !== court && m.a && m.b && !m.done; });
    var current = state.hub && state.hub.matchId;
    var next = own.filter(function (m) { return m.a && m.b && !m.done; })[0];
    var chosen = current || (next ? next.id : '');
    function opt(m, withCourt) {
      var known = m.a && m.b;
      return '<option value="' + escAttr(m.id) + '"' + (known ? '' : ' disabled') + (m.id === chosen ? ' selected' : '') + '>' + escHtml(matchLabel(m, withCourt)) + '</option>';
    }
    var html = '<option value="">— матч не выбран —</option>';
    html += '<optgroup label="Корт ' + court + '">' + own.map(function (m) { return opt(m, false); }).join('') + '</optgroup>';
    if (other.length) html += '<optgroup label="Другие корты">' + other.map(function (m) { return opt(m, true); }).join('') + '</optgroup>';
    sel.innerHTML = html;
    hint.textContent = own.length ? '' : 'На этом корте нет матчей BAL – выберите матч другого корта или «Любой турнир».';
    // Новый матч без игроков – сразу подставляем ближайший матч корта.
    var empty = !(state.playersA || []).concat(state.playersB || []).some(Boolean);
    if (!current && chosen && empty && state.status === 'waiting') applyBalMatch(chosen);
  }

  function applyBalMatch(id) {
    var m = balMatches.filter(function (x) { return x.id === id; })[0];
    if (!m || !m.a || !m.b) return;
    var a = pairPlayers(m.a), b = pairPlayers(m.b);
    [['set-pa1', a[0]], ['set-pa2', a[1]], ['set-pb1', b[0]], ['set-pb2', b[1]]].forEach(function (x) {
      var el = document.getElementById(x[0]);
      if (el) el.value = x[1] || '';
    });
    // Если кого-то нет в базе игроков, пишем имя пары из расписания.
    document.getElementById('set-team-a').value = a[0] && a[1] ? '' : m.a;
    document.getElementById('set-team-b').value = b[0] && b[1] ? '' : m.b;
  }

  function loadBalMatches(state) {
    var hint = document.getElementById('bal-match-hint');
    fetch('/api/bal-matches', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        balMatches = Array.isArray(d.matches) ? d.matches : [];
        if (!balMatches.length) throw new Error('empty');
        fillBalSelect(state);
      })
      .catch(function () {
        if (hint) hint.textContent = 'Не удалось загрузить расписание из хаба – выберите игроков вручную.';
        var sel = document.getElementById('set-bal-match');
        if (sel) sel.innerHTML = '<option value="">— расписание недоступно —</option>';
      });
  }

  function readHub() {
    if (tourMode() !== 'bal') return null;
    var sel = document.getElementById('set-bal-match');
    return sel && sel.value ? { matchId: sel.value } : null;
  }

  function openSettingsModal() {
    var modal = document.getElementById('settings-modal');
    if (!modal) return;

    var state = currentState || ScoreEngine.createMatch();
    var isWaiting = state.status === 'waiting';

    modal.innerHTML = [
      '<div class="modal">',
      '  <div class="modal-title">',
      '    <span>Матч</span>',
      '    <button class="modal-close" id="modal-close">&times;</button>',
      '  </div>',
      '  <div class="tour-switch" role="group" aria-label="Турнир">',
      '    <button type="button" class="tour-btn" data-mode="bal">BAL</button>',
      '    <button type="button" class="tour-btn" data-mode="any">Любой турнир</button>',
      '  </div>',
      '  <div class="form-group" id="bal-match-group">',
      '    <label class="form-label">Матч из расписания</label>',
      '    <select class="form-select" id="set-bal-match"><option value="">Загрузка расписания…</option></select>',
      '    <div class="form-hint" id="bal-match-hint"></div>',
      '  </div>',
      '  <fieldset class="team-fieldset">',
      '    <legend>Пара A</legend>',
      '    <div class="form-row">',
      '      <div class="form-group"><label class="form-label">Игрок 1</label>' + playerSelect('set-pa1', (state.playersA || [])[0]) + '</div>',
      '      <div class="form-group"><label class="form-label">Игрок 2</label>' + playerSelect('set-pa2', (state.playersA || [])[1]) + '</div>',
      '    </div>',
      '    <div class="form-group">',
      '      <label class="form-label">Название пары, если игроков нет в базе</label>',
      '      <input class="form-input" id="set-team-a" value="' + escAttr(manualName(state, 'A')) + '" placeholder="Подставится по фамилиям">',
      '    </div>',
      '  </fieldset>',
      '  <fieldset class="team-fieldset">',
      '    <legend>Пара B</legend>',
      '    <div class="form-row">',
      '      <div class="form-group"><label class="form-label">Игрок 1</label>' + playerSelect('set-pb1', (state.playersB || [])[0]) + '</div>',
      '      <div class="form-group"><label class="form-label">Игрок 2</label>' + playerSelect('set-pb2', (state.playersB || [])[1]) + '</div>',
      '    </div>',
      '    <div class="form-group">',
      '      <label class="form-label">Название пары, если игроков нет в базе</label>',
      '      <input class="form-input" id="set-team-b" value="' + escAttr(manualName(state, 'B')) + '" placeholder="Подставится по фамилиям">',
      '    </div>',
      '  </fieldset>',
      isWaiting ? [
        '  <div class="form-row">',
        '    <div class="form-group">',
        '      <label class="form-label">Формат</label>',
        '      <select class="form-select" id="set-format">',
        '        <option value="A"' + (state.format === 'A' ? ' selected' : '') + '>Классика, до 2 сетов</option>',
        '        <option value="B"' + (state.format === 'B' ? ' selected' : '') + '>3-й сет — супер-тай-брейк</option>',
        '        <option value="C"' + (state.format === 'C' ? ' selected' : '') + '>Сет до 9 геймов</option>',
        '        <option value="D"' + (state.format === 'D' ? ' selected' : '') + '>Один сет</option>',
        '      </select>',
        '    </div>',
        '    <div class="form-group">',
        '      <label class="form-label">При «ровно»</label>',
        '      <select class="form-select" id="set-deuce">',
        '        <option value="advantage"' + (state.config.deuceMode === 'advantage' ? ' selected' : '') + '>Больше-меньше</option>',
        '        <option value="golden"' + (state.config.deuceMode === 'golden' ? ' selected' : '') + '>Решающее очко</option>',
        '        <option value="star"' + (state.config.deuceMode === 'star' ? ' selected' : '') + '>Star Point</option>',
        '      </select>',
        '    </div>',
        '  </div>',
        '  <div class="form-group">',
        '    <label class="form-label">Первой подаёт</label>',
        '    <select class="form-select" id="set-server">',
        '      <option value="A"' + (state.server === 'A' ? ' selected' : '') + '>Пара A</option>',
        '      <option value="B"' + (state.server === 'B' ? ' selected' : '') + '>Пара B</option>',
        '    </select>',
        '  </div>'
      ].join('\n') : '',
      '  <div class="form-actions">',
      isWaiting
        ? '    <button class="btn btn-accent" id="btn-start-match">Начать матч</button>'
        : '    <button class="btn btn-accent" id="btn-save-settings">Сохранить</button>',
      '    <button class="btn btn-danger" id="btn-reset-match">Новый матч</button>',
      '  </div>',
      '</div>'
    ].join('\n');

    modal.classList.remove('hidden');

    function showMode(mode) {
      Array.prototype.forEach.call(modal.querySelectorAll('.tour-btn'), function (b) {
        b.classList.toggle('active', b.getAttribute('data-mode') === mode);
      });
      document.getElementById('bal-match-group').classList.toggle('hidden', mode !== 'bal');
    }
    Array.prototype.forEach.call(modal.querySelectorAll('.tour-btn'), function (b) {
      b.addEventListener('click', function () {
        var mode = b.getAttribute('data-mode');
        setTourMode(mode);
        showMode(mode);
      });
    });
    showMode(tourMode());
    document.getElementById('set-bal-match').addEventListener('change', function (e) { applyBalMatch(e.target.value); });
    loadBalMatches(state);

    document.getElementById('modal-close').addEventListener('click', closeModal);
    modal.addEventListener('click', function (e) {
      if (e.target === modal) closeModal();
    });

    if (isWaiting) {
      document.getElementById('btn-start-match').addEventListener('click', function () {
        var players = readPlayers();
        var names = teamNames(players);
        var format = document.getElementById('set-format').value;
        var deuce = document.getElementById('set-deuce').value;
        var server = document.getElementById('set-server').value;

        sendAction('UPDATE_SETTINGS', {
          teamA: names.teamA,
          teamB: names.teamB,
          playersA: players.playersA,
          playersB: players.playersB,
          servingPlayer: { A: 0, B: 0 },
          hub: readHub(),
          format: format,
          deuceMode: deuce,
          server: server
        });

        setTimeout(function () {
          sendAction('START_MATCH');
          closeModal();
        }, 100);
      });
    } else {
      document.getElementById('btn-save-settings').addEventListener('click', function () {
        var players = readPlayers();
        var names = teamNames(players);
        sendAction('UPDATE_SETTINGS', {
          teamA: names.teamA,
          teamB: names.teamB,
          playersA: players.playersA,
          playersB: players.playersB,
          hub: readHub()
        });
        closeModal();
      });
    }

    document.getElementById('btn-reset-match').addEventListener('click', function () {
      if (confirm('Начать новый матч? Счёт сбросится, игроки останутся.')) {
        sendAction('RESET_MATCH');
        closeModal();
      }
    });
  }

  function closeModal() {
    var modal = document.getElementById('settings-modal');
    if (modal) modal.classList.add('hidden');
  }

  // --- Sound ---
  function playSound(type) {
    if (!soundEnabled) return;
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'point') {
        osc.frequency.value = 880;
        gain.gain.value = 0.15;
        osc.start();
        osc.stop(audioCtx.currentTime + 0.08);
      } else if (type === 'game') {
        osc.frequency.value = 660;
        gain.gain.value = 0.2;
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);
      }
    } catch (e) { /* ignore audio errors */ }
  }

  function escHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function escAttr(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  }

  Controller.destroy = function (socket) {
    clearInterval(timerInterval);
    socket.off('state-update');
    socket.off('connect');
    socket.off('disconnect');
    closeModal();
  };

  root.Controller = Controller;
})(self);
