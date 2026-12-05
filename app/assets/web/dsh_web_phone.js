// DSH Web on a touch screen: behaviour that CSS alone can't give the drawer
// layout in dsh_web_phone.css. Injected by dsh-app's WebView page after every
// load; idempotent. Exposes window.__dshApp for the app's own buttons.
//
// The drawer is the app's, not the official sidebar's toggle: the official
// sidebar stays expanded underneath and the drawer only slides
// (html[data-dsh-app-layout="drawer"] + the app's data-dsh-app-drawer on the
// frame). Toggling the official one swaps the icon rail for the full sidebar
// — every conversation row mounted, styled and laid out in the frame the
// drawer starts to move, then the grid's column animating under it — which
// is what made opening and closing the drawer stutter. Kept expanded, opening
// is one transform on the compositor.
(function () {
  if (window.__dshApp) return;
  // Install the display default only here, before the page's styles. Declaring
  // it first in the appended phone CSS would give it a later layer position.
  var defaults = document.createElement('style');
  defaults.id = 'dsh-app-phone-layers';
  defaults.textContent = '@layer dsh-app-touch-defaults { @media (pointer: coarse) { ' +
    ':where(:root[data-dsh-app-layout] [data-slot="main"] :is(a, span)[role="button"]:not([hidden], [hidden] *, [data-dsh-adapt="off"], [data-dsh-adapt="off"] *)) ' +
    '{ display: inline-block; } } }';
  document.head.insertBefore(defaults, document.head.firstChild);
  var OPEN = 'data-dsh-app-drawer';

  // The app picks the layout from the frame width (web_view_page.dart) and
  // keeps it current through rotations and resizes. Below 768px DSH 0.2.2 on
  // has a drawer of its own and ties `inert` on the page and the sidebar to its
  // state, so nothing can slide over it: the app's buttons drive that one.
  function drawer() {
    if (document.documentElement.getAttribute('data-dsh-app-layout') !== 'drawer') return false;
    var f = frame();
    return !f || !f.hasAttribute('data-sidebar-drawer');
  }

  function frame() {
    return document.querySelector('[data-slot="root"] > [class*="_frame"]');
  }
  // The official sidebar: expanded, or folded into its icon rail.
  function expanded() {
    var f = frame();
    return !!f && !f.hasAttribute('data-sidebar-collapsed');
  }
  // A right panel (files, terminal…) shares the row: the official layout
  // folds the sidebar for it, and so does the drawer once it closes.
  function rightPanel() {
    var f = frame();
    return !!f && !f.hasAttribute('data-rightbar-collapsed');
  }
  // The toggle inside the sidebar is inert/hidden when collapsed under DSH 0.2.2's
  // official drawer (< 768px): open via the active [data-sidebar-opener] and
  // close via [data-sidebar-toggle] or [data-sidebar-mask].
  function toggleButton(open) {
    var f = frame();
    if (f && f.hasAttribute('data-sidebar-drawer')) {
      if (open) {
        return (
          document.querySelector('[data-sidebar-opener]') ||
          document.querySelector('[data-slot="sidebar"] [class*="_logoRow"] button[class*="_iconButton"]')
        );
      }
      return (
        document.querySelector('[data-sidebar-toggle]') ||
        document.querySelector('[data-slot="sidebar"] [class*="_logoRow"] button[class*="_iconButton"]') ||
        document.querySelector('[data-sidebar-mask]')
      );
    }
    return (
      document.querySelector('[data-sidebar-toggle]') ||
      document.querySelector('[data-slot="sidebar"] [class*="_logoRow"] button[class*="_iconButton"]')
    );
  }
  var toggling = false;
  function setExpanded(open) {
    if (expanded() === open) return;
    var b = toggleButton(open);
    if (!b) return;
    toggling = true;
    try {
      b.click();
    } finally {
      toggling = false;
    }
  }

  function sidebarOpen() {
    if (!drawer()) return expanded();
    var f = frame();
    return !!f && f.hasAttribute(OPEN);
  }
  function setSidebar(open) {
    // The official drawer / desktop layout: its own sidebar & toggle.
    if (!drawer()) {
      resetOutsideTouch();
      var f0 = frame();
      if (f0) f0.removeAttribute(OPEN);
      return setExpanded(open);
    }
    var f = frame();
    if (!f || f.hasAttribute(OPEN) === open) return;
    if (open) {
      // Folded for a right panel, or not yet expanded: expand first (the
      // one time the rows mount), then slide.
      setExpanded(true);
      f.setAttribute(OPEN, '');
    } else {
      resetOutsideTouch();
      f.removeAttribute(OPEN);
      // Folded behind the slide, where it can't be seen.
      if (rightPanel()) setTimeout(function () { if (!sidebarOpen()) setExpanded(false); }, 360);
    }
  }

  // Ready for the drawer: the official sidebar expanded underneath (unless a
  // right panel needs its track), the drawer closed. Again whenever the
  // layout changes (rotation, a resize across the official breakpoint, which
  // folds the sidebar again).
  var settleTimer = 0;
  function settle(tries) {
    clearTimeout(settleTimer);
    if (!drawer()) return;
    var f = frame();
    if (!f || !toggleButton(false)) {
      if (tries > 0) settleTimer = setTimeout(function () { settle(tries - 1); }, 200);
      return;
    }
    if (!f.hasAttribute(OPEN)) setExpanded(!rightPanel());
  }
  settle(50);

  // The official toggle inside the open drawer closes the drawer: folding
  // the sidebar into its rail would only show the rail in the drawer.
  document.addEventListener(
    'click',
    function (e) {
      if (toggling || !drawer() || !e.target || !e.target.closest) return;
      var b = e.target.closest('[data-slot="sidebar"] [class*="_logoRow"] button[class*="_iconButton"]');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      setSidebar(!sidebarOpen());
    },
    true
  );

  // A touch beside the open drawer closes it when it lifts and goes no
  // further (the page under the scrim must not react; a drag on the scrim
  // doesn't scroll it either, as on a native drawer). Judged by position,
  // not by event target: on Android a tap on the scrim doesn't reliably
  // target it.
  var pending = false;
  var swallowClick = false;
  var swallowTimer = 0;
  function resetOutsideTouch() {
    pending = false;
    swallowClick = false;
    clearTimeout(swallowTimer);
    swallowTimer = 0;
  }
  function outsideDrawer(e) {
    if (!drawer() || !sidebarOpen()) return false;
    var f = frame();
    if (!f) return false;
    var side = f.querySelector('[class*="_sidebarCol"]');
    if (!side || e.clientX <= side.getBoundingClientRect().right) return false;
    // On the scrim (the drawer's column) or what lies under it; a menu or a
    // dialog over the scrim (a row's more menu reaches past the drawer's
    // edge) isn't outside.
    var t = e.target;
    return t === side || (f.contains(t) && !side.contains(t));
  }
  document.addEventListener(
    'pointerdown',
    function (e) {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (!outsideDrawer(e)) return;
      e.preventDefault();
      e.stopPropagation();
      pending = true;
    },
    true
  );
  function lifted(e) {
    if (!pending) return;
    pending = false;
    e.stopPropagation();
    // The click that follows the lift goes nowhere either.
    swallowClick = true;
    clearTimeout(swallowTimer);
    swallowTimer = setTimeout(resetOutsideTouch, 400);
    setSidebar(false);
  }
  document.addEventListener('pointerup', lifted, true);
  document.addEventListener('pointercancel', resetOutsideTouch, true);
  window.addEventListener('blur', resetOutsideTouch);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) resetOutsideTouch();
  });
  ['mousedown', 'mouseup', 'touchend'].forEach(function (type) {
    document.addEventListener(
      type,
      function (e) {
        if (pending || swallowClick) e.stopPropagation();
      },
      true
    );
  });
  document.addEventListener(
    'click',
    function (e) {
      // The app's own click on the official toggle.
      if (toggling) return;
      if (swallowClick) {
        resetOutsideTouch();
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (document.documentElement.getAttribute('data-dsh-app-layout') !== 'drawer' || !sidebarOpen()) return;
      // Picking a destination closes the drawer; menus and row actions don't.
      var f = frame();
      var side = f && f.querySelector('[class*="_sidebarCol"]');
      if (!side || !side.contains(e.target) || !e.target.closest) return;
      if (e.target.closest('[class*="_rowActions"], [aria-haspopup], [aria-expanded]')) return;
      var dest = e.target.closest(
        '[role="treeitem"][class*="_sessionRow"], button[class*="_newSession"], button[class*="_brand"], button[class*="_panelRow"]'
      );
      if (dest) setTimeout(function () { if (sidebarOpen()) setSidebar(false); }, 80);
    },
    true
  );

  // The app offsets <body> under its floating bar; <html> shows above it, so
  // keep it the page colour (light/dark switches included). The layout the
  // app sets on <html> readies the drawer.
  function syncBackground() {
    // A load can finish before <body> exists (the injection then ran without
    // it and must not stop here: window.__dshApp below marks it done).
    if (!document.body) return;
    var bg = getComputedStyle(document.body).backgroundColor;
    if (bg && bg !== 'rgba(0, 0, 0, 0)' && document.documentElement.style.backgroundColor !== bg) {
      document.documentElement.style.backgroundColor = bg;
    }
  }
  syncBackground();
  var layout = document.documentElement.getAttribute('data-dsh-app-layout');
  var observedFrame = null;
  var hadOfficialDrawer = false;
  var frameObserver = new MutationObserver(function () {
    var f = frame();
    if (!f) return;
    var official = f.hasAttribute('data-sidebar-drawer');
    if (official) {
      f.removeAttribute(OPEN);
      resetOutsideTouch();
    } else if (hadOfficialDrawer && document.documentElement.getAttribute('data-dsh-app-layout') === 'drawer') {
      settleTimer = setTimeout(function () { settle(10); }, 50);
    }
    hadOfficialDrawer = official;
  });
  function watchFrame() {
    var f = frame();
    if (!f || f === observedFrame) return;
    frameObserver.disconnect();
    observedFrame = f;
    hadOfficialDrawer = f.hasAttribute('data-sidebar-drawer');
    frameObserver.observe(f, {
      attributes: true,
      attributeFilter: ['data-sidebar-drawer', 'data-sidebar-collapsed'],
    });
  }
  watchFrame();
  new MutationObserver(function () {
    syncBackground();
    watchFrame();
    var now = document.documentElement.getAttribute('data-dsh-app-layout');
    if (now === layout) return;
    layout = now;
    resetOutsideTouch();
    // Leaving the drawer layout: nothing of the app's stays on the frame.
    if (now !== 'drawer') {
      var f = frame();
      if (f) f.removeAttribute(OPEN);
    }
    // After the official layout has measured the new width.
    settleTimer = setTimeout(function () { settle(10); }, 300);
    if (now !== 'drawer') closeTuneSheet();
    scheduleComposerSync();
  }).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'data-color-scheme', 'data-dsh-app-layout'],
  });
  var watch = { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-scheme'] };
  function watchBody() {
    syncBackground();
    new MutationObserver(syncBackground).observe(document.body, watch);
  }
  if (document.body) watchBody();
  else document.addEventListener('DOMContentLoaded', watchBody);
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () {
    setTimeout(syncBackground, 50);
  });

  // ── Mobile composer toolbar ([Model] [Tune] [+] [Mic] [Send]) ───────────
  var SLIDERS_SVG = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M3 5h14M3 10h14M3 15h14"/>' +
    '<circle cx="7" cy="5" r="2" fill="var(--dsw-specific-input-major, #202124)"/>' +
    '<circle cx="13" cy="10" r="2" fill="var(--dsw-specific-input-major, #202124)"/>' +
    '<circle cx="8" cy="15" r="2" fill="var(--dsw-specific-input-major, #202124)"/>' +
    '</svg>';
  var MIC_SVG = '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<rect x="7" y="2.5" width="6" height="10" rx="3"/>' +
    '<path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5M7.5 17.5h5"/>' +
    '</svg>';

  var modelDrillIntent = 'model';
  var modelDrillUntil = 0;
  var toastTimer = 0;

  function showToast(msg) {
    if (!document.body) return;
    var el = document.getElementById('dshg-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'dshg-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }, 2400);
  }

  function closeTuneSheet() {
    var sheet = document.getElementById('dshg-tune-sheet');
    if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
  }

  function findRow(fromEl) {
    if (fromEl && fromEl.closest) {
      var card = fromEl.closest('[data-composer-card="true"]');
      if (card) return card.querySelector('[class*="_row"]');
    }
    return document.querySelector('[data-composer-card="true"] > [class*="_row"]');
  }

  var activeModelRow = null;

  function triggerModelDrill(mode, row) {
    var scope = row || document;
    var btn = scope.querySelector('[data-slot="conversation.input.model"] button[aria-haspopup="menu"]');
    if (!btn) {
      showToast('当前会话不可切换模型');
      return;
    }
    activeModelRow = row || findRow(btn);
    modelDrillIntent = mode;
    modelDrillUntil = Date.now() + 900;
    btn.click();
  }

  function handleOpenedModelMenu(menu) {
    if (!menu || menu.getAttribute('role') !== 'menu') return;
    if (Date.now() > modelDrillUntil) return;
    var items = menu.querySelectorAll('button[role="menuitem"]');
    var radios = menu.querySelectorAll('[role="menuitemradio"]');
    if (radios.length > 0 || items.length === 0 || items.length > 2) return;
    var intent = modelDrillIntent;
    var scope = activeModelRow || document;
    modelDrillUntil = 0;
    activeModelRow = null;
    if (intent === 'effort') {
      if (items.length >= 2) {
        items[1].click();
      } else {
        var btn = scope.querySelector('[data-slot="conversation.input.model"] button[aria-haspopup="menu"]');
        if (btn) btn.click();
        showToast('当前模型不支持调整推理深度');
      }
    } else if (intent === 'model') {
      items[0].click();
    }
  }

  function openTuneSheet(anchorBtn) {
    if (document.getElementById('dshg-tune-sheet')) {
      closeTuneSheet();
      return;
    }
    if (!document.body) return;
    var row = findRow(anchorBtn);
    var sheet = document.createElement('div');
    sheet.id = 'dshg-tune-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', '思考与权限');
    if (anchorBtn && anchorBtn.getBoundingClientRect) {
      var rect = anchorBtn.getBoundingClientRect();
      if (rect.height > 0 && window.innerHeight > rect.top) {
        sheet.style.bottom = Math.max(66, Math.round(window.innerHeight - rect.top + 8)) + 'px';
      }
    }

    var title = document.createElement('div');
    title.className = 'dshg-sheet-title';
    title.textContent = '思考 · 权限';
    sheet.appendChild(title);

    function addRow(label, valueText, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'dshg-sheet-row';
      var left = document.createElement('span');
      left.textContent = label;
      var right = document.createElement('span');
      right.className = 'dshg-sheet-val';
      right.textContent = (valueText || '默认') + ' ›';
      b.appendChild(left);
      b.appendChild(right);
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        closeTuneSheet();
        onClick();
      });
      sheet.appendChild(b);
    }

    var effortEl = row && row.querySelector('[data-slot="conversation.input.model"] [class*="_triggerEffort"]');
    var effortVal = effortEl ? effortEl.textContent.trim() : '默认';
    addRow('推理深度', effortVal, function () {
      triggerModelDrill('effort', row);
    });

    var permBtn = row && row.querySelector('[data-slot="conversation.input.permission"] button');
    if (permBtn) {
      var permLabelEl = permBtn.querySelector('[class*="_triggerLabel"]');
      var permVal = permLabelEl ? permLabelEl.textContent.trim() : (permBtn.textContent || '').trim();
      addRow('权限模式', permVal || '标准模式', function () {
        permBtn.click();
      });
    }

    var planBtn = row && row.querySelector('[data-slot="conversation.input.plan"] button');
    if (planBtn) {
      var planPressed = planBtn.getAttribute('aria-pressed') === 'true';
      addRow('计划模式', planPressed ? '已开启' : '关闭', function () {
        planBtn.click();
      });
    }

    document.body.appendChild(sheet);
  }

  // Intercept direct clicks on Model pill so one tap opens the model list directly.
  document.addEventListener(
    'click',
    function (e) {
      if (!e.isTrusted) return;
      var t = e.target && e.target.closest ? e.target.closest('[data-composer-card="true"] [data-slot="conversation.input.model"] button[aria-haspopup="menu"]') : null;
      if (t) {
        activeModelRow = findRow(t);
        modelDrillIntent = 'model';
        modelDrillUntil = Date.now() + 900;
      }
    },
    true
  );

  // Dismiss tune sheet on outside tap or Escape.
  document.addEventListener(
    'pointerdown',
    function (e) {
      var sheet = document.getElementById('dshg-tune-sheet');
      if (!sheet) return;
      var t = e.target;
      if (sheet.contains(t) || (t && t.closest && t.closest('#dshg-tune'))) return;
      closeTuneSheet();
    },
    true
  );
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeTuneSheet();
  });


  function syncComposer() {
    var isDrawer = document.documentElement.getAttribute('data-dsh-app-layout') === 'drawer';
    var rows = document.querySelectorAll('[data-composer-card="true"] > [class*="_row"]');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      var oldTune = row.querySelector('#dshg-tune');
      var oldMic = row.querySelector('#dshg-mic');
      if (!isDrawer) {
        if (oldTune && oldTune.parentNode) oldTune.parentNode.removeChild(oldTune);
        if (oldMic && oldMic.parentNode) oldMic.parentNode.removeChild(oldMic);
        continue;
      }
      if (!oldTune) {
        var tune = document.createElement('button');
        tune.id = 'dshg-tune';
        tune.type = 'button';
        tune.setAttribute('aria-label', '参数');
        tune.innerHTML = SLIDERS_SVG;
        tune.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        tune.addEventListener('click', function (ev) {
          ev.stopPropagation();
          openTuneSheet(this);
        });
        row.appendChild(tune);
      }
      var act = row.querySelector('[class*="_activity"], [class*="_activityExpanded"]');
      var hasRealMic = !!(act && act.children.length > 0);
      if (hasRealMic) {
        if (oldMic && oldMic.parentNode) oldMic.parentNode.removeChild(oldMic);
      } else if (!oldMic) {
        var mic = document.createElement('button');
        mic.id = 'dshg-mic';
        mic.type = 'button';
        mic.setAttribute('aria-label', '语音');
        mic.innerHTML = MIC_SVG;
        mic.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
        mic.addEventListener('click', function () {
          var curRow = findRow(this);
          var liveAct = curRow && curRow.querySelector('[class*="_activity"] button');
          if (liveAct) {
            liveAct.click();
          } else {
            showToast('语音识别未就绪，可在设置 → 插件中启用语音输入');
          }
        });
        row.appendChild(mic);
      }

    }
  }

  var composerScheduled = false;
  var composerSyncing = false;
  // 自己插进去的节点：这些变动不该再触发一轮同步，否则 appendChild 会喂养
  // 观察者，构成「输入 → 重排 → 再同步」的自激循环，表现为输入栏闪烁/消失。
  var OWN_IDS = { 'dshg-tune': 1, 'dshg-mic': 1, 'dshg-attach': 1 };

  function scheduleComposerSync() {
    watchFrame();
    if (composerScheduled || composerSyncing) return;
    composerScheduled = true;
    requestAnimationFrame(function () {
      composerScheduled = false;
      composerSyncing = true;
      try {
        syncComposer();
      } finally {
        // 下一帧才解除：本帧由 appendChild 引发的观察者回调仍然会被跳过。
        requestAnimationFrame(function () {
          composerSyncing = false;
        });
      }
    });
  }

  function startComposerObserver() {
    syncComposer();
    if (!document.body) return;
    new MutationObserver(function (mutations) {
      // 只有「不是我们自己插的」变动才值得重新同步。
      var relevant = false;
      for (var i = 0; i < mutations.length && !relevant; i++) {
        var added = mutations[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (!n || n.nodeType !== 1) continue;
          if (n.id && OWN_IDS[n.id]) continue;
          relevant = true;
          break;
        }
        if (relevant) break;
        // 移除同样要看：框架重渲染会把整条 row（连同我们插的按钮）换掉，
        // 只盯 addedNodes 会让工具栏在重建后永久缺失。我们自己主动摘的除外。
        var removed = mutations[i].removedNodes;
        for (var r = 0; r < removed.length; r++) {
          var rn = removed[r];
          if (!rn || rn.nodeType !== 1) continue;
          if (rn.id && OWN_IDS[rn.id]) continue;
          relevant = true;
          break;
        }
      }
      if (modelDrillUntil && Date.now() <= modelDrillUntil) {
        for (var k = 0; k < mutations.length; k++) {
          var nodes = mutations[k].addedNodes;
          for (var q = 0; q < nodes.length; q++) {
            var el = nodes[q];
            if (el && el.nodeType === 1) {
              var menu = (el.getAttribute && el.getAttribute('role') === 'menu')
                ? el
                : (el.querySelector ? el.querySelector('[role="menu"]') : null);
              if (menu) handleOpenedModelMenu(menu);
            }
          }
        }
      }
      if (relevant) scheduleComposerSync();
    }).observe(document.body, { childList: true, subtree: true });
  }

  if (document.body) startComposerObserver();
  else document.addEventListener('DOMContentLoaded', startComposerObserver);

  window.__dshApp = {
    toggleSidebar: function () { setSidebar(!sidebarOpen()); },
    closeSidebar: function () { setSidebar(false); },
    sidebarOpen: sidebarOpen,
  };
})();
