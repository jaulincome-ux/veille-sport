// Veille Sport — application (PWA) sans framework.
const CFG = window.CONFIG ?? {};
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  tab: 'semaine',
  taxonomy: null,
  index: { weeks: [] },
  week: null,       // données de la semaine affichée
  filter: 'all',
  libFilter: 'all',
  libQuery: '',
  library: [],      // études enregistrées
  prefs: { sports: [], interests: [] },
  user: null,
};

// ---------- Supabase (facultatif : sans lui, tout est stocké sur l'appareil) ----------
let sb = null;
async function initSupabase() {
  if (!CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY) return;
  try {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    sb = createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY, { auth: { persistSession: true, detectSessionInUrl: true } });
    const { data } = await sb.auth.getSession();
    state.user = data.session?.user ?? null;
    sb.auth.onAuthStateChange(async (_e, session) => {
      const was = state.user?.id;
      state.user = session?.user ?? null;
      if (state.user && state.user.id !== was) { await migrateLocal(); await loadUserData(); render(); }
    });
  } catch (e) {
    console.warn('Supabase indisponible', e);
  }
}
const cloud = () => Boolean(sb && state.user);

const LS_LIB = 'vs.library', LS_PREFS = 'vs.prefs';
const lsGet = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch { return f; } };
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

async function loadUserData() {
  if (cloud()) {
    const [lib, prefs] = await Promise.all([
      sb.from('library').select('*').order('added_at', { ascending: false }),
      sb.from('preferences').select('*').maybeSingle(),
    ]);
    if (!lib.error) state.library = lib.data;
    if (!prefs.error && prefs.data) state.prefs = { sports: prefs.data.sports ?? [], interests: prefs.data.interests ?? [] };
  } else {
    state.library = lsGet(LS_LIB, []);
    state.prefs = lsGet(LS_PREFS, { sports: [], interests: [] });
  }
}

// Au premier login, on envoie dans le cloud ce qui avait été enregistré sur l'appareil.
async function migrateLocal() {
  const local = lsGet(LS_LIB, []);
  const prefs = lsGet(LS_PREFS, null);
  if (local.length) {
    const rows = local.map(({ id, user_id, ...r }) => r);
    const { error } = await sb.from('library').upsert(rows, { onConflict: 'user_id,pmid', ignoreDuplicates: true });
    if (!error) { localStorage.removeItem(LS_LIB); toast(`${rows.length} étude(s) transférée(s) dans ta bibliothèque en ligne`); }
  }
  if (prefs && (prefs.sports.length || prefs.interests.length)) {
    const { data } = await sb.from('preferences').select('user_id').maybeSingle();
    if (!data) await sb.from('preferences').upsert({ ...prefs, user_id: state.user.id });
    localStorage.removeItem(LS_PREFS);
  }
}

const LIB_FIELDS = ['pmid', 'doi', 'title', 'title_fr', 'authors', 'authors_full', 'journal', 'year', 'volume', 'issue', 'pages', 'url', 'free_url', 'category', 'sports', 'design', 'reliability', 'importance', 'summary'];

async function addToLibrary(study) {
  const row = Object.fromEntries(LIB_FIELDS.map((k) => [k, study[k] ?? null]));
  row.status = 'a_lire'; row.avis = ''; row.added_at = new Date().toISOString();
  if (cloud()) {
    const { data, error } = await sb.from('library').insert(row).select().single();
    if (error) return toast('Erreur : ' + error.message);
    state.library.unshift(data);
  } else {
    row.id = crypto.randomUUID();
    state.library.unshift(row);
    lsSet(LS_LIB, state.library);
  }
  toast('Ajoutée à ta bibliothèque 📚');
}

async function updateLibrary(id, patch) {
  const item = state.library.find((x) => x.id === id);
  if (!item) return;
  Object.assign(item, patch, { updated_at: new Date().toISOString() });
  if (cloud()) {
    const { error } = await sb.from('library').update({ ...patch, updated_at: item.updated_at }).eq('id', id);
    if (error) toast('Erreur : ' + error.message);
  } else lsSet(LS_LIB, state.library);
}

async function removeFromLibrary(id) {
  state.library = state.library.filter((x) => x.id !== id);
  if (cloud()) await sb.from('library').delete().eq('id', id);
  else lsSet(LS_LIB, state.library);
}

async function savePrefs() {
  if (cloud()) {
    const { error } = await sb.from('preferences').upsert({ user_id: state.user.id, ...state.prefs, updated_at: new Date().toISOString() });
    if (error) return toast('Erreur : ' + error.message);
  } else lsSet(LS_PREFS, state.prefs);
  toast('Préférences enregistrées — prises en compte dès la prochaine veille');
}

// ---------- Données ----------
async function getJson(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(res.status);
  return res.json();
}
async function loadWeek(id) {
  state.week = id ? await getJson(`data/weeks/${id}.json`).catch(() => null) : null;
}

// ---------- Rendu ----------
const catLabel = (id) => {
  if (id === 'sports') return { label: 'Sports — à la une', emoji: '🏅' };
  if (id === 'interets') return { label: "Mes centres d'intérêt", emoji: '🎯' };
  return state.taxonomy.categories.find((c) => c.id === id) ?? { label: id, emoji: '•' };
};
const sportLabel = (id) => state.taxonomy.sports.find((s) => s.id === id) ?? { label: id, emoji: '' };
const stars = (n) => `<span class="stars" aria-label="${n} sur 5">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
const dots = (n) => `<span class="dots" aria-label="${n} sur 5">${'●'.repeat(n)}${'○'.repeat(5 - n)}</span>`;
const inLibrary = (s) => state.library.find((x) => (s.pmid && x.pmid === s.pmid) || (s.doi && x.doi === s.doi));

function summaryBlock(s) {
  if (!s.summary) return '';
  const sm = s.summary;
  const item = (k, label, cls = '') => sm[k] ? `<dt>${label}</dt><dd class="${cls}">${esc(sm[k])}</dd>` : '';
  return `<details><summary>Résumé</summary><dl class="sum">
    ${item('objectif', 'Objectif')}${item('population', 'Population')}${item('protocole', 'Protocole')}
    ${item('resultats', 'Résultats clés')}${item('application', '👉 Application terrain', 'app')}${item('limites', 'Limites')}
  </dl>${s.reliability_note ? `<p class="notes"><b>Fiabilité :</b> ${esc(s.reliability_note)}<br><b>Importance :</b> ${esc(s.importance_note ?? '')}</p>` : ''}</details>`;
}

function studyCard(s, rank) {
  const saved = inLibrary(s);
  const sports = (s.sports ?? []).map((id) => { const sp = sportLabel(id); return `<span class="badge">${sp.emoji} ${esc(sp.label)}</span>`; }).join('');
  return `<article class="card">
    <h3>${rank ? `<span class="rank">#${rank}</span>` : ''}${esc(s.title_fr || s.title)}</h3>
    ${s.title_fr ? `<p class="orig">${esc(s.title)}</p>` : ''}
    <div class="meta"><span>${esc(s.journal)}${s.year ? ' · ' + esc(s.year) : ''}</span><span>${esc(s.authors ?? '')}</span></div>
    <div class="badges">
      <span class="badge rel">Fiabilité ${stars(s.reliability)}</span>
      <span class="badge">Importance ${dots(s.importance)}</span>
      <span class="badge">${esc(s.design ?? '')}</span>
      ${s.n ? `<span class="badge">n : ${esc(s.n)}</span>` : ''}
      ${sports}
    </div>
    ${summaryBlock(s)}
    <div class="actions">
      <a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">🔗 ${s.doi ? 'DOI' : 'PubMed'}</a>
      ${s.free_url ? `<a class="btn" href="${esc(s.free_url)}" target="_blank" rel="noopener">📖 Texte intégral gratuit</a>` : ''}
      <button class="btn ${saved ? 'saved' : 'primary'}" data-save="${esc(s.pmid)}" ${saved ? 'disabled' : ''}>${saved ? '✓ Dans ma bibliothèque' : '＋ Bibliothèque'}</button>
    </div>
  </article>`;
}

function weekHeader() {
  const w = state.week;
  const fmt = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  return `<p class="intro">Publications indexées du ${fmt(w.period.from)} au ${fmt(w.period.to)} · ${w.studies.length} études sélectionnées, classées par fiabilité et importance.</p>`;
}

function renderSemaine() {
  if (!state.week) return emptyState('🕐', "Aucune veille publiée pour l'instant", 'La première sélection arrivera samedi à 10h.');
  const studies = state.week.studies;
  const cats = [...state.taxonomy.categories.map((c) => c.id), 'sports', 'interets'].filter((id) => studies.some((s) => s.category === id));
  const chips = [['all', 'Tout'], ['top', '⭐ Top 10'], ...cats.map((id) => [id, `${catLabel(id).emoji} ${catLabel(id).label}`])]
    .map(([id, label]) => `<button class="chip ${state.filter === id ? 'on' : ''}" data-filter="${id}">${esc(label)}</button>`).join('');
  let body;
  if (state.filter === 'top') {
    body = studies.slice().sort((a, b) => b.score - a.score).slice(0, 10).map((s, i) => studyCard(s, i + 1)).join('');
  } else {
    body = cats.filter((id) => state.filter === 'all' || state.filter === id).map((id) => {
      const list = studies.filter((s) => s.category === id).sort((a, b) => b.score - a.score);
      const c = catLabel(id);
      return `<h2>${c.emoji} ${esc(c.label)} <span class="count">${list.length}</span></h2>${list.map((s, i) => studyCard(s, i + 1)).join('')}`;
    }).join('');
  }
  return `${weekHeader()}<div class="chips">${chips}</div>
    <div class="legend">Fiabilité ★ = niveau de preuve (design, échantillon, revue) · Importance ● = intérêt pratique pour un préparateur physique</div>
    ${body}`;
}

function renderSports() {
  const favs = state.prefs.sports;
  if (!favs.length) return emptyState('🏅', 'Aucun sport favori', `Choisis tes sports dans <a href="#" data-goto="reglages">Réglages</a> : tu verras ici les études qui les concernent.`);
  if (!state.week) return emptyState('🕐', 'Pas encore de veille publiée', '');
  const studies = state.week.studies;
  const chips = favs.map((id) => `<span class="chip on">${sportLabel(id).emoji} ${esc(sportLabel(id).label)}</span>`).join('');
  const blocks = favs.map((id) => {
    const list = studies.filter((s) => (s.sports ?? []).includes(id)).sort((a, b) => b.score - a.score);
    const sp = sportLabel(id);
    return `<h2>${sp.emoji} ${esc(sp.label)} <span class="count">${list.length}</span></h2>${list.length ? list.map((s, i) => studyCard(s, i + 1)).join('') : '<p class="intro">Rien de marquant cette semaine.</p>'}`;
  }).join('');
  const interests = state.prefs.interests.length ? (() => {
    const list = studies.filter((s) => (s.interests ?? []).length);
    return `<h2>🎯 Centres d'intérêt <span class="count">${list.length}</span></h2>${list.map((s) => studyCard(s)).join('')}`;
  })() : '';
  return `<div class="chips wrap">${chips}</div>${blocks}${interests}`;
}

function renderBiblio() {
  const q = state.libQuery.toLowerCase();
  const list = state.library.filter((x) =>
    (state.libFilter === 'all' || x.status === state.libFilter) &&
    (!q || [x.title, x.title_fr, x.journal, x.authors, x.avis, x.doi].join(' ').toLowerCase().includes(q)));
  const counts = { all: state.library.length, a_lire: state.library.filter((x) => x.status === 'a_lire').length, lu: state.library.filter((x) => x.status === 'lu').length };
  const seg = [['all', 'Toutes'], ['a_lire', 'À lire'], ['lu', 'Lues']].map(([id, l]) => `<button class="${state.libFilter === id ? 'on' : ''}" data-libfilter="${id}">${l} (${counts[id]})</button>`).join('');
  const sync = cloud() ? '☁️ Synchronisée sur tous tes appareils' : '📱 Stockée sur cet appareil uniquement — connecte-toi dans Réglages pour la retrouver partout';
  const items = list.map((x) => `<article class="card" data-id="${esc(x.id)}">
      <h3>${esc(x.title_fr || x.title)}</h3>
      ${x.title_fr ? `<p class="orig">${esc(x.title)}</p>` : ''}
      <div class="meta"><span>${esc(x.journal ?? '')}${x.year ? ' · ' + esc(x.year) : ''}</span><span>${x.doi ? 'DOI : ' + esc(x.doi) : ''}</span></div>
      <div class="badges">
        <span class="status-dot status-${x.status}">${x.status === 'lu' ? '✓ Lue' : '⏳ À lire'}</span>
        ${x.reliability ? `<span class="badge">Fiabilité ${stars(x.reliability)}</span>` : ''}
        ${x.category ? `<span class="badge">${catLabel(x.category).emoji} ${esc(catLabel(x.category).label)}</span>` : ''}
      </div>
      ${summaryBlock(x)}
      <div class="field"><label>Mon avis</label><textarea data-avis="${esc(x.id)}" placeholder="Ce que j'en retiens, comment je l'applique…">${esc(x.avis ?? '')}</textarea></div>
      <div class="actions">
        <button class="btn ${x.status === 'lu' ? '' : 'primary'}" data-toggle="${esc(x.id)}">${x.status === 'lu' ? '↩︎ Remettre à lire' : '✓ Marquer comme lue'}</button>
        <a class="btn" href="${esc(x.url)}" target="_blank" rel="noopener">🔗 Lire</a>
        ${x.free_url ? `<a class="btn" href="${esc(x.free_url)}" target="_blank" rel="noopener">📖 Gratuit</a>` : ''}
        <button class="btn danger" data-remove="${esc(x.id)}">Retirer</button>
      </div>
    </article>`).join('');
  return `<p class="intro">${sync}</p>
    <div class="row"><input type="search" id="libSearch" placeholder="Rechercher (titre, revue, avis, DOI…)" value="${esc(state.libQuery)}"></div>
    <div class="row" style="margin:10px 0;justify-content:space-between;flex-wrap:wrap"><div class="seg">${seg}</div>
      <div class="row"><button class="btn" data-export="ris" ${state.library.length ? '' : 'disabled'}>⬇︎ Zotero (.ris)</button><button class="btn" data-export="bib" ${state.library.length ? '' : 'disabled'}>⬇︎ BibTeX</button></div></div>
    ${items || emptyState('📚', state.library.length ? 'Aucun résultat' : 'Ta bibliothèque est vide', state.library.length ? '' : 'Ajoute des études depuis la veille avec « ＋ Bibliothèque ».')}`;
}

function renderReglages() {
  const sports = state.taxonomy.sports.map((s) => `<button class="chip ${state.prefs.sports.includes(s.id) ? 'on' : ''}" data-sport="${s.id}">${s.emoji} ${esc(s.label)}</button>`).join('');
  const interests = state.prefs.interests.map((t, i) => `<button class="chip on" data-rmint="${i}">${esc(t)} ✕</button>`).join('');
  let account;
  if (!sb) account = `<p class="intro">Synchronisation non configurée (Supabase). Ta bibliothèque reste sur cet appareil.</p>`;
  else if (state.user) account = `<p>Connecté : <b>${esc(state.user.email)}</b></p><button class="btn" id="logout">Se déconnecter</button>`;
  else account = `<p class="intro">Connecte-toi pour retrouver ta bibliothèque sur ton téléphone et ton ordinateur. Tu recevras un lien de connexion par email (pas de mot de passe).</p>
    <div class="row"><input type="email" id="email" placeholder="ton@email.com" autocomplete="email"><button class="btn primary" id="login">Recevoir le lien</button></div>`;
  const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window;
  const perm = pushSupported ? Notification.permission : 'unsupported';
  const notif = !pushSupported ? '<p class="intro">Notifications non prises en charge sur ce navigateur. Sur Android, installe l\'app depuis Chrome (menu ⋮ → « Installer l\'application »).</p>'
    : !cloud() ? '<p class="intro">Connecte-toi d\'abord (ci-dessus) pour activer la notification du samedi 10h.</p>'
    : perm === 'denied' ? '<p class="intro">Notifications bloquées : autorise-les dans les paramètres du navigateur pour ce site.</p>'
    : `<button class="btn primary" id="enablePush">🔔 ${perm === 'granted' ? 'Réactiver' : 'Activer'} la notification du samedi 10h</button>`;
  return `
    <section class="card"><h3>👤 Compte & synchronisation</h3>${account}</section>
    <section class="card"><h3>🔔 Notifications</h3>${notif}</section>
    <section class="card"><h3>🏅 Mes sports</h3><p class="intro">3 études par sport choisi chaque semaine, en plus de la sélection générale.</p><div class="chips wrap">${sports}</div>
      <div class="actions"><button class="btn primary" id="savePrefs">Enregistrer</button></div></section>
    <section class="card"><h3>🎯 Centres d'intérêt</h3><p class="intro">Mots-clés en anglais (ex. « hamstring strain », « velocity based training », « menstrual cycle »). 3 études par thème chaque semaine.</p>
      <div class="chips wrap">${interests || '<span class="intro">Aucun pour l\'instant.</span>'}</div>
      <div class="row" style="margin-top:8px"><input type="text" id="newInterest" placeholder="Nouveau thème"><button class="btn" id="addInterest">Ajouter</button></div>
      <div class="actions"><button class="btn primary" id="savePrefs2">Enregistrer</button></div></section>
    <section class="card"><h3>ℹ️ À propos</h3><p class="intro">Études issues de PubMed (revues à comité de lecture uniquement, pas de preprints), collectées chaque samedi, puis sélectionnées et résumées en français par Claude. Les résumés sont faits à partir des abstracts : vérifie toujours l'article original avant de l'appliquer.</p></section>`;
}

function emptyState(icon, title, text) {
  return `<div class="empty"><div class="big">${icon}</div><p><b>${title}</b></p><p>${text}</p></div>`;
}

function render() {
  const view = $('#view');
  const fn = { semaine: renderSemaine, sports: renderSports, biblio: renderBiblio, reglages: renderReglages }[state.tab];
  view.innerHTML = fn();
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.tab));
  $('#weekSelect').hidden = !['semaine', 'sports'].includes(state.tab) || !state.index.weeks.length;
}

function renderWeekSelect() {
  const sel = $('#weekSelect');
  sel.innerHTML = state.index.weeks.map((w) => {
    const d = new Date(w.period.to + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    return `<option value="${w.week}">Semaine du ${d} (${w.count})</option>`;
  }).join('');
  if (state.week) sel.value = state.week.week;
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3200);
}

// ---------- Export Zotero ----------
function exportLibrary(kind) {
  const items = state.library;
  let out = '';
  if (kind === 'ris') {
    out = items.map((x) => {
      const lines = ['TY  - JOUR'];
      lines.push(`TI  - ${x.title}`);
      for (const a of (x.authors_full?.length ? x.authors_full : (x.authors ? x.authors.split(', ').filter((a) => a !== 'et al.') : []))) lines.push(`AU  - ${a}`);
      if (x.journal) lines.push(`JO  - ${x.journal}`);
      if (x.year) lines.push(`PY  - ${x.year}`);
      if (x.volume) lines.push(`VL  - ${x.volume}`);
      if (x.issue) lines.push(`IS  - ${x.issue}`);
      if (x.pages) lines.push(`SP  - ${x.pages}`);
      if (x.doi) lines.push(`DO  - ${x.doi}`);
      if (x.url) lines.push(`UR  - ${x.url}`);
      if (x.pmid) lines.push(`AN  - PMID:${x.pmid}`);
      lines.push(`KW  - ${x.status === 'lu' ? 'lu' : 'à lire'}`);
      if (x.category) lines.push(`KW  - ${catLabel(x.category).label}`);
      if (x.summary?.application) lines.push(`AB  - ${x.summary.application}`);
      if (x.avis) lines.push(`N1  - Mon avis : ${x.avis.replace(/\n/g, ' ')}`);
      lines.push('ER  - ');
      return lines.join('\r\n');
    }).join('\r\n\r\n');
  } else {
    const clean = (s) => String(s ?? '').replace(/[{}]/g, '');
    out = items.map((x, i) => {
      const first = (x.authors_full?.[0] ?? x.authors ?? 'etude').split(/[ ,]/)[0].replace(/[^A-Za-z]/g, '') || 'etude';
      const key = `${first}${x.year ?? ''}_${x.pmid ?? i}`;
      const authors = (x.authors_full?.length ? x.authors_full : []).join(' and ');
      const f = [['title', x.title], ['author', authors], ['journal', x.journal], ['year', x.year], ['volume', x.volume], ['number', x.issue], ['pages', x.pages], ['doi', x.doi], ['url', x.url], ['pmid', x.pmid], ['keywords', x.status === 'lu' ? 'lu' : 'a lire'], ['note', x.avis ? `Mon avis : ${x.avis}` : '']]
        .filter(([, v]) => v).map(([k, v]) => `  ${k} = {${clean(v)}}`).join(',\n');
      return `@article{${key},\n${f}\n}`;
    }).join('\n\n');
  }
  const blob = new Blob([out], { type: 'text/plain;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bibliotheque-veille-sport.${kind}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(kind === 'ris' ? 'Fichier .ris téléchargé : ouvre-le avec Zotero (Fichier → Importer)' : 'Fichier BibTeX téléchargé');
}

// ---------- Notifications ----------
function urlB64ToUint8Array(base64) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}
async function enablePush() {
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') return toast('Notifications refusées');
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(CFG.VAPID_PUBLIC_KEY) });
    const json = sub.toJSON();
    const { error } = await sb.from('push_subscriptions').upsert({ endpoint: json.endpoint, subscription: json, user_id: state.user.id });
    if (error) throw error;
    toast('🔔 Notification activée : rendez-vous samedi 10h !');
    render();
  } catch (e) {
    toast('Erreur : ' + e.message);
  }
}

// ---------- Événements ----------
document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button, a');
  if (!t) return;
  const d = t.dataset;
  if (d.tab) { state.tab = d.tab; render(); window.scrollTo(0, 0); return; }
  if (d.goto) { ev.preventDefault(); state.tab = d.goto; render(); return; }
  if (d.filter) { state.filter = d.filter; render(); return; }
  if (d.libfilter) { state.libFilter = d.libfilter; render(); return; }
  if (d.save) {
    const s = state.week?.studies.find((x) => x.pmid === d.save);
    if (s && !inLibrary(s)) { t.disabled = true; await addToLibrary(s); render(); }
    return;
  }
  if (d.toggle) { const x = state.library.find((i) => i.id === d.toggle); await updateLibrary(x.id, { status: x.status === 'lu' ? 'a_lire' : 'lu' }); render(); return; }
  if (d.remove) { if (confirm('Retirer cette étude de ta bibliothèque ? Ton avis sera supprimé.')) { await removeFromLibrary(d.remove); render(); } return; }
  if (d.export) { exportLibrary(d.export); return; }
  if (d.sport) {
    const s = state.prefs.sports;
    state.prefs.sports = s.includes(d.sport) ? s.filter((x) => x !== d.sport) : [...s, d.sport];
    t.classList.toggle('on');
    return;
  }
  if (d.rmint) { state.prefs.interests.splice(+d.rmint, 1); render(); return; }
  switch (t.id) {
    case 'savePrefs': case 'savePrefs2': await savePrefs(); render(); break;
    case 'addInterest': {
      const v = $('#newInterest').value.trim();
      if (v && !state.prefs.interests.includes(v)) { state.prefs.interests.push(v); render(); }
      break;
    }
    case 'login': {
      const email = $('#email').value.trim();
      if (!email) return;
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      toast(error ? 'Erreur : ' + error.message : '📧 Lien envoyé ! Ouvre-le depuis ta boîte mail.');
      break;
    }
    case 'logout': await sb.auth.signOut(); await loadUserData(); render(); break;
    case 'enablePush': await enablePush(); break;
  }
});

let avisTimer;
document.addEventListener('input', (ev) => {
  if (ev.target.id === 'libSearch') {
    state.libQuery = ev.target.value;
    const pos = ev.target.selectionStart;
    render();
    const el = $('#libSearch'); el.focus(); el.setSelectionRange(pos, pos);
  }
  if (ev.target.dataset.avis) {
    const id = ev.target.dataset.avis, val = ev.target.value;
    clearTimeout(avisTimer);
    avisTimer = setTimeout(async () => { await updateLibrary(id, { avis: val }); toast('Avis enregistré'); }, 900);
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter' && ev.target.id === 'newInterest') $('#addInterest').click();
  if (ev.key === 'Enter' && ev.target.id === 'email') $('#login').click();
});
$('#weekSelect').addEventListener('change', async (ev) => { await loadWeek(ev.target.value); state.filter = 'all'; render(); });

// ---------- Démarrage ----------
(async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
  const params = new URLSearchParams(location.search);
  if (params.get('tab')) state.tab = params.get('tab');
  await initSupabase();
  [state.taxonomy, state.index] = await Promise.all([getJson('data/taxonomy.json'), getJson('data/index.json').catch(() => ({ weeks: [] }))]);
  await loadUserData();
  await loadWeek(params.get('week') && state.index.weeks.some((w) => w.week === params.get('week')) ? params.get('week') : state.index.latest);
  renderWeekSelect();
  render();
})();
