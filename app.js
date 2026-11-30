(function () {
  'use strict';

  var KEY = 'ledger.v1';
  var COLORS = ['#0f766e', '#2563eb', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d', '#dc2626', '#4f46e5', '#ca8a04', '#059669', '#6b7280'];
  var $ = function (id) { return document.getElementById(id); };

  // ---------- 저장소 ----------
  function blank() {
    return { entries: {}, pending: {}, rules: [], rulesDirty: false, settings: { url: '', token: '' }, lastSync: 0 };
  }
  var store = (function () {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.entries) return Object.assign(blank(), s);
    } catch (e) { /* 비공개 모드 등 */ }
    return blank();
  })();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* 무시 */ } }

  // ---------- 유틸 ----------
  var won = function (n) { return Math.round(n).toLocaleString('ko-KR'); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var monthKey = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  var newId = function () { return 'm-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); };
  var allCats = LEDGER_CATEGORIES.expense.concat(LEDGER_CATEGORIES.income);
  function catColor(c) { var i = allCats.indexOf(c); return COLORS[(i < 0 ? 11 : i) % COLORS.length]; }

  var toastTimer;
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function liveEntries() {
    return Object.keys(store.entries).map(function (k) { return store.entries[k]; }).filter(function (e) { return e && !e.deleted; });
  }

  // ---------- 화면 ----------
  var cur = new Date(); cur.setDate(1);
  var tab = 'list';

  function render() {
    var mk = monthKey(cur);
    $('monthLabel').textContent = cur.getFullYear() + '년 ' + (cur.getMonth() + 1) + '월';
    var items = liveEntries().filter(function (e) { return String(e.date).slice(0, 7) === mk; })
      .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });

    var exp = 0, inc = 0;
    items.forEach(function (e) { if (e.type === 'income') inc += e.amount; else exp += e.amount; });
    $('sumExpense').textContent = won(exp);
    $('sumIncome').textContent = won(inc);
    $('sumNet').textContent = (inc - exp >= 0 ? '+' : '') + won(inc - exp);

    renderList(items);
    renderStats(items, exp);
    renderRules();
    renderSyncState();
  }

  function renderList(items) {
    if (!items.length) {
      $('list').innerHTML = '<p class="empty">이번 달 내역이 없어요.<br>+ 버튼이나 결제 문자로 추가해 보세요.</p>';
      return;
    }
    var days = {}, order = [];
    items.forEach(function (e) {
      var d = e.date.slice(0, 10);
      if (!days[d]) { days[d] = []; order.push(d); }
      days[d].push(e);
    });
    var wd = ['일', '월', '화', '수', '목', '금', '토'];
    $('list').innerHTML = order.map(function (d) {
      var dt = new Date(d + 'T00:00');
      var daySum = days[d].reduce(function (s, e) { return s + (e.type === 'income' ? e.amount : -e.amount); }, 0);
      return '<div class="day"><div class="day-head"><span>' + (dt.getMonth() + 1) + '월 ' + dt.getDate() + '일 (' + wd[dt.getDay()] + ')</span>' +
        '<span>' + (daySum >= 0 ? '+' : '') + won(daySum) + '</span></div><div class="day-list">' +
        days[d].map(function (e) {
          var sub = [e.date.slice(11, 16), e.category, e.account, e.memo].filter(Boolean).join(' · ');
          return '<div class="item" data-id="' + esc(e.id) + '">' +
            '<div class="badge" style="background:' + catColor(e.category) + '">' + esc((e.category || '기')[0]) + '</div>' +
            '<div class="mid"><div class="name">' + esc(e.merchant || e.category || '내역') + '</div><div class="sub">' + esc(sub) + '</div></div>' +
            '<div class="amt ' + (e.type === 'income' ? 'pos' : '') + '">' + (e.type === 'income' ? '+' : '-') + won(e.amount) + '</div></div>';
        }).join('') + '</div></div>';
    }).join('');
  }

  function bars(rows, total) {
    if (!rows.length) return '<p class="empty">데이터가 없어요</p>';
    var max = rows[0][1] || 1;
    return rows.map(function (r) {
      var pct = total ? Math.round(r[1] / total * 100) : 0;
      return '<div class="bar"><div class="lbl"><span>' + esc(r[0]) + '</span><span>' + won(r[1]) + '원' + (total ? ' · ' + pct + '%' : '') + '</span></div>' +
        '<div class="track"><div class="fill" style="width:' + (r[1] / max * 100) + '%;background:' + (r[2] || catColor(r[0])) + '"></div></div></div>';
    }).join('');
  }

  function renderStats(items, exp) {
    var byCat = {}, byM = {};
    items.forEach(function (e) {
      if (e.type !== 'expense') return;
      byCat[e.category || '기타'] = (byCat[e.category || '기타'] || 0) + e.amount;
      var m = e.merchant || '(내용 없음)';
      byM[m] = (byM[m] || 0) + e.amount;
    });
    var sortDesc = function (o) { return Object.keys(o).map(function (k) { return [k, o[k]]; }).sort(function (a, b) { return b[1] - a[1]; }); };
    $('catBars').innerHTML = bars(sortDesc(byCat), exp);
    $('topMerchants').innerHTML = bars(sortDesc(byM).slice(0, 8).map(function (r) { return [r[0], r[1], 'var(--accent)']; }), 0);
  }

  function renderRules() {
    $('rules').innerHTML = store.rules.length ? store.rules.map(function (r, i) {
      return '<li><span>' + esc(r.keyword) + ' → <b>' + esc(r.category) + '</b></span><button data-rule="' + i + '" aria-label="규칙 삭제">×</button></li>';
    }).join('') : '<li class="none">아직 규칙이 없어요</li>';
  }

  function renderSyncState(state, text) {
    var configured = store.settings.url && store.settings.token;
    var dot = $('syncDot');
    dot.className = 'dot' + (state ? ' ' + state : (configured && store.lastSync ? ' ok' : ''));
    var pending = Object.keys(store.pending).length;
    $('syncText').textContent = text || (configured ? (pending ? '대기 ' + pending : '동기화') : '로컬');
    $('lastSync').textContent = store.lastSync ? '마지막 동기화: ' + new Date(store.lastSync).toLocaleString('ko-KR') : '';
  }

  // ---------- 서버 동기화 ----------
  function api(action, payload) {
    var body = Object.assign({ token: store.settings.token, action: action }, payload || {});
    return fetch(store.settings.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // CORS 사전요청 없이 Apps Script로 전송
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r.ok) throw new Error(r.error === 'unauthorized' ? '토큰이 맞지 않아요' : (r.error || '서버 오류'));
      return r;
    });
  }

  var syncing = false;
  function sync(manual) {
    if (!store.settings.url || !store.settings.token) { if (manual) toast('설정에서 서버를 연결하면 동기화돼요'); return Promise.resolve(); }
    if (syncing || !navigator.onLine) return Promise.resolve();
    syncing = true;
    renderSyncState('busy', '동기화 중');
    var sent = {};
    Object.keys(store.pending).forEach(function (id) { if (store.entries[id]) sent[id] = store.entries[id].updatedAt; });
    var ids = Object.keys(sent);
    return Promise.resolve()
      .then(function () { return ids.length ? api('upsert', { entries: ids.map(function (id) { return store.entries[id]; }) }) : null; })
      .then(function () {
        ids.forEach(function (id) { if (store.entries[id] && store.entries[id].updatedAt === sent[id]) delete store.pending[id]; });
        if (!store.rulesDirty) return null;
        var snapshot = JSON.stringify(store.rules);
        return api('rules', { rules: store.rules }).then(function () { if (JSON.stringify(store.rules) === snapshot) store.rulesDirty = false; });
      })
      .then(function () { return api('list'); })
      .then(function (r) {
        var next = {};
        (r.entries || []).forEach(function (e) { next[e.id] = e; });
        Object.keys(store.pending).forEach(function (id) { if (store.entries[id]) next[id] = store.entries[id]; });
        var before = Object.keys(store.entries).length;
        store.entries = next;
        if (!store.rulesDirty) store.rules = r.rules || [];
        store.lastSync = Date.now();
        save();
        syncing = false;
        render();
        var added = Object.keys(next).length - before;
        if (manual) toast(added > 0 ? added + '건 새로 받아왔어요' : '최신 상태예요');
      })
      .catch(function (err) {
        syncing = false;
        save();
        renderSyncState('err', '실패');
        if (manual) toast('동기화 실패: ' + (err.message || err));
      });
  }

  var syncTimer;
  function syncSoon() { clearTimeout(syncTimer); syncTimer = setTimeout(sync, 800); }

  function putEntry(e) {
    e.updatedAt = Date.now();
    store.entries[e.id] = e;
    store.pending[e.id] = true;
    save();
    render();
    syncSoon();
  }

  function setRule(keyword, category) {
    keyword = keyword.trim();
    if (!keyword) return;
    store.rules = store.rules.filter(function (r) { return r.keyword !== keyword; });
    store.rules.push({ keyword: keyword, category: category });
    store.rulesDirty = true;
    save();
  }

  // ---------- 입력 창 ----------
  var editing = null;
  var dlg = $('editor');

  function fillCategories(type, selected) {
    var list = LEDGER_CATEGORIES[type];
    $('fCategory').innerHTML = list.map(function (c) { return '<option' + (c === selected ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    if (selected && list.indexOf(selected) < 0) $('fCategory').value = list[list.length - 1];
  }
  function getType() { return document.querySelector('input[name="type"]:checked').value; }
  function setType(t) { document.querySelector('input[name="type"][value="' + t + '"]').checked = true; }

  function fillForm(e) {
    setType(e.type || 'expense');
    fillCategories(e.type || 'expense', e.category);
    $('fAmount').value = e.amount ? won(e.amount) : '';
    $('fDate').value = (e.date || '').replace(' ', 'T');
    $('fMerchant').value = e.merchant || '';
    $('fAccount').value = e.account || '';
    $('fMemo').value = e.memo || '';
    $('fRaw').textContent = e.raw || '';
    $('rawBox').hidden = !e.raw;
  }

  function openEditor(entry) {
    editing = entry ? Object.assign({}, entry) : null;
    $('editTitle').textContent = entry ? '내역 수정' : '내역 추가';
    $('deleteBtn').hidden = !entry;
    $('pasteBox').hidden = !!entry;
    $('pasteBox').open = false;
    $('pasteText').value = '';
    var accounts = {};
    liveEntries().forEach(function (e) { if (e.account) accounts[e.account] = 1; });
    $('accounts').innerHTML = Object.keys(accounts).map(function (a) { return '<option value="' + esc(a) + '">'; }).join('');
    fillForm(entry || { type: 'expense', category: '식비', date: ledgerFormatDate(new Date()) });
    dlg.showModal();
  }

  function parsePaste() {
    var r = parseLedgerSms($('pasteText').value, new Date(), store.rules);
    if (!r) { toast('결제·입출금 문자를 찾지 못했어요'); return; }
    editing = { id: null, source: 'sms', raw: r.raw };
    fillForm(r);
    $('rawBox').hidden = true;
    $('pasteBox').open = false;
    toast(won(r.amount) + '원 · ' + (r.merchant || '내용 없음'));
  }

  $('editForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var amount = parseInt($('fAmount').value.replace(/[^\d]/g, ''), 10) || 0;
    if (!amount) { toast('금액을 입력하세요'); return; }
    var isNew = !editing || !editing.id;
    var prev = isNew ? null : store.entries[editing.id];
    var e = Object.assign({}, editing || {}, {
      id: isNew ? newId() : editing.id,
      type: getType(),
      amount: amount,
      date: ($('fDate').value || '').replace('T', ' ').slice(0, 16) || ledgerFormatDate(new Date()),
      merchant: $('fMerchant').value.trim(),
      category: $('fCategory').value,
      account: $('fAccount').value.trim(),
      memo: $('fMemo').value.trim(),
      source: (editing && editing.source) || 'manual',
      raw: (editing && editing.raw) || '',
      deleted: false
    });
    if (isNew) {
      var key = ledgerDupKey(e);
      var dup = liveEntries().some(function (x) { return ledgerDupKey(x) === key; });
      if (dup && !confirm('같은 시간·금액의 내역이 이미 있어요. 그래도 추가할까요?')) return;
    }
    if (prev && prev.category !== e.category && e.merchant) {
      setRule(e.merchant, e.category);
      toast('앞으로 "' + e.merchant + '"은(는) ' + e.category + '(으)로 분류돼요');
    }
    dlg.close();
    putEntry(e);
  });

  $('deleteBtn').addEventListener('click', function () {
    if (!editing || !confirm('이 내역을 삭제할까요?')) return;
    var e = Object.assign({}, store.entries[editing.id], { deleted: true });
    dlg.close();
    putEntry(e);
    toast('삭제했어요');
  });
  $('cancelBtn').addEventListener('click', function () { dlg.close(); });
  $('parseBtn').addEventListener('click', parsePaste);
  $('pasteClip').addEventListener('click', function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) { toast('이 브라우저는 클립보드 읽기를 지원하지 않아요'); return; }
    navigator.clipboard.readText().then(function (t) { $('pasteText').value = t; parsePaste(); })
      .catch(function () { toast('클립보드 권한이 필요해요'); });
  });
  document.querySelectorAll('input[name="type"]').forEach(function (r) {
    r.addEventListener('change', function () { fillCategories(getType(), $('fCategory').value); });
  });
  $('fAmount').addEventListener('input', function () {
    var n = parseInt(this.value.replace(/[^\d]/g, ''), 10);
    this.value = n ? won(n) : '';
  });

  // ---------- 기타 이벤트 ----------
  $('list').addEventListener('click', function (ev) {
    var item = ev.target.closest('.item');
    if (item) openEditor(store.entries[item.getAttribute('data-id')]);
  });
  $('addBtn').addEventListener('click', function () { openEditor(null); });
  $('prevMonth').addEventListener('click', function () { cur.setMonth(cur.getMonth() - 1); render(); });
  $('nextMonth').addEventListener('click', function () { cur.setMonth(cur.getMonth() + 1); render(); });
  $('syncBtn').addEventListener('click', function () { sync(true); });

  document.querySelectorAll('.tabs button').forEach(function (b) {
    b.addEventListener('click', function () {
      tab = b.getAttribute('data-tab');
      document.querySelectorAll('.tabs button').forEach(function (x) { x.classList.toggle('active', x === b); });
      document.querySelectorAll('.tab').forEach(function (s) { s.classList.toggle('active', s.id === 'tab-' + tab); });
      $('addBtn').hidden = tab === 'settings';
    });
  });

  $('setUrl').value = store.settings.url;
  $('setToken').value = store.settings.token;
  $('saveSettings').addEventListener('click', function () {
    var url = $('setUrl').value.trim();
    if (url && !/^https:\/\/script\.google(usercontent)?\.com\//.test(url)) { toast('Apps Script 웹 앱 URL(https://script.google.com/…)을 넣어주세요'); return; }
    store.settings = { url: url, token: $('setToken').value.trim() };
    save();
    if (url) sync(true); else { toast('로컬 모드로 저장했어요'); render(); }
  });

  $('rules').addEventListener('click', function (ev) {
    var i = ev.target.getAttribute('data-rule');
    if (i === null) return;
    store.rules.splice(+i, 1);
    store.rulesDirty = true;
    save();
    render();
    syncSoon();
  });

  function download(name, text, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type }));
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }
  $('exportCsv').addEventListener('click', function () {
    var cols = ['date', 'type', 'amount', 'merchant', 'category', 'account', 'memo'];
    var q = function (v) { v = String(v == null ? '' : v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    var rows = liveEntries().sort(function (a, b) { return a.date < b.date ? -1 : 1; })
      .map(function (e) { return cols.map(function (c) { return q(c === 'type' ? (e.type === 'income' ? '수입' : '지출') : e[c]); }).join(','); });
    download('가계부.csv', '﻿날짜,구분,금액,내용,카테고리,결제수단,메모\n' + rows.join('\n'), 'text/csv');
  });
  $('exportJson').addEventListener('click', function () {
    download('가계부-백업.json', JSON.stringify({ entries: store.entries, rules: store.rules }), 'application/json');
  });
  $('importJson').addEventListener('change', function () {
    var f = this.files[0];
    if (!f) return;
    f.text().then(function (t) {
      var d = JSON.parse(t);
      var n = 0;
      Object.keys(d.entries || {}).forEach(function (id) {
        var e = d.entries[id];
        if (!e || !e.id) return;
        store.entries[e.id] = e; store.pending[e.id] = true; n++;
      });
      if (Array.isArray(d.rules)) { store.rules = d.rules; store.rulesDirty = true; }
      save(); render(); syncSoon();
      toast(n + '건 복원했어요');
    }).catch(function () { toast('백업 파일을 읽지 못했어요'); });
    this.value = '';
  });

  // ---------- PWA ----------
  var installEvt = null;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvt = e;
    $('installBtn').hidden = false;
  });
  $('installBtn').addEventListener('click', function () {
    if (!installEvt) return;
    installEvt.prompt();
    installEvt = null;
    $('installBtn').hidden = true;
  });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }

  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') sync(); });
  window.addEventListener('online', function () { sync(); });

  render();
  sync();
})();
