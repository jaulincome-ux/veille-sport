// Vérifie la sélection écrite par Claude (data/weeks/<semaine>.json), calcule le score final,
// trie, puis met à jour data/index.json et data/seen.json.
// Usage : node scripts/publish.mjs 2026-W50
import { readFile, writeFile } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url).pathname;
const week = process.argv[2];
if (!/^\d{4}-W\d{2}$/.test(week ?? '')) { console.error('Usage : node scripts/publish.mjs AAAA-Wss'); process.exit(1); }

const readJson = async (p, f) => { try { return JSON.parse(await readFile(p, 'utf8')); } catch (e) { if (f !== undefined) return f; throw e; } };
const tax = await readJson(`${ROOT}data/taxonomy.json`);
const data = await readJson(`${ROOT}data/weeks/${week}.json`);
const catIds = new Set([...tax.categories.map((c) => c.id), 'sports', 'interets']);
const sportIds = new Set(tax.sports.map((s) => s.id));
const SUMMARY_KEYS = ['objectif', 'population', 'protocole', 'resultats', 'application', 'limites'];

const errors = [];
const seenPmid = new Set();
for (const [i, s] of (data.studies ?? []).entries()) {
  const where = `étude #${i} (${s.pmid ?? '?'})`;
  for (const k of ['pmid', 'title', 'title_fr', 'journal', 'url', 'category', 'design']) if (!s[k]) errors.push(`${where} : champ « ${k} » manquant`);
  if (seenPmid.has(s.pmid)) errors.push(`${where} : doublon`);
  seenPmid.add(s.pmid);
  if (!catIds.has(s.category)) errors.push(`${where} : catégorie inconnue « ${s.category} »`);
  for (const sp of s.sports ?? []) if (!sportIds.has(sp)) errors.push(`${where} : sport inconnu « ${sp} »`);
  for (const k of ['reliability', 'importance']) if (!(Number.isInteger(s[k]) && s[k] >= 1 && s[k] <= 5)) errors.push(`${where} : « ${k} » doit être un entier de 1 à 5`);
  for (const k of SUMMARY_KEYS) if (!s.summary?.[k]) errors.push(`${where} : résumé.${k} manquant`);
}
if (!data.studies?.length) errors.push('aucune étude');
const perCat = {};
for (const s of data.studies ?? []) perCat[s.category] = (perCat[s.category] ?? 0) + 1;
for (const c of tax.categories) if ((perCat[c.id] ?? 0) > 5) errors.push(`catégorie ${c.id} : ${perCat[c.id]} études (max 5)`);

if (errors.length) { console.error('❌ Erreurs :\n- ' + errors.join('\n- ')); process.exit(1); }

for (const s of data.studies) {
  s.score = +(s.reliability * 0.55 + s.importance * 0.45).toFixed(2);
  s.sports ??= [];
  s.interests ??= [];
}
data.studies.sort((a, b) => b.score - a.score);
data.week = week;
data.published_at = new Date().toISOString();
await writeFile(`${ROOT}data/weeks/${week}.json`, JSON.stringify(data, null, 1));

const index = await readJson(`${ROOT}data/index.json`, { weeks: [] });
index.weeks = index.weeks.filter((w) => w.week !== week);
index.weeks.unshift({ week, period: data.period, count: data.studies.length, published_at: data.published_at, headline: data.headline ?? '' });
index.weeks.sort((a, b) => b.week.localeCompare(a.week));
index.latest = index.weeks[0].week;
await writeFile(`${ROOT}data/index.json`, JSON.stringify(index, null, 1));

// Toutes les études candidates de la semaine sont marquées « vues » pour ne pas revenir.
const cand = await readJson(`${ROOT}data/candidates/${week}.json`, { articles: {} });
const seen = new Set(await readJson(`${ROOT}data/seen.json`, []));
for (const id of [...Object.keys(cand.articles), ...data.studies.map((s) => s.pmid)]) seen.add(String(id));
await writeFile(`${ROOT}data/seen.json`, JSON.stringify([...seen]));

console.log(`✅ ${week} publiée : ${data.studies.length} études. Répartition :`, perCat);
