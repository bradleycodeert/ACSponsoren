/*
 * Sponsorbeheer – Autocross Haarlemmermeer
 *
 * Slaat logo's en data/sponsors.json op in de GitHub-repository via de GitHub API.
 * Elke wijziging wordt één commit; GitHub Pages publiceert die daarna automatisch.
 * Met ?demo in de URL werkt alles lokaal in de browser (niets wordt opgeslagen op GitHub).
 */
(function () {
  'use strict';

  var DATA_PATH = 'data/sponsors.json';
  var LOGO_DIR = 'logos/';
  var MAX_W = 800, MAX_H = 400;
  var SETTINGS_KEY = 'acs-admin-settings';
  var AUTH_PATH = 'admin/auth.json'; // versleuteld token, te openen met het beheerderswachtwoord
  var PBKDF2_ITER = 600000;
  var CATS = { ambassadeur: 'Ambassadeur', vriend: 'Vriend' };

  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };

  var backend = null;
  var data = { sponsors: [] };
  var pending = [];

  /* ======================= Hulpfuncties ======================= */

  function toast(msg, isError) {
    var t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.className = 'toast'; }, isError ? 7000 : 3500);
  }

  function el(tag, attrs, children) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) e.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }

  function slug(s) {
    return (s || 'logo').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'logo';
  }

  function rand(n) {
    var a = new Uint8Array(n);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return (b % 36).toString(36); }).join('');
  }

  function nameFromFile(filename) {
    var base = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
    return base.charAt(0).toUpperCase() + base.slice(1);
  }

  function normalizeUrl(u) {
    u = (u || '').trim();
    if (!u) return '';
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    try { return new URL(u).href; } catch (e) { return ''; }
  }

  function displayUrl(u) { return (u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''); }

  function bytesToB64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(s);
  }

  function b64ToUtf8(b64) {
    var bin = atob(b64.replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function find(d, id) {
    var i = d.sponsors.findIndex(function (s) { return s.id === id; });
    if (i < 0) throw new Error('Deze sponsor bestaat niet meer. Ververs de pagina.');
    return i;
  }

  /* Maak van een geüpload bestand een geschikt logobestand (verkleind indien nodig). */
  function prepareImage(file, name) {
    var base = LOGO_DIR + slug(name) + '-' + rand(6);
    if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
      return file.arrayBuffer().then(function (buf) {
        var b64 = bytesToB64(new Uint8Array(buf));
        return { path: base + '.svg', base64: b64, dataUrl: 'data:image/svg+xml;base64,' + b64 };
      });
    }
    return loadImage(file).then(function (img) {
      var w = img.naturalWidth, h = img.naturalHeight;
      var scale = Math.min(1, MAX_W / w, MAX_H / h);
      var isJpeg = file.type === 'image/jpeg';
      var type = isJpeg ? 'image/jpeg' : 'image/png';
      var ext = isJpeg ? '.jpg' : '.png';
      // Klein genoeg en al PNG/JPG: origineel bestand gebruiken
      if (scale === 1 && (isJpeg || file.type === 'image/png')) {
        return file.arrayBuffer().then(function (buf) { return finish(new Uint8Array(buf)); });
      }
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      var ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return new Promise(function (res) { c.toBlob(res, type, 0.9); })
        .then(function (blob) { return blob.arrayBuffer(); })
        .then(function (buf) { return finish(new Uint8Array(buf)); });

      function finish(bytes) {
        var b64 = bytesToB64(bytes);
        return { path: base + ext, base64: b64, dataUrl: 'data:' + type + ';base64,' + b64 };
      }
    });
  }

  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); res(img); };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('"' + file.name + '" is geen geldige afbeelding.')); };
      img.src = url;
    });
  }

  /* ======================= Opslag: GitHub ======================= */

  function GitHubBackend(cfg) {
    this.owner = cfg.owner;
    this.repo = cfg.repo;
    this.branch = cfg.branch;
    this.token = cfg.token;
    this.api = 'https://api.github.com/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo);
    this.sha = null;
  }

  GitHubBackend.prototype.req = function (path, method, body) {
    var headers = {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + this.token,
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (body) headers['Content-Type'] = 'application/json';
    return fetch(this.api + path, {
      method: method || 'GET',
      headers: headers,
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      if (r.ok) return r.status === 204 ? null : r.json();
      return r.json().catch(function () { return {}; }).then(function (j) {
        var e = new Error(friendlyError(r.status, j.message));
        e.status = r.status;
        throw e;
      });
    });
  };

  function friendlyError(status, msg) {
    if (status === 401) return 'Het token is ongeldig of verlopen. Maak een nieuw token aan.';
    if (status === 403) return 'Geen toegang: het token heeft geen schrijfrechten (Contents: Read and write) voor deze repository.' + (msg ? ' (' + msg + ')' : '');
    if (status === 404) return 'Repository of branch niet gevonden, of het token heeft geen toegang tot deze repository.';
    return 'GitHub-fout ' + status + (msg ? ': ' + msg : '');
  }

  GitHubBackend.prototype.head = function () {
    return this.req('/git/ref/heads/' + this.branch).then(function (r) { return r.object.sha; });
  };

  GitHubBackend.prototype.readData = function (sha) {
    return this.req('/contents/' + DATA_PATH + '?ref=' + sha)
      .then(function (f) { return JSON.parse(b64ToUtf8(f.content)); })
      .catch(function (e) { if (e.status === 404) return { sponsors: [] }; throw e; })
      .then(function (d) { if (!Array.isArray(d.sponsors)) d.sponsors = []; return d; });
  };

  GitHubBackend.prototype.load = function () {
    var self = this;
    return this.head().then(function (sha) { self.sha = sha; return self.readData(sha); });
  };

  GitHubBackend.prototype.logoUrl = function (path) {
    // Via de exacte commit, zodat net geüploade logo's direct zichtbaar zijn
    return 'https://raw.githubusercontent.com/' + this.owner + '/' + this.repo + '/' + this.sha + '/' + path;
  };

  /*
   * Eén wijziging = één commit. mutate(data) past een verse kopie van de data aan.
   * Bij een gelijktijdige wijziging (ref niet meer actueel) wordt het opnieuw geprobeerd.
   */
  GitHubBackend.prototype.commit = function (message, mutate, opts) {
    var self = this;
    opts = opts || {};
    var add = opts.add || [];
    var remove = opts.remove || [];

    var blobsP = Promise.all(add.map(function (f) {
      return self.req('/git/blobs', 'POST', { content: f.base64, encoding: 'base64' })
        .then(function (b) { return { path: f.path, mode: '100644', type: 'blob', sha: b.sha }; });
    }));

    function attempt(n) {
      var head, next;
      return self.head()
        .then(function (sha) { head = sha; return self.readData(sha); })
        .then(function (cur) {
          next = mutate ? mutate(clone(cur)) : null;
          if (next) next.updated = new Date().toISOString();
          return Promise.all([blobsP, self.req('/git/commits/' + head)]);
        })
        .then(function (res) {
          var entries = res[0].slice();
          remove.forEach(function (p) {
            if (p && p.indexOf(LOGO_DIR) === 0) entries.push({ path: p, mode: '100644', type: 'blob', sha: null });
          });
          (opts.text || []).forEach(function (t) {
            entries.push({ path: t.path, mode: '100644', type: 'blob', content: t.content });
          });
          if (next) entries.push({ path: DATA_PATH, mode: '100644', type: 'blob', content: JSON.stringify(next, null, 2) + '\n' });
          return self.req('/git/trees', 'POST', { base_tree: res[1].tree.sha, tree: entries });
        })
        .then(function (tree) {
          return self.req('/git/commits', 'POST', { message: message, tree: tree.sha, parents: [head] });
        })
        .then(function (c) {
          return self.req('/git/refs/heads/' + self.branch, 'PATCH', { sha: c.sha }).then(function () {
            self.sha = c.sha;
            return next;
          });
        })
        .catch(function (e) {
          if (e.status === 422 && n < 3) return attempt(n + 1);
          throw e;
        });
    }
    return attempt(1);
  };

  /* ======================= Opslag: demo ======================= */

  function DemoBackend() {
    var saved = null;
    try { saved = JSON.parse(localStorage.getItem('acs-demo') || 'null'); } catch (e) { /* leeg */ }
    this.data = (saved && saved.data) || { sponsors: [] };
    this.files = (saved && saved.files) || {};
  }
  DemoBackend.prototype.load = function () { return Promise.resolve(clone(this.data)); };
  DemoBackend.prototype.logoUrl = function (p) { return this.files[p] || ''; };
  DemoBackend.prototype.commit = function (message, mutate, opts) {
    var self = this;
    opts = opts || {};
    return new Promise(function (r) { setTimeout(r, 250); }).then(function () {
      var next = mutate(clone(self.data));
      next.updated = new Date().toISOString();
      (opts.add || []).forEach(function (f) { self.files[f.path] = f.dataUrl; });
      (opts.remove || []).forEach(function (p) { delete self.files[p]; });
      self.data = next;
      try { localStorage.setItem('acs-demo', JSON.stringify({ data: self.data, files: self.files })); } catch (e) { /* te groot */ }
      return clone(next);
    });
  };

  /* ======================= Wachtrij ======================= */
  // Wijzigingen worden één voor één uitgevoerd, zodat ze elkaar niet in de weg zitten.
  var queue = Promise.resolve();
  function run(message, mutate, opts, busyEl) {
    if (busyEl) busyEl.classList.add('busy');
    var p = queue.then(function () { return backend.commit(message, mutate, opts); });
    queue = p.catch(function () {});
    return p.then(function (next) {
      data = next;
      render();
      toast(backend instanceof DemoBackend ? 'Opgeslagen (demo).' : 'Opgeslagen. Binnen ongeveer een minuut live op de site.');
      watchLive(next.updated);
      return next;
    }, function (e) {
      if (busyEl) busyEl.classList.remove('busy');
      toast(e.message, true);
      throw e;
    });
  }

  /* Controleer of de gepubliceerde site de nieuwste versie heeft. */
  var liveTimer = null;
  function watchLive(updated) {
    if (!(backend instanceof GitHubBackend)) return;
    var pill = $('#livestatus');
    var url = embedBase() ? new URL('../' + DATA_PATH, embedBase()) : null;
    if (!url) return;
    pill.hidden = false;
    pill.className = 'pill wait';
    pill.textContent = 'Publiceren…';
    clearInterval(liveTimer);
    var tries = 0;
    liveTimer = setInterval(function () {
      tries++;
      url.searchParams.set('t', Date.now());
      fetch(url.href, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
        if (d.updated && d.updated >= updated) {
          clearInterval(liveTimer);
          pill.className = 'pill ok';
          pill.textContent = 'Live ✓';
          refreshPreviews();
        }
      }).catch(function () {});
      if (tries > 30) {
        clearInterval(liveTimer);
        pill.className = 'pill';
        pill.textContent = 'Publicatie duurt lang – controleer GitHub Pages';
      }
    }, 8000);
  }

  /* ======================= Weergave ======================= */

  function render() {
    var q = ($('#search').value || '').trim().toLowerCase();
    var total = data.sponsors.length;
    $('#total').textContent = '(' + total + ')';

    Object.keys(CATS).forEach(function (cat) {
      var all = data.sponsors.filter(function (s) { return s.category === cat; });
      var shown = all.filter(function (s) { return !q || (s.name || '').toLowerCase().indexOf(q) >= 0; });
      $('[data-count="' + cat + '"]').textContent = '(' + all.length + ')';
      var list = $('[data-list="' + cat + '"]');
      list.replaceChildren.apply(list, shown.map(function (s) {
        var idx = all.indexOf(s);
        return card(s, idx === 0, idx === all.length - 1, !!q);
      }));
    });
  }

  function card(s, first, last, filtering) {
    var item = el('div', { class: 'item' });

    var seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Categorie' }, Object.keys(CATS).map(function (c) {
      return el('button', {
        type: 'button', class: c === s.category ? 'on' : '', text: CATS[c], 'aria-pressed': String(c === s.category),
        onclick: function () { if (c !== s.category) setCategory(s, c, item); }
      });
    }));

    item.append(
      el('div', { class: 'thumb' }, [el('img', { src: backend.logoUrl(s.logo), alt: s.name, loading: 'lazy' })]),
      el('div', { class: 'meta' }, [
        el('div', { class: 'name', text: s.name, title: s.name }),
        s.url ? el('a', { class: 'url', href: s.url, target: '_blank', rel: 'noopener', text: displayUrl(s.url) })
              : el('span', { class: 'url', text: 'geen website' })
      ]),
      el('div', { class: 'bar' }, [
        seg,
        el('span', { class: 'spacer' }),
        el('button', { type: 'button', class: 'btn icon', title: 'Naar voren', 'aria-label': 'Naar voren', text: '↑',
          disabled: first || filtering, onclick: function () { move(s, -1, item); } }),
        el('button', { type: 'button', class: 'btn icon', title: 'Naar achteren', 'aria-label': 'Naar achteren', text: '↓',
          disabled: last || filtering, onclick: function () { move(s, 1, item); } }),
        el('button', { type: 'button', class: 'btn icon', title: 'Bewerken', 'aria-label': 'Bewerken', text: '✎',
          onclick: function () { openEdit(s); } }),
        el('button', { type: 'button', class: 'btn icon danger', title: 'Verwijderen', 'aria-label': 'Verwijderen', text: '✕',
          onclick: function () { remove(s, item); } })
      ])
    );
    return item;
  }

  /* ======================= Acties ======================= */

  function setCategory(s, cat, item) {
    return run('Categorie ' + s.name + ': ' + CATS[cat], function (d) {
      var i = find(d, s.id);
      var sp = d.sponsors.splice(i, 1)[0];
      sp.category = cat;
      d.sponsors.push(sp); // achteraan in de nieuwe categorie
      return d;
    }, null, item).catch(function () {});
  }

  function move(s, dir, item) {
    return run('Volgorde: ' + s.name, function (d) {
      var i = find(d, s.id);
      var j = i + dir;
      while (j >= 0 && j < d.sponsors.length && d.sponsors[j].category !== s.category) j += dir;
      if (j < 0 || j >= d.sponsors.length) return d;
      var t = d.sponsors[i]; d.sponsors[i] = d.sponsors[j]; d.sponsors[j] = t;
      return d;
    }, null, item).catch(function () {});
  }

  function remove(s, item) {
    if (!confirm('Logo van "' + s.name + '" verwijderen? Het verdwijnt dan ook van de website.')) return Promise.resolve();
    return run('Logo verwijderd: ' + s.name, function (d) {
      d.sponsors.splice(find(d, s.id), 1);
      return d;
    }, { remove: [s.logo] }, item).catch(function () {});
  }

  /* ---------- Bewerken ---------- */
  var editing = null;
  function openEdit(s) {
    editing = s;
    var f = $('#editForm');
    f.name.value = s.name || '';
    f.url.value = s.url || '';
    f.category.value = s.category;
    f.file.value = '';
    $('#editPreview').src = backend.logoUrl(s.logo);
    $('#editDialog').showModal();
  }

  function saveEdit(ev) {
    ev.preventDefault();
    var s = editing;
    var f = $('#editForm');
    var name = f.name.value.trim();
    var url = normalizeUrl(f.url.value);
    var cat = f.category.value;
    var file = f.file.files[0];
    if (!name) return;
    if (f.url.value.trim() && !url) { toast('Dat is geen geldige website.', true); return; }

    var submit = $('button[type=submit]', f);
    submit.disabled = true;
    (file ? prepareImage(file, name) : Promise.resolve(null)).then(function (img) {
      return run('Sponsor bijgewerkt: ' + name, function (d) {
        var i = find(d, s.id);
        var sp = d.sponsors[i];
        sp.name = name;
        sp.url = url;
        if (img) sp.logo = img.path;
        if (sp.category !== cat) {
          sp.category = cat;
          d.sponsors.splice(i, 1);
          d.sponsors.push(sp);
        }
        return d;
      }, img ? { add: [img], remove: [s.logo] } : null);
    }).then(function () { $('#editDialog').close(); }, function (e) { if (e && !e.status) toast(e.message, true); })
      .then(function () { submit.disabled = false; });
  }

  /* ---------- Uploaden ---------- */
  function addFiles(files) {
    Array.prototype.forEach.call(files, function (file) {
      if (!/^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(file.type) && !/\.svg$/i.test(file.name)) {
        toast('"' + file.name + '" is geen ondersteunde afbeelding.', true);
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        toast('"' + file.name + '" is te groot (max. 15 MB).', true);
        return;
      }
      pending.push({ file: file, name: nameFromFile(file.name), url: '', category: 'ambassadeur', preview: URL.createObjectURL(file) });
    });
    renderPending();
  }

  function renderPending() {
    var box = $('#pending');
    box.replaceChildren.apply(box, pending.map(function (p, i) {
      var nameIn = el('input', { type: 'text', value: p.name, placeholder: 'Naam sponsor', 'aria-label': 'Naam sponsor',
        oninput: function (e) { p.name = e.target.value; } });
      var urlIn = el('input', { type: 'text', value: p.url, placeholder: 'Website (optioneel)', 'aria-label': 'Website',
        oninput: function (e) { p.url = e.target.value; } });
      var seg = el('div', { class: 'seg', role: 'group', 'aria-label': 'Categorie' }, Object.keys(CATS).map(function (c) {
        return el('button', { type: 'button', class: c === p.category ? 'on' : '', text: CATS[c], 'aria-pressed': String(c === p.category),
          onclick: function () { p.category = c; renderPending(); } });
      }));
      return el('div', { class: 'pitem' }, [
        el('div', { class: 'thumb' }, [el('img', { src: p.preview, alt: '' })]),
        nameIn, urlIn, seg,
        el('button', { type: 'button', class: 'btn icon', title: 'Weghalen', 'aria-label': 'Weghalen', text: '✕',
          onclick: function () { URL.revokeObjectURL(p.preview); pending.splice(i, 1); renderPending(); } })
      ]);
    }));
    $('#pendingActions').hidden = !pending.length;
  }

  function upload() {
    if (!pending.length) return;
    var missing = pending.filter(function (p) { return !p.name.trim(); });
    if (missing.length) { toast('Geef elk logo een naam.', true); return; }
    var bad = pending.filter(function (p) { return p.url.trim() && !normalizeUrl(p.url); });
    if (bad.length) { toast('Controleer de website bij "' + bad[0].name + '".', true); return; }

    var btn = $('#uploadBtn');
    btn.disabled = true;
    btn.textContent = 'Bezig…';
    var items = pending.slice();

    Promise.all(items.map(function (p) { return prepareImage(p.file, p.name.trim()); }))
      .then(function (imgs) {
        var entries = items.map(function (p, i) {
          return { id: rand(10), name: p.name.trim(), url: normalizeUrl(p.url), category: p.category, logo: imgs[i].path };
        });
        var names = entries.map(function (e) { return e.name; }).join(', ');
        return run('Logo\'s toegevoegd: ' + names, function (d) {
          d.sponsors = d.sponsors.concat(entries);
          return d;
        }, { add: imgs });
      })
      .then(function () {
        items.forEach(function (p) { URL.revokeObjectURL(p.preview); });
        pending = pending.filter(function (p) { return items.indexOf(p) < 0; });
        renderPending();
      }, function (e) { if (e && !e.status) toast(e.message, true); })
      .then(function () { btn.disabled = false; btn.textContent = 'Uploaden'; });
  }

  /* ======================= Embedcodes ======================= */

  function embedBase() {
    if (backend instanceof GitHubBackend) {
      var host = location.hostname;
      if (/\.github\.io$/i.test(host) || (host && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) && location.protocol.indexOf('http') === 0)) {
        return new URL('../embed/', location.href).href;
      }
      var owner = backend.owner.toLowerCase();
      if (backend.repo.toLowerCase() === owner + '.github.io') return 'https://' + owner + '.github.io/embed/';
      return 'https://' + owner + '.github.io/' + backend.repo + '/embed/';
    }
    return location.protocol.indexOf('http') === 0 ? new URL('../embed/', location.href).href : null;
  }

  var EMBEDS = [
    { file: 'carrousel.html', title: 'Carrousel (alle logo\'s)', query: '?bg=ffffff', height: 70,
      tip: 'Opties: speed (snelheid, standaard 40), height (logohoogte, standaard 40), gap (ruimte), bg (achtergrond, bijv. ffffff of transparent), direction=right, shuffle=1.' },
    { file: 'ambassadeurs.html', title: 'Ambassadeurs v/d Cross', query: '', height: 900,
      tip: 'Schaalt vanzelf mee met het embedvak (ook op mobiel): hoe hoger het vak, hoe groter de logo\'s. Opties: max (maximale kaarthoogte, standaard 140), size (vaste kaarthoogte), gap, card=0 (zonder witte kaart), align=left, bg, shuffle=1.' },
    { file: 'vrienden.html', title: 'Vrienden v/d Cross', query: '', height: 700,
      tip: 'Schaalt vanzelf mee met het embedvak (ook op mobiel). Opties: max (standaard 100), size, gap, card=0, align=left, bg, shuffle=1.' }
  ];

  function renderEmbeds() {
    var base = embedBase();
    var box = $('#embeds');
    if (!base) { box.textContent = 'Open deze pagina via de website om de embedcodes te zien.'; return; }
    box.replaceChildren.apply(box, EMBEDS.map(function (e) {
      var url = base + e.file + e.query;
      var code = '<iframe src="' + url + '" width="100%" height="' + e.height + '" style="border:0" loading="lazy" title="' + e.title + '"></iframe>';
      return el('div', { class: 'embed' }, [
        el('h3', { text: e.title }),
        el('code', { text: url }),
        el('div', { class: 'actions' }, [
          copyBtn('Kopieer link', url),
          copyBtn('Kopieer iframe-code', code),
          el('a', { class: 'btn ghost', href: url, target: '_blank', rel: 'noopener', text: 'Openen ↗' })
        ]),
        el('span', { class: 'muted', text: e.tip }),
        el('iframe', { src: url, height: Math.min(e.height, 320), loading: 'lazy', title: 'Voorbeeld ' + e.title })
      ]);
    }));
  }

  function refreshPreviews() {
    $$('#embeds iframe').forEach(function (f) { f.src = f.src; });
  }

  function copyBtn(label, text) {
    return el('button', { type: 'button', class: 'btn small', text: label, onclick: function (ev) {
      var b = ev.currentTarget;
      navigator.clipboard.writeText(text).then(function () {
        b.textContent = 'Gekopieerd ✓';
        setTimeout(function () { b.textContent = label; }, 1500);
      }, function () { prompt('Kopieer:', text); });
    } });
  }

  /* ======================= Verbinden ======================= */

  function loadSettings() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || sessionStorage.getItem(SETTINGS_KEY) || 'null'); } catch (e) { /* leeg */ }
    if (!s) {
      s = { branch: 'main' };
      // Op GitHub Pages (eigenaar.github.io/repo) vullen we eigenaar en repo zelf in
      var m = location.hostname.match(/^([^.]+)\.github\.io$/i);
      if (m) {
        s.owner = m[1];
        var first = location.pathname.split('/')[1];
        s.repo = first && first !== 'admin' ? first : m[1] + '.github.io';
      }
    }
    return s;
  }

  function saveSettings(s, remember) {
    localStorage.removeItem(SETTINGS_KEY);
    sessionStorage.removeItem(SETTINGS_KEY);
    (remember ? localStorage : sessionStorage).setItem(SETTINGS_KEY, JSON.stringify(s));
  }

  /* ======================= Wachtwoord ======================= */
  /*
   * Het GitHub-token staat versleuteld in admin/auth.json (AES-GCM, sleutel via PBKDF2
   * uit het wachtwoord). Alleen wie het wachtwoord kent, kan het token ontsleutelen.
   */

  function b64(buf) { return bytesToB64(new Uint8Array(buf)); }
  function unb64(str) {
    var bin = atob(str);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function deriveKey(password, salt, iter) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(password.trim()), 'PBKDF2', false, ['deriveKey'])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: salt, iterations: iter, hash: 'SHA-256' },
          base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }

  function encryptConfig(cfg, password) {
    var salt = crypto.getRandomValues(new Uint8Array(16));
    var iv = crypto.getRandomValues(new Uint8Array(12));
    var plain = new TextEncoder().encode(JSON.stringify(cfg));
    return deriveKey(password, salt, PBKDF2_ITER).then(function (key) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, plain);
    }).then(function (ct) {
      return { v: 1, kdf: 'PBKDF2-SHA256', iter: PBKDF2_ITER, salt: b64(salt), iv: b64(iv), data: b64(ct),
               created: new Date().toISOString() };
    });
  }

  function decryptConfig(auth, password) {
    return deriveKey(password, unb64(auth.salt), auth.iter).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(auth.iv) }, key, unb64(auth.data));
    }).then(function (plain) {
      return JSON.parse(new TextDecoder().decode(plain));
    }, function () {
      throw new Error('Onjuist wachtwoord.');
    });
  }

  function fetchAuth() {
    if (location.protocol.indexOf('http') !== 0) return Promise.resolve(null);
    var url = new URL('auth.json', location.href);
    url.searchParams.set('t', Date.now());
    return fetch(url.href, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (a) { return a && a.data && a.salt && a.iv ? a : null; })
      .catch(function () { return null; });
  }

  // Willekeurig wachtwoord: 5 groepjes van 4 tekens (± 115 bits), zonder verwarrende tekens
  function randomPassword() {
    var chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = [];
    var buf = new Uint32Array(20);
    crypto.getRandomValues(buf);
    for (var i = 0; i < 20; i++) out.push(chars[buf[i] % chars.length]);
    return out.join('').match(/.{4}/g).join('-');
  }

  var authInfo = null;

  function renderPasswordPanel() {
    var panel = $('#pwPanel');
    panel.hidden = !(backend instanceof GitHubBackend);
    $('#pwState').textContent = authInfo
      ? 'Er is een wachtwoord ingesteld (sinds ' + new Date(authInfo.created || Date.now()).toLocaleDateString('nl-NL') + '). Opnieuw opslaan vervangt het.'
      : 'Er is nog geen wachtwoord ingesteld. Beheerders hebben nu nog een GitHub-token nodig.';
  }

  function savePassword() {
    var pw = $('#pwInput').value.trim();
    if (pw.length < 12) { toast('Kies een wachtwoord van minstens 12 tekens.', true); return; }
    var cfg = { owner: backend.owner, repo: backend.repo, branch: backend.branch, token: backend.token };
    var btn = $('#pwSave');
    btn.disabled = true;
    btn.textContent = 'Bezig…';
    encryptConfig(cfg, pw).then(function (auth) {
      var p = queue.then(function () {
        return backend.commit('Beheerderswachtwoord ingesteld', null,
          { text: [{ path: AUTH_PATH, content: JSON.stringify(auth, null, 2) + '\n' }] });
      });
      queue = p.catch(function () {});
      return p.then(function () {
        authInfo = auth;
        renderPasswordPanel();
        toast('Wachtwoord opgeslagen. Over ongeveer een minuut kun je ermee inloggen.');
      });
    }).catch(function (e) { toast(e.message, true); })
      .then(function () { btn.disabled = false; btn.textContent = 'Wachtwoord opslaan'; });
  }

  function showConnect() {
    $('#connect').hidden = false;
    $('#connect').open = true;
  }

  function showLogin() {
    $('#login').hidden = false;
    $('#connect').hidden = true;
    setTimeout(function () { $('#loginForm').password.focus(); }, 0);
  }

  function start(b, label) {
    backend = b;
    return b.load().then(function (d) {
      data = d;
      $('#app').hidden = false;
      $('#connect').open = false;
      $('#connstate').textContent = label;
      $('#logout').hidden = b instanceof DemoBackend;
      $('#login').hidden = true;
      render();
      renderEmbeds();
      renderPasswordPanel();
    });
  }

  function init() {
    var f = $('#connectForm');
    var s = loadSettings();
    ['owner', 'repo', 'branch', 'token'].forEach(function (k) { if (s[k]) f[k].value = s[k]; });

    f.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var cfg = {
        owner: f.owner.value.trim(), repo: f.repo.value.trim(),
        branch: f.branch.value.trim() || 'main', token: f.token.value.trim()
      };
      var btn = $('button[type=submit]', f);
      btn.disabled = true;
      start(new GitHubBackend(cfg), 'Verbonden met ' + cfg.owner + '/' + cfg.repo)
        .then(function () { saveSettings(cfg, f.remember.checked); toast('Verbonden.'); },
              function (e) { toast(e.message, true); })
        .then(function () { btn.disabled = false; });
    });

    var lf = $('#loginForm');
    lf.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var btn = $('button[type=submit]', lf);
      btn.disabled = true;
      btn.textContent = 'Controleren…';
      decryptConfig(authInfo, lf.password.value)
        .then(function (cfg) {
          return start(new GitHubBackend(cfg), 'Ingelogd met wachtwoord').then(function () {
            saveSettings(cfg, lf.remember.checked);
          });
        })
        .catch(function (e) {
          toast(e.message, true);
          lf.password.select();
        })
        .then(function () { btn.disabled = false; btn.textContent = 'Inloggen'; });
    });
    $('#useToken').addEventListener('click', function () {
      $('#login').hidden = true;
      showConnect();
    });

    $('#pwGenerate').addEventListener('click', function () {
      $('#pwInput').value = randomPassword();
      $('#pwInput').type = 'text';
    });
    $('#pwShow').addEventListener('click', function () {
      var i = $('#pwInput');
      i.type = i.type === 'password' ? 'text' : 'password';
    });
    $('#pwCopy').addEventListener('click', function (ev) {
      var v = $('#pwInput').value;
      if (!v) return;
      var b = ev.currentTarget;
      navigator.clipboard.writeText(v).then(function () {
        b.textContent = 'Gekopieerd ✓';
        setTimeout(function () { b.textContent = 'Kopiëren'; }, 1500);
      }, function () { prompt('Kopieer:', v); });
    });
    $('#pwSave').addEventListener('click', savePassword);

    $('#logout').addEventListener('click', function () {
      localStorage.removeItem(SETTINGS_KEY);
      sessionStorage.removeItem(SETTINGS_KEY);
      location.reload();
    });

    // Uploadvak
    var drop = $('#drop');
    $('#fileInput').addEventListener('change', function (e) { addFiles(e.target.files); e.target.value = ''; });
    ['dragenter', 'dragover'].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.add('over'); });
    });
    ['dragleave', 'drop'].forEach(function (t) {
      drop.addEventListener(t, function (e) { e.preventDefault(); drop.classList.remove('over'); });
    });
    drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
    $('#uploadBtn').addEventListener('click', upload);
    $('#clearPending').addEventListener('click', function () {
      pending.forEach(function (p) { URL.revokeObjectURL(p.preview); });
      pending = [];
      renderPending();
    });
    $$('[data-all]').forEach(function (b) {
      b.addEventListener('click', function () {
        pending.forEach(function (p) { p.category = b.dataset.all; });
        renderPending();
      });
    });

    $('#search').addEventListener('input', render);

    // Bewerkvenster
    $('#editForm').addEventListener('submit', saveEdit);
    $('#editCancel').addEventListener('click', function () { $('#editDialog').close(); });
    $('#editDelete').addEventListener('click', function () {
      var s = editing;
      $('#editDialog').close();
      remove(s);
    });

    // Opstarten
    if (new URLSearchParams(location.search).has('demo')) {
      var mode = $('#mode');
      mode.hidden = false;
      mode.textContent = 'Demo – wijzigingen blijven alleen in deze browser';
      $('#connect').hidden = true;
      start(new DemoBackend(), 'Demo');
    } else {
      fetchAuth().then(function (auth) {
        authInfo = auth;
        if (s.token && s.owner && s.repo) {
          return start(new GitHubBackend(s), 'Verbonden met ' + s.owner + '/' + s.repo)
            .catch(function (e) {
              toast(e.message, true);
              if (auth) showLogin(); else showConnect();
            });
        }
        if (auth) showLogin();
        else showConnect();
      });
    }
  }

  init();
})();
