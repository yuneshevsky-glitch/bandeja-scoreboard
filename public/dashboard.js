/**
 * Bandeja Scoreboard — Dashboard View
 */
(function (root) {
  'use strict';

  var Dashboard = {};
  var courtsData = {};

  Dashboard.render = function (container, socket) {
    // Режим ВИП-зоны (#/vip): только счёт всех кортов, без кнопок – для ТВ у гостей.
    var vip = location.hash === '#/vip';
    container.innerHTML = [
      '<div class="dashboard' + (vip ? ' is-vip' : '') + '">',
      '  <div class="dashboard-header">',
      '    <h1 class="dashboard-title"><img src="brand/bal-sign.svg" alt="BAL"> Табло <span>кортов</span></h1>',
      vip ? qrBlock('vip-qrs-header') : '',
      '    <div class="dashboard-nav">',
      '      <label class="vip-toggle" title="Спрятать кнопки – для ТВ в ВИП-зоне">',
      '        <input type="checkbox" id="vip-toggle"' + (vip ? ' checked' : '') + '>',
      '        <span class="vip-track"><span class="vip-knob"></span></span>',
      '        <span class="vip-label">Без кнопок</span>',
      '      </label>',
      '      <a href="#/admin" class="btn btn-sm dashboard-admin">Админка</a>',
      '    </div>',
      '  </div>',
      '  <div class="courts-grid" id="courts-grid"></div>',
      '</div>'
    ].join('\n');

    document.getElementById('vip-toggle').addEventListener('change', function (e) {
      location.hash = e.target.checked ? '#/vip' : '#/';
    });

    socket.emit('get-all-courts');
    // После обрыва связи забираем актуальное состояние всех кортов.
    socket.on('connect', requestAll);
    function requestAll() { socket.emit('get-all-courts'); }
    Dashboard._requestAll = requestAll;

    socket.on('all-courts-update', function (data) {
      courtsData = data.courts;
      renderGrid();
    });

    socket.on('court-summary-update', function (data) {
      courtsData[data.courtId] = {
        matchState: data.matchState,
        historyLength: data.historyLength
      };
      renderGrid();
    });
  };

  function renderGrid() {
    var grid = document.getElementById('courts-grid');
    if (!grid) return;

    var html = '';
    for (var i = 1; i <= 10; i++) {
      var court = courtsData[i];
      var state = court ? court.matchState : null;
      html += renderCard(i, state);
    }
    // На экране в 4 колонки в третьем ряду два пустых места – туда крупные QR-коды.
    if (isVip()) html += '<div class="court-card vip-qr-card">' + qrItem(QR[0]) + '</div><div class="court-card vip-qr-card">' + qrItem(QR[1]) + '</div>';
    grid.innerHTML = html;
    if (isVip()) fitNames(grid);

    grid.querySelectorAll('.court-card').forEach(function (card) {
      var courtId = card.dataset.court;
      if (!card.querySelector('.btn-display')) return;
      card.querySelector('.btn-display').addEventListener('click', function (e) {
        e.stopPropagation();
        location.hash = '#/court/' + courtId + '/display';
      });
      card.querySelector('.btn-control').addEventListener('click', function (e) {
        e.stopPropagation();
        location.hash = '#/court/' + courtId + '/control';
      });
    });
  }

  function renderCard(courtId, state) {
    var status = state ? state.status : 'waiting';
    var teamA = state && state.teamA ? state.teamA : '---';
    var teamB = state && state.teamB ? state.teamB : '---';
    var display = state ? ScoreEngine.getDisplayScore(state) : null;

    var setsHtml = '';
    if (display && display.sets) {
      for (var s = 0; s < display.sets.length; s++) {
        setsHtml += '<span class="court-team-set">' + display.sets[s].gamesA + '</span>';
      }
      setsHtml += '<span class="court-team-point">' + (display.pointA || '0') + '</span>';
    }

    var setsHtmlB = '';
    if (display && display.sets) {
      for (var s = 0; s < display.sets.length; s++) {
        setsHtmlB += '<span class="court-team-set">' + display.sets[s].gamesB + '</span>';
      }
      setsHtmlB += '<span class="court-team-point">' + (display.pointB || '0') + '</span>';
    }

    var emptyA = (!state || !state.teamA) ? ' empty' : '';
    var emptyB = (!state || !state.teamB) ? ' empty' : '';

    return [
      '<div class="court-card status-' + status + '" data-court="' + courtId + '">',
      '  <div class="court-card-header">',
      '    <span class="court-number">Корт ' + courtId + '</span>',
      '    <span class="court-status ' + status + '">' + formatStatus(status) + '</span>',
      '  </div>',
      '  <div class="court-teams">',
      '    <div class="court-team-row">',
      '      <span class="court-team-name' + emptyA + '">' + teamHtml(teamA) + '</span>',
      '      <div class="court-team-sets">' + setsHtml + '</div>',
      '    </div>',
      '    <div class="court-team-row">',
      '      <span class="court-team-name' + emptyB + '">' + teamHtml(teamB) + '</span>',
      '      <div class="court-team-sets">' + setsHtmlB + '</div>',
      '    </div>',
      '  </div>',
      isVip() ? '' : [
        '  <div class="court-card-actions">',
        '    <button class="btn btn-sm btn-display">ТВ-экран</button>',
        '    <button class="btn btn-sm btn-accent btn-control">Пульт судьи</button>',
        '  </div>',
        '  <a class="court-stream-link" href="#/court/' + courtId + '/stream" title="Источник «Браузер» в OBS, 1920×1080">Счёт для трансляции (OBS) ↗</a>'
      ].join('\n'),
      '</div>'
    ].join('\n');
  }

  function isVip() { return location.hash === '#/vip'; }

  // QR-коды трансляций для гостей ВИП-зоны.
  var QR = [
    { img: 'img/qr-vk-video.svg', title: 'Видеотрансляция', sub: 'VK Видео' },
    { img: 'img/qr-telegram.svg', title: 'Текстовая трансляция', sub: 'Телеграм-канал' }
  ];

  function qrItem(q) {
    return '<div class="vip-qr"><img src="' + q.img + '" alt="QR-код: ' + q.title + '">' +
      '<div class="vip-qr-text"><div class="vip-qr-title">' + q.title + '</div><div class="vip-qr-sub">' + q.sub + '</div></div></div>';
  }

  function qrBlock(cls) {
    return '<div class="vip-qrs ' + cls + '">' + QR.map(qrItem).join('') + '</div>';
  }

  // ВИП-режим: длинная фамилия уменьшается, пока не поместится в карточку целиком.
  function fitNames(grid) {
    grid.querySelectorAll('.court-player').forEach(function (el) {
      el.style.fontSize = '';
      var size = parseFloat(getComputedStyle(el).fontSize);
      var min = size * 0.5;
      while (el.scrollWidth > el.clientWidth + 1 && size > min) {
        size *= 0.94;
        el.style.fontSize = size + 'px';
      }
    });
  }

  var fitTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(function () {
      var grid = document.getElementById('courts-grid');
      if (grid && isVip()) fitNames(grid);
    }, 150);
  });

  // В ВИП-режиме каждый игрок пары – на своей строке, чтобы фамилии не обрезались.
  function teamHtml(name) {
    if (!isVip()) return escHtml(name);
    return String(name).split('/').map(function (p) {
      return '<span class="court-player">' + escHtml(p.trim()) + '</span>';
    }).join('');
  }

  function formatStatus(s) {
    if (s === 'in_progress') return 'Идёт';
    if (s === 'finished') return 'Завершён';
    return 'Ожидание';
  }

  function escHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  Dashboard.destroy = function (socket) {
    socket.off('all-courts-update');
    socket.off('court-summary-update');
    if (Dashboard._requestAll) socket.off('connect', Dashboard._requestAll);
  };

  root.Dashboard = Dashboard;
})(self);
