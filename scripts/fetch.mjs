// Collecte hebdomadaire des études candidates sur PubMed (revues à comité de lecture uniquement).
// Lancé par GitHub Actions le samedi matin. Écrit data/candidates/<semaine>.json
// que la tâche Claude transformera ensuite en sélection résumée.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { XMLParser } from 'fast-xml-parser';
import { isoWeek, periodFor } from './week.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';
const TOOL = 'tool=veille-sport';
const PER_CATEGORY = 10;   // candidats transmis à Claude par catégorie (il en garde 5)
const PER_SPORT = 6;       // candidats par sport préféré (il en garde 3)
const HIGHLIGHTS = 12;     // candidats « à la une » tous sports confondus (il en garde 5)
const PER_INTEREST = 6;    // candidats par centre d'intérêt (il en garde 3)
const ABSTRACT_MAX = 2600;

const COMMON_FILTER = ' AND hasabstract AND (english[la] OR french[la]) NOT (preprint[pt] OR editorial[pt] OR letter[pt] OR comment[pt] OR erratum[pt] OR "published erratum"[pt] OR "retracted publication"[pt] OR "retraction of publication"[pt] OR news[pt] OR "case reports"[pt])';

// Revues de référence en sciences du sport (bonus de fiabilité)
const TOP_JOURNALS = [
  'br j sports med', 'sports med', 'med sci sports exerc', 'j appl physiol', 'scand j med sci sports',
  'int j sports physiol perform', 'j strength cond res', 'eur j appl physiol', 'j sports sci',
  'am j sports med', 'j physiol', 'int j sports med', 'j sci med sport', 'j sport health sci',
  'j int soc sports nutr', 'int j sport nutr exerc metab', 'sports med open', 'j orthop sports phys ther',
  'psychol sport exerc', 'j athl train', 'eur j sport sci', 'j biomech', 'sports biomech',
  'bmj', 'lancet', 'jama', 'nat commun', 'cell metab', 'exerc sport sci rev', 'j cachexia sarcopenia muscle',
  'int j sports sci coach', 'biol sport', 'j hum kinet', 'res q exerc sport', 'front physiol', 'nutrients',
];

const DESIGN_SCORE = [
  ['Meta-Analysis', 10, 'Méta-analyse'],
  ['Systematic Review', 9, 'Revue systématique'],
  ['Randomized Controlled Trial', 8, 'Essai contrôlé randomisé'],
  ['Controlled Clinical Trial', 7, 'Essai contrôlé'],
  ['Clinical Trial', 6, 'Essai clinique'],
  ['Multicenter Study', 6, 'Étude multicentrique'],
  ['Observational Study', 5, 'Étude observationnelle'],
  ['Comparative Study', 5, 'Étude comparative'],
  ['Practice Guideline', 7, 'Recommandations'],
  ['Consensus Development Conference', 7, 'Consensus'],
  ['Review', 4, 'Revue narrative'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function http(url, tries = 4) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      if (res.status !== 429 && res.status < 500) throw new Error(`${res.status} ${url}`);
    } catch (e) {
      if (i === tries - 1) throw e;
    }
    await sleep(1500 * (i + 1));
  }
  throw new Error(`échec ${url}`);
}

async function esearch(term, from, to, retmax = 200) {
  const url = `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${retmax}` +
    `&datetype=edat&mindate=${from.replaceAll('-', '/')}&maxdate=${to.replaceAll('-', '/')}` +
    `&term=${encodeURIComponent(term + COMMON_FILTER)}&${TOOL}`;
  const res = await http(url);
  const json = await res.json();
  await sleep(400);
  return json.esearchresult?.idlist ?? [];
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  stopNodes: ['*.ArticleTitle', '*.AbstractText'],
  isArray: (name) => ['PubmedArticle', 'Author', 'AbstractText', 'PublicationType', 'ArticleId', 'ELocationID', 'Keyword', 'MeshHeading'].includes(name),
});

const text = (v) => {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (v['#text'] != null) return String(v['#text']);
  return '';
};
const strip = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

function parseArticle(a) {
  const mc = a.MedlineCitation;
  const art = mc.Article;
  const pmid = text(mc.PMID);
  const abstract = (art.Abstract?.AbstractText ?? [])
    .map((t) => {
      const label = typeof t === 'object' ? t['@Label'] : null;
      const body = strip(typeof t === 'object' ? text(t) : String(t));
      return label ? `${label}: ${body}` : body;
    })
    .join('\n');
  const ids = a.PubmedData?.ArticleIdList?.ArticleId ?? [];
  const idOf = (type) => text(ids.find((i) => i['@IdType'] === type));
  const eloc = (art.ELocationID ?? []).find((e) => e['@EIdType'] === 'doi');
  const doi = idOf('doi') || text(eloc);
  const pmc = idOf('pmc');
  const pubTypes = (art.PublicationTypeList?.PublicationType ?? []).map(text);
  const authorsArr = (art.AuthorList?.Author ?? []).map((au) => au.CollectiveName ? text(au.CollectiveName) : `${text(au.LastName)} ${text(au.Initials)}`.trim()).filter(Boolean);
  const ji = art.Journal?.JournalIssue;
  const year = text(ji?.PubDate?.Year) || (text(ji?.PubDate?.MedlineDate).match(/\d{4}/)?.[0] ?? '') || text(art.ArticleDate?.Year);
  const keywords = (mc.KeywordList?.Keyword ?? []).map(text);
  const mesh = (mc.MeshHeadingList?.MeshHeading ?? []).map((m) => text(m.DescriptorName));
  return {
    pmid,
    doi,
    title: strip(text(art.ArticleTitle) || String(art.ArticleTitle ?? '')),
    journal: text(art.Journal?.Title),
    journal_abbr: text(art.Journal?.ISOAbbreviation),
    year,
    authors: authorsArr.length > 3 ? `${authorsArr.slice(0, 3).join(', ')}, et al.` : authorsArr.join(', '),
    authors_full: authorsArr,
    volume: text(ji?.Volume),
    issue: text(ji?.Issue),
    pages: text(art.Pagination?.MedlinePgn),
    pub_types: pubTypes,
    keywords: [...keywords, ...mesh].slice(0, 25),
    abstract: abstract.length > ABSTRACT_MAX ? abstract.slice(0, ABSTRACT_MAX) + '…' : abstract,
    url: doi ? `https://doi.org/${doi}` : `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    pubmed_url: `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    free_url: pmc ? `https://www.ncbi.nlm.nih.gov/pmc/articles/${pmc}/` : '',
  };
}

async function efetch(pmids) {
  const out = {};
  for (let i = 0; i < pmids.length; i += 150) {
    const chunk = pmids.slice(i, i + 150);
    const res = await http(`${EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${chunk.join(',')}&${TOOL}`, 4);
    const xml = await res.text();
    const doc = parser.parse(xml);
    for (const a of doc.PubmedArticleSet?.PubmedArticle ?? []) {
      try {
        const p = parseArticle(a);
        if (p.pmid && p.abstract) out[p.pmid] = p;
      } catch (e) {
        console.warn('article ignoré', e.message);
      }
    }
    await sleep(400);
  }
  return out;
}

function sampleSize(abstract) {
  const nums = [];
  for (const m of abstract.matchAll(/\b[nN]\s*=\s*(\d[\d,]*)/g)) nums.push(+m[1].replace(/,/g, ''));
  for (const m of abstract.matchAll(/\b(\d[\d,]*)\s+(?:participants|athletes|players|subjects|men|women|adults|individuals|volunteers|runners|cyclists|swimmers|patients|children|adolescents|studies|trials)\b/gi)) nums.push(+m[1].replace(/,/g, ''));
  return nums.length ? Math.max(...nums.filter((n) => n < 1e7)) : null;
}

function preScore(p) {
  let design = 4, designLabel = 'Étude transversale / autre';
  for (const [pt, s, label] of DESIGN_SCORE) {
    if (p.pub_types.includes(pt) && (s > design || designLabel === 'Étude transversale / autre')) { design = s; designLabel = label; }
  }
  const n = sampleSize(p.abstract);
  const nScore = n == null ? 0 : Math.min(3, Math.log10(Math.max(n, 1)));
  const j = (p.journal_abbr || '').toLowerCase().replace(/\./g, '');
  const journalBonus = TOP_JOURNALS.some((t) => j === t || j.startsWith(t + ' ')) ? 2 : 0;
  return { score: +(design + nScore + journalBonus).toFixed(2), design_auto: designLabel, n_auto: n };
}

function detectSports(p, sports) {
  const hay = `${p.title} ${p.abstract}`.toLowerCase();
  return sports.filter((s) => new RegExp(s.regex, 'i').test(hay)).map((s) => s.id);
}

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return fallback; }
}

async function loadPreferences() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  const local = await readJson(`${ROOT}data/preferences.json`, { sports: [], interests: [] });
  if (!url || !key) return local;
  try {
    const res = await fetch(`${url}/rest/v1/preferences?select=sports,interests&limit=1`, {
      headers: key.startsWith('sb_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` },
    });
    const rows = await res.json();
    if (Array.isArray(rows) && rows[0]) return { sports: rows[0].sports ?? [], interests: rows[0].interests ?? [] };
  } catch (e) {
    console.warn('préférences Supabase indisponibles, fichier local utilisé', e.message);
  }
  return local;
}

async function main() {
  const tax = await readJson(`${ROOT}data/taxonomy.json`);
  const seen = new Set(await readJson(`${ROOT}data/seen.json`, []));
  const prefs = await loadPreferences();
  const { from, to, ref } = periodFor(process.env.REF_DATE ? new Date(process.env.REF_DATE) : new Date());
  const week = isoWeek(ref);
  console.log(`Semaine ${week} : ${from} → ${to}. Préférences :`, prefs);

  const lists = {}; // id de section -> pmids classés par pertinence PubMed
  for (const c of tax.categories) {
    lists[`cat:${c.id}`] = await esearch(`${c.query} AND ${tax.sport_context}`, from, to);
    console.log(`  ${c.id}: ${lists[`cat:${c.id}`].length}`);
  }
  const allSportsQuery = '(' + tax.sports.map((s) => s.query).join(' OR ') + ')';
  lists['sports:highlights'] = await esearch(allSportsQuery, from, to, 300);
  for (const sid of prefs.sports ?? []) {
    const s = tax.sports.find((x) => x.id === sid);
    if (s) lists[`sport:${sid}`] = await esearch(`${s.query}`, from, to);
  }
  for (const interest of prefs.interests ?? []) {
    const q = interest.trim();
    if (q) lists[`interest:${q}`] = await esearch(`(${q.split(/\s+/).map((w) => `${w}[tiab]`).join(' AND ')}) AND ${tax.sport_context}`, from, to, 100);
  }

  const allIds = [...new Set(Object.values(lists).flat())].filter((id) => !seen.has(id));
  console.log(`${allIds.length} articles à récupérer`);
  const articles = await efetch(allIds);
  for (const p of Object.values(articles)) {
    Object.assign(p, preScore(p));
    p.sports_auto = detectSports(p, tax.sports);
  }

  const take = (ids, n) => ids.filter((id) => articles[id])
    .map((id, rank) => ({ id, s: articles[id].score + Math.max(0, 2 - rank / 25) })) // léger bonus de pertinence PubMed
    .sort((a, b) => b.s - a.s).slice(0, n).map((x) => x.id);

  const sections = {};
  for (const [key, ids] of Object.entries(lists)) {
    const n = key.startsWith('cat:') ? PER_CATEGORY : key === 'sports:highlights' ? HIGHLIGHTS : key.startsWith('sport:') ? PER_SPORT : PER_INTEREST;
    sections[key] = take(ids, n);
  }
  const used = new Set(Object.values(sections).flat());
  const kept = Object.fromEntries([...used].map((id) => {
    const { authors_full, ...rest } = articles[id];
    return [id, { ...rest, authors_full }];
  }));

  const out = {
    week, period: { from, to }, generated_at: new Date().toISOString(),
    preferences: prefs,
    sections,
    articles: kept,
  };
  await mkdir(`${ROOT}data/candidates`, { recursive: true });
  await writeFile(`${ROOT}data/candidates/${week}.json`, JSON.stringify(out, null, 1));
  console.log(`OK : ${used.size} candidats écrits dans data/candidates/${week}.json`);
}

main().catch((e) => { console.error(e); process.exit(1); });
