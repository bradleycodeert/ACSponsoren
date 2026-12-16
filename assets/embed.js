/*
 * Sponsor-embeds voor Autocross Haarlemmermeer.
 * Leest data/sponsors.json en toont de logo's als carrousel of raster.
 * Het type staat in <body data-type="carrousel|ambassadeur|vriend">.
 * Instellingen gaan via de URL, bijv. carrousel.html?speed=50&height=45&bg=ffffff
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var type = document.body.getAttribute('data-type');
  var root = document.getElementById('root');
  var siteRoot = new URL('../', location.href);

  function num(name, fallback, min, max) {
    var v = parseFloat(params.get(name));
    if (isNaN(v)) return fallback;
    return Math.min(max, Math.max(min, v));
  }

  function flag(name, fallback) {
    var v = params.get(name);
    if (v === null) return fallback;
    return !(v === '0' || v === 'false' || v === 'nee');
  }

  // Achtergrondkleur: "transparent", een kleurnaam of een hexcode zonder #
  var bg = params.get('bg');
  if (bg) {
    if (/^[0-9a-f]{3,8}$/i.test(bg)) bg = '#' + bg;
    if (/^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(bg)) {
      document.documentElement.style.background = bg;
      document.body.style.background = bg;
    }
  }

  function safeUrl(url) {
    if (!url) return null;
    try {
      var u = new URL(url, location.href);
      return (u.protocol === 'http:' || u.protocol === 'https:') ? u.href : null;
    } catch (e) { return null; }
  }

  function makeLogo(s, className) {
    var href = flag('links', true) ? safeUrl(s.url) : null;
    var el = document.createElement(href ? 'a' : 'div');
    el.className = className;
    if (href) {
      el.href = href;
      el.target = '_blank';
      el.rel = 'noopener';
    }
    if (s.name) el.title = s.name;
    var img = document.createElement('img');
    img.src = new URL(s.logo, siteRoot).href;
    img.alt = s.name || 'Sponsor';
    img.decoding = 'async';
    el.appendChild(img);
    return el;
  }

  function whenLoaded(imgs) {
    return Promise.all(Array.prototype.map.call(imgs, function (img) {
      if (img.complete) return Promise.resolve();
      return new Promise(function (res) {
        img.addEventListener('load', res, { once: true });
        img.addEventListener('error', res, { once: true });
      });
    }));
  }

  function shuffle(list) {
    for (var i = list.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  /* ---------------- Raster ---------------- */
  function renderGrid(list) {
    var h = num('size', type === 'ambassadeur' ? 120 : 80, 30, 400);
    var ratio = num('ratio', 1.8, 0.5, 5);
    var grid = document.createElement('div');
    grid.className = 'grid';
    grid.style.setProperty('--h', h + 'px');
    grid.style.setProperty('--w', Math.round(h * ratio) + 'px');
    grid.style.setProperty('--gap', num('gap', 16, 0, 200) + 'px');
    var align = params.get('align');
    if (align === 'left') grid.style.setProperty('--align', 'flex-start');
    if (align === 'right') grid.style.setProperty('--align', 'flex-end');
    var boxed = flag('card', true);

    list.forEach(function (s) {
      grid.appendChild(makeLogo(s, 'card' + (boxed ? ' boxed' : '')));
    });
    root.replaceChildren(grid);

    // Zonder ?size= past het raster zich aan het embedvak aan: alle logo's
    // zo groot mogelijk zichtbaar zonder schuifbalk, op desktop én mobiel.
    if (params.has('size')) return;
    document.body.classList.add('fit');
    grid.classList.add('fit');
    var maxH = num('max', type === 'ambassadeur' ? 140 : 100, 20, 400);
    var gapMax = num('gap', 16, 0, 200);
    var n = list.length;

    function fit() {
      var W = document.documentElement.clientWidth;
      var H = window.innerHeight;
      if (!W || !H) return;
      var best = null;
      for (var cols = 1; cols <= n; cols++) {
        var g = Math.min(gapMax, Math.max(4, ((W - 24) / cols) * 0.08));
        var p = Math.min(12, g);
        var cw = Math.floor((W - 2 * p - (cols - 1) * g) / cols);
        if (cw < 20) break;
        var ch = Math.min(cw / ratio, maxH);
        var rows = Math.ceil(n / cols);
        var total = rows * ch + (rows - 1) * g + 2 * p;
        var cand = { h: ch, w: Math.floor(ch * ratio), g: g, p: p, cols: cols, over: total - H };
        if (cand.over <= 0) {
          if (!best || best.over > 0 || cand.h > best.h + 0.5) best = cand;
        } else if (!best || (best.over > 0 && cand.over < best.over)) {
          best = cand; // past nergens: kies wat het minst uitsteekt (dan kan er gescrold worden)
        }
      }
      if (!best) return;
      grid.style.setProperty('--h', best.h.toFixed(1) + 'px');
      grid.style.setProperty('--w', best.w + 'px');
      grid.style.setProperty('--gap', best.g.toFixed(1) + 'px');
      grid.style.padding = best.p.toFixed(1) + 'px';
      grid.style.maxWidth = Math.ceil(best.cols * best.w + (best.cols - 1) * best.g + 2 * best.p + 1) + 'px';
      document.body.style.overflowY = best.over > 0 ? 'auto' : 'hidden';
    }

    fit();
    var t;
    window.addEventListener('resize', function () { clearTimeout(t); t = setTimeout(fit, 100); });
  }

  /* ---------------- Carrousel ---------------- */
  function renderCarousel(list) {
    var h = num('height', 40, 10, 300);
    var gap = num('gap', 48, 0, 400);
    var speed = num('speed', 40, 0, 1000); // pixels per seconde
    var reverse = params.get('direction') === 'right';

    var marquee = document.createElement('div');
    marquee.className = 'marquee' + (flag('fade', true) ? ' fade' : '');
    marquee.style.setProperty('--h', h + 'px');
    marquee.style.setProperty('--gap', gap + 'px');
    var track = document.createElement('div');
    track.className = 'track';
    marquee.appendChild(track);

    var set = document.createElement('div');
    set.className = 'set';
    list.forEach(function (s) { set.appendChild(makeLogo(s, 'item')); });
    track.appendChild(set);
    root.replaceChildren(marquee);

    var setWidth = 0;
    var x = 0;

    function layout() {
      // Zorg dat er altijd genoeg kopieën zijn om het scherm te vullen.
      while (track.children.length > 1) track.removeChild(track.lastChild);
      setWidth = set.getBoundingClientRect().width;
      if (!setWidth) return;
      var copies = Math.max(1, Math.ceil(marquee.clientWidth / setWidth));
      for (var i = 0; i < copies; i++) {
        var clone = set.cloneNode(true);
        clone.setAttribute('aria-hidden', 'true');
        Array.prototype.forEach.call(clone.querySelectorAll('a'), function (a) { a.tabIndex = -1; });
        track.appendChild(clone);
      }
      x = x % setWidth;
    }

    var paused = false;
    if (flag('pause', true)) {
      marquee.addEventListener('mouseenter', function () { paused = true; });
      marquee.addEventListener('mouseleave', function () { paused = false; });
    }

    var last = null;
    function tick(t) {
      if (last !== null && !paused && setWidth) {
        var dt = Math.min(t - last, 100) / 1000;
        x -= speed * dt;
        if (x <= -setWidth) x += setWidth;
        var pos = reverse ? -setWidth - x : x;
        track.style.transform = 'translate3d(' + pos.toFixed(2) + 'px,0,0)';
      }
      last = t;
      requestAnimationFrame(tick);
    }

    whenLoaded(set.querySelectorAll('img')).then(function () {
      layout();
      requestAnimationFrame(tick);
      var resizeTimer;
      window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(layout, 150);
      });
    });
  }

  /* ---------------- Laden ---------------- */
  var dataUrl = new URL('data/sponsors.json', siteRoot);
  dataUrl.searchParams.set('t', Date.now()); // altijd de nieuwste versie

  fetch(dataUrl.href, { cache: 'no-store' })
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      var all = (data && data.sponsors) || [];
      var list;
      if (type === 'carrousel') {
        // Alle logo's: eerst ambassadeurs, dan vrienden (volgorde uit het beheer)
        list = all.filter(function (s) { return s.category === 'ambassadeur'; })
          .concat(all.filter(function (s) { return s.category !== 'ambassadeur'; }));
      } else {
        list = all.filter(function (s) { return s.category === type; });
      }
      if (flag('shuffle', false)) shuffle(list);

      if (!list.length) {
        root.replaceChildren();
        if (params.has('debug')) root.innerHTML = '<p class="empty">Nog geen logo\'s.</p>';
        return;
      }
      if (type === 'carrousel') renderCarousel(list);
      else renderGrid(list);
    })
    .catch(function (err) {
      if (params.has('debug')) {
        var p = document.createElement('p');
        p.className = 'error';
        p.textContent = 'Kon sponsors niet laden: ' + err.message;
        root.replaceChildren(p);
      }
    });
})();
