/* Live "Entering" slide: Chrome context menu + the dot.threads save popup.
   The popup markup and handlers are lifted from extension/content.js (createPopup) with the extension
   APIs removed: no chrome.runtime, no storage, no real save. Everything here is dumb UI over dummy data. */
(function () {
  var TYPES = [
    { id: 'project', label: 'Project', color: '#F5C542' },
    { id: 'reflection', label: 'Reflection', color: '#4CAF50' },
    { id: 'individual', label: 'Individual', color: '#E040FB' },
    { id: 'company', label: 'Company', color: '#38BDF8' }
  ];
  var CONNS = [
    { id: 'Marisa Lu', title: 'Marisa Lu', color: '#3B82F6' },
    { id: 'Gautam Bose', title: 'Gautam Bose', color: '#3B82F6' },
    { id: 'Lucas Ochoa', title: 'Lucas Ochoa', color: '#3B82F6' },
    { id: 'Imaginaries Lab', title: 'Imaginaries Lab', color: '#EC4899' },
    { id: 'Spooky Technology', title: 'Spooky Technology', color: '#F5C542' },
    { id: 'Are.na', title: 'Are.na', color: '#4CAF50' },
    { id: 'Memex essay', title: 'Memex essay', color: '#E040FB' }
  ];
  var CHROME_MENU = [
    ['dim', 'Back'], ['dim', 'Forward'], ['row', 'Reload'], ['bar', 170], ['sep'],
    ['row', 'Save As...'], ['row', 'Print...'], ['row', 'Cast...'], ['row', 'Search this tab with Google Lens'], ['row', 'Open in Reading Mode'], ['sep'],
    ['dot', 'Add to dot.threads'], ['bar', 150, 1], ['bar', 80, 1], ['sep'],
    ['row', 'View Page Source'], ['row', 'Inspect']
  ];

  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

  function menuHTML() {
    return '<div class="dk-menu">' + CHROME_MENU.map(function (m) {
      if (m[0] === 'sep') return '<div class="dk-sep"></div>';
      if (m[0] === 'bar') return '<div class="dk-row bar"><span style="width:' + m[1] + 'px"></span>' + (m[2] ? '<b class="chev">&rsaquo;</b>' : '') + '</div>';
      if (m[0] === 'dot') return '<div class="dk-row dot" data-act="open"><span class="dk-ico"><i></i></span>' + esc(m[1]) + '</div>';
      return '<div class="dk-row' + (m[0] === 'dim' ? ' dim' : '') + '">' + esc(m[1]) + '</div>';
    }).join('') + '</div>';
  }

  function connItem(c, checked) {
    return '<label class="dt-menu-item" data-id="' + esc(c.id) + '" style="justify-content: space-between; cursor: pointer;">' +
      '<div style="display: flex; align-items: center; gap: 8px; overflow: hidden; flex: 1; min-width: 0;">' +
      '<input type="checkbox" class="dt-checkbox" style="width: 14px; height: 14px; accent-color: #fff; flex-shrink: 0;"' + (checked ? ' checked' : '') + '>' +
      '<span style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">' + esc(c.title) + '</span></div>' +
      '<div style="width: 8px; height: 8px; min-width: 8px; min-height: 8px; border-radius: 50%; flex-shrink: 0; background: ' + c.color + '; margin-left: 8px;"></div></label>';
  }

  function popupHTML(title) {
    var first5 = CONNS.slice(0, 5), rest = CONNS.slice(5);
    return '<div class="dt-popup-container">' +
      '<div class="dt-header-row" style="cursor: move; user-select: none;">' +
      '<div style="display: flex; align-items: center; gap: 8px;">' +
      '<div style="width: 14px; height: 14px; background: white; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex-shrink: 0;"><div style="width: 60%; height: 60%; background: black; border-radius: 50%;"></div></div>' +
      '<span class="dt-header-title" style="margin: 0; font-size: 14px; font-weight: 500;">Dot Threads</span></div></div>' +
      '<div class="dt-row"><input type="text" class="dt-input-base dt-title-input" value="' + esc(title) + '" placeholder="Dot Name"><button class="dt-connect-btn">Connect</button></div>' +
      '<div class="dt-row">' +
      '<div class="dt-dropdown-container dt-connections-container">' +
      '<div class="dt-input-base dt-dropdown-trigger" style="height: 40px; max-height: 40px; overflow: hidden;">' +
      '<div class="dt-bento" style="display: flex; flex-wrap: nowrap; gap: 3px; flex: 1; min-width: 0; overflow: hidden; align-items: center;"></div>' +
      '<svg class="dt-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg></div>' +
      '<div class="dt-menu dt-conn-list">' + first5.map(function (c) { return connItem(c, false); }).join('') +
      '<div class="dt-menu-item dt-show-more" style="justify-content: center; color: rgba(255,255,255,0.6); font-size: 11px;">+ ' + rest.length + ' more</div>' +
      '<div class="dt-hidden-connections" style="display: none;">' + rest.map(function (c) { return connItem(c, false); }).join('') + '</div></div></div>' +
      '<div class="dt-dropdown-container dt-type-container">' +
      '<div class="dt-input-base dt-dropdown-trigger"><div class="dt-dot-indicator dt-type-dot" style="background:' + TYPES[0].color + '"></div>' +
      '<span class="dt-type-label" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100px; display: inline-block;">' + TYPES[0].label + '</span>' +
      '<svg class="dt-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"></polyline></svg></div>' +
      '<div class="dt-menu">' + TYPES.map(function (t) {
        return '<div class="dt-menu-item dt-type-option" data-type-color="' + t.color + '" data-type-label="' + t.label + '"><div class="dt-dot-indicator" style="background:' + t.color + '"></div> ' + t.label + '</div>';
      }).join('') + '</div></div></div></div>';
  }

  function contrast(hex) {
    var r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5 ? '#000' : '#fff';
  }

  var STACK_GAP = 40; // fixed space between the dot.threads popup (top) and the Chrome menu (bottom)

  function mountEntering(panel) {
    var useCo = panel.hasAttribute('data-callouts'); // green-dot annotations, off by default
    panel.innerHTML = menuHTML();
    var overlay = document.createElement('div'); panel.appendChild(overlay);
    var root = null;

    // callouts: green dot + line + label, pulled out into free space so they never sit on a component.
    // 'up'   : dot on the element's top edge, label above the popup (Dot Title)
    // 'down' : dot on the element's bottom edge, label below the popup, beside the menu (Connections, Dot Type)
    // 'side' : dot just outside the right edge, label to its right (Recent Tabs, Right Click)
    // Dot Title and Connections share one x so their labels line up. A tag hides while its own dropdown is open.
    // tags only appear after the viewer has interacted with the element they describe
    var seen = {};
    function touch(k) { seen[k] = 1; layout(); }
    var CO = [
      { key: 'title', label: 'Dot Title', mode: 'up', fx: 0.77, find: function () { return root && root.querySelector('.dt-title-input'); } },
      { key: 'conn', label: 'Connections', mode: 'down', fx: 0.84, row: 1, hideOpen: '.dt-connections-container', find: function () { return root && root.querySelector('.dt-connections-container .dt-dropdown-trigger'); } },
      { key: 'type', label: 'Dot Type', mode: 'down', fx: 0.68, row: 0, rightAnchor: true, hideOpen: '.dt-type-container', find: function () { return root && root.querySelector('.dt-type-container .dt-dropdown-trigger'); } },
      { key: 'recent', label: 'Recent<br>Tabs', mode: 'side', find: function () { return root && root.querySelectorAll('.dt-conn-list .dt-menu-item[data-id]')[4]; }, edge: function () { return root && root.querySelector('.dt-conn-list'); } },
      { key: 'rc', label: 'Right Click', mode: 'inrow', needs: function () { return panel.querySelector('.dk-row.dot').classList.contains('picked'); }, find: function () { return panel.querySelector('.dk-row.dot'); } }
    ];
    var coEls = (useCo ? CO : []).map(function (c) {
      var d = document.createElement('div'); d.className = 'dk-co hide';
      d.innerHTML = '<div class="dk-co-line"></div><div class="dk-co-dot"></div><div class="dk-co-lab">' + c.label + '</div>';
      overlay.appendChild(d); return d;
    });
    // offset* ignores the stage's CSS scale, so this stays correct at any window size
    function rel(el) { var x = 0, y = 0; while (el && el !== panel) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; } return [x, y]; }
    function layout() {
      if (!useCo) return;
      CO.forEach(function (c, i) {
        var el = c.find(), d = coEls[i];
        var open = c.hideOpen && root && root.querySelector(c.hideOpen).classList.contains('dt-dropdown-open');
        if (!seen[c.key] || (c.needs && !c.needs()) || !el || !el.offsetParent || open) { d.classList.add('hide'); return; }
        d.classList.remove('hide');
        var dot = d.querySelector('.dk-co-dot'), line = d.querySelector('.dk-co-line'), lab = d.querySelector('.dk-co-lab');
        var p = rel(el), labH = lab.offsetHeight, labW = lab.offsetWidth;
        if (c.mode === 'up') {
          var x = Math.round(p[0] + el.offsetWidth * c.fx), y = p[1];
          var top = Math.max(0, rel(root)[1] - 24 - labH);
          dot.style.cssText = 'left:' + x + 'px;top:' + y + 'px';
          line.style.cssText = 'left:' + x + 'px;top:' + (top + labH) + 'px;height:' + Math.max(0, y - top - labH) + 'px';
          lab.style.cssText = 'left:' + (x - 14) + 'px;top:' + top + 'px';
        } else if (c.mode === 'down') {
          var x = Math.round(p[0] + el.offsetWidth * c.fx), y = p[1] + el.offsetHeight;
          var pc = root.querySelector('.dt-popup-container'), pb = rel(pc)[1] + pc.offsetHeight;
          var top = pb + STACK_GAP + c.row * (labH + 24);                              // staggered rows beside the menu
          dot.style.cssText = 'left:' + x + 'px;top:' + y + 'px';
          line.style.cssText = 'left:' + x + 'px;top:' + y + 'px;height:' + Math.max(0, top - y) + 'px';
          lab.style.cssText = 'left:' + (c.rightAnchor ? x + 14 - labW : x - 14) + 'px;top:' + top + 'px';
        } else if (c.mode === 'inrow') {
          // dot sits on the selected row (clear of its text); a long line runs out of the menu to the label
          var mn = panel.querySelector('.dk-menu'), mr = rel(mn)[0] + mn.offsetWidth;
          var dx = p[0] + el.offsetWidth - 12, cy = p[1] + Math.round(el.offsetHeight / 2), lx = mr + 40;
          dot.style.cssText = 'left:' + dx + 'px;top:' + cy + 'px';
          line.style.cssText = 'left:' + dx + 'px;top:' + (cy - 1) + 'px;width:' + (lx - dx) + 'px;height:2px;margin:0';
          lab.style.cssText = 'left:' + lx + 'px;top:' + (cy - Math.round(labH / 2)) + 'px';
        } else {
          var ed = c.edge(), ep = rel(ed);
          var sx = Math.round(ep[0] + ed.offsetWidth + 8), sy = Math.round(p[1] + el.offsetHeight / 2);
          dot.style.cssText = 'left:' + sx + 'px;top:' + sy + 'px';
          line.style.cssText = 'left:' + sx + 'px;top:' + (sy - 1) + 'px;width:22px;height:2px;margin:0';
          lab.style.cssText = 'left:' + (sx + 22) + 'px;top:' + (sy - Math.round(labH / 2)) + 'px';
        }
      });
    }

    // the Chrome menu is pinned to the panel's bottom; the popup sits exactly STACK_GAP above it
    var menuH = 0;
    function place() {
      if (!root) return;
      if (!menuH) { var d = menu.style.display, v = menu.style.visibility; menu.style.visibility = 'hidden'; menu.style.display = 'block'; menuH = menu.offsetHeight; menu.style.display = d; menu.style.visibility = v; }
      root.style.top = Math.max(0, panel.offsetHeight - menuH - STACK_GAP - root.offsetHeight) + 'px';
    }

    function closeAll() { if (root) [].forEach.call(root.querySelectorAll('.dt-dropdown-container'), function (d) { d.classList.remove('dt-dropdown-open'); }); }

    function bento() {
      var box = root.querySelector('.dt-bento');
      var on = root.querySelectorAll('.dt-conn-list input:checked');
      if (!on.length) { box.innerHTML = '<span style="opacity: 0.5;">connect with other dots...</span>'; return; }
      var items = [].map.call(on, function (cb) {
        var lab = cb.closest('label'), c = lab.querySelector('div[style*="border-radius: 50%"]');
        return { ini: (lab.dataset.id || '').split(' ').map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(), color: c ? c.style.background : '#333' };
      });
      function hex(rgb) { var m = rgb.match(/\d+/g); return m ? '#' + m.slice(0, 3).map(function (n) { return ('0' + (+n).toString(16)).slice(-2); }).join('') : '#333333'; }
      box.innerHTML = items.slice(0, 6).map(function (it) {
        var hx = it.color.charAt(0) === '#' ? it.color : hex(it.color);
        return '<div style="width: 20px; height: 20px; min-width: 20px; border-radius: 3px; background: ' + it.color + '; display: flex; align-items: center; justify-content: center; font-size: 9px; font-weight: 600; color: ' + contrast(hx) + ';">' + it.ini + '</div>';
      }).join('') + (items.length > 6 ? '<div style="width: 20px; height: 20px; min-width: 20px; border-radius: 3px; background: rgba(255,255,255,0.2); display: flex; align-items: center; justify-content: center; font-size: 9px; color: white;">+' + (items.length - 6) + '</div>' : '');
    }

    function build(opts) {
      if (root) root.remove();
      seen = {}; // a fresh popup starts with no tags
      root = document.createElement('div'); root.className = 'dt-popup-root';
      root.style.left = '0px';
      root.innerHTML = popupHTML('Experiments with Google');
      panel.insertBefore(root, overlay);

      if (opts.checked) opts.checked.forEach(function (id) {
        var lab = root.querySelector('.dt-conn-list label[data-id="' + id + '"]'); if (lab) lab.querySelector('input').checked = true;
      });
      bento();
      if (opts.open) root.querySelector('.dt-connections-container').classList.add('dt-dropdown-open');

      var drops = root.querySelectorAll('.dt-dropdown-container');
      [].forEach.call(drops, function (dd) {
        dd.querySelector('.dt-dropdown-trigger').addEventListener('click', function (e) {
          e.stopPropagation();
          [].forEach.call(drops, function (o) { if (o !== dd) o.classList.remove('dt-dropdown-open'); });
          dd.classList.toggle('dt-dropdown-open'); layout();
        });
        var more = dd.querySelector('.dt-show-more');
        if (more) more.addEventListener('click', function (e) { e.stopPropagation(); dd.querySelector('.dt-hidden-connections').style.display = 'block'; more.style.display = 'none'; });
      });
      [].forEach.call(root.querySelectorAll('.dt-type-option'), function (it) {
        it.addEventListener('click', function (e) {
          e.stopPropagation();
          root.querySelector('.dt-type-dot').style.background = it.dataset.typeColor;
          root.querySelector('.dt-type-label').textContent = it.dataset.typeLabel;
          root.querySelector('.dt-type-container').classList.remove('dt-dropdown-open'); layout();
        });
      });
      [].forEach.call(root.querySelectorAll('.dt-conn-list input'), function (cb) { cb.addEventListener('change', bento); });

      // reveal each tag on first interaction with its element
      root.querySelector('.dt-title-input').addEventListener('focus', function () { touch('title'); });
      root.querySelector('.dt-connections-container .dt-dropdown-trigger').addEventListener('click', function () { touch('conn'); touch('recent'); });
      root.querySelector('.dt-type-container .dt-dropdown-trigger').addEventListener('click', function () { touch('type'); });
      [].forEach.call(root.querySelectorAll('.dt-type-option'), function (o) { o.addEventListener('click', function () { touch('type'); }); });

      // dummy save: no storage, no network
      var btn = root.querySelector('.dt-connect-btn'), busy = false;
      btn.addEventListener('click', function () {
        if (busy) return; busy = true;
        if (!root.querySelector('.dt-title-input').value.trim()) {
          btn.textContent = 'Enter title!'; btn.style.background = '#F44336';
          setTimeout(function () { btn.textContent = 'Connect'; btn.style.background = ''; busy = false; }, 1500); return;
        }
        btn.textContent = 'Saved!'; btn.style.background = '#4CAF50'; btn.style.color = '#fff';
        setTimeout(function () { btn.textContent = 'Connect'; btn.style.background = ''; btn.style.color = ''; busy = false; }, 1500);
      });

      // drag by the header; divide by the stage scale so it tracks the cursor
      root.querySelector('.dt-header-row').addEventListener('mousedown', function (e) {
        var k = panel.getBoundingClientRect().width / panel.offsetWidth || 1;
        var sx = e.clientX, sy = e.clientY, ox = root.offsetLeft, oy = root.offsetTop;
        function mv(ev) { root.style.left = (ox + (ev.clientX - sx) / k) + 'px'; root.style.top = (oy + (ev.clientY - sy) / k) + 'px'; layout(); }
        function up() { document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); }
        document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
        e.preventDefault();
      });
      place(); layout();
    }

    // flow: black panel -> right-click opens the Chrome menu (bottom) -> "Add to dot.threads" opens the popup (top)
    var menu = panel.querySelector('.dk-menu'), dotRow = menu.querySelector('.dk-row.dot');
    function hideMenu() { menu.classList.remove('open', 'dimmed'); dotRow.classList.remove('picked'); layout(); }
    function reset() { seen = {}; hideMenu(); if (root) { root.remove(); root = null; } layout(); }

    panel.addEventListener('contextmenu', function (e) { e.preventDefault(); menu.classList.remove('dimmed'); dotRow.classList.remove('picked'); menu.classList.add('open'); layout(); });
    panel.addEventListener('click', function (e) {
      if (e.target.closest('.dk-menu')) {
        if (e.target.closest('.dk-row.dot')) { build({ open: false, checked: [] }); menu.classList.add('dimmed'); dotRow.classList.add('picked'); touch('rc'); } // the chosen item stays lit, the menu fades back
        else if (e.target.closest('.dk-row:not(.dim):not(.bar)')) hideMenu(); // any other item closes the menu, like Chrome
        return;
      }
      if (!menu.classList.contains('dimmed')) hideMenu(); // a faded menu stays as context until the next right-click
      if (e.target.closest('.dt-dropdown-container')) return; // checking items keeps the list open; it closes on a click outside or on its header
      closeAll(); layout();
    });

    // start black every time the slide is shown
    var shown = panel.offsetWidth > 0;
    if (window.ResizeObserver) new ResizeObserver(function () {
      var now = panel.offsetWidth > 0;
      if (now && !shown) reset();
      shown = now; place(); layout();
    }).observe(panel);
  }

  window.DotKit = {
    mounts: { entering: mountEntering },
    mount: function (el) {
      var f = this.mounts[el.getAttribute('data-live')];
      if (f && !el._dk) { el._dk = 1; f(el); }
    }
  };
})();
