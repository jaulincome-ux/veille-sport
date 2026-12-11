// Envoie la notification push du samedi 10h (heure de Paris) à tous les appareils abonnés.
// Lancé par GitHub Actions. Variables : SUPABASE_URL, SUPABASE_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY.
// FORCE=1 pour envoyer quelle que soit l'heure.
import { readFile } from 'node:fs/promises';
import webpush from 'web-push';
import { isoWeek, periodFor } from './week.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const { SUPABASE_URL, SUPABASE_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, FORCE } = process.env;

const parisHour = +new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: 'numeric', hour12: false }).format(new Date());
if (!FORCE && parisHour !== 10) { console.log(`Il est ${parisHour}h à Paris : pas d'envoi (seulement à 10h).`); process.exit(0); }
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY || !VAPID_PRIVATE_KEY) { console.error('Secrets manquants'); process.exit(1); }

const index = JSON.parse(await readFile(`${ROOT}data/index.json`, 'utf8').catch(() => '{"weeks":[]}'));
const expected = isoWeek(periodFor(new Date()).ref);
const entry = index.weeks.find((w) => w.week === expected);
const payload = entry
  ? { title: `📚 Ta veille de la semaine est prête`, body: `${entry.count} nouvelles études classées par fiabilité.${entry.headline ? ' À la une : ' + entry.headline : ''}`, url: `./?week=${entry.week}` }
  : { title: '📚 Veille sport', body: "La sélection de cette semaine n'a pas pu être générée. Ouvre l'app pour plus de détails.", url: './' };

webpush.setVapidDetails('https://github.com/jaulincome-ux/veille-sport', VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
// Les nouvelles clés « sb_secret_… » se passent seulement dans l'en-tête apikey.
const headers = SUPABASE_SERVICE_KEY.startsWith('sb_') ? { apikey: SUPABASE_SERVICE_KEY } : { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` };
const subs = await (await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?select=endpoint,subscription`, { headers })).json();
if (!Array.isArray(subs)) { console.error('Lecture des abonnements impossible', subs); process.exit(1); }

let ok = 0;
for (const s of subs) {
  try {
    await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 60 * 60 * 24 });
    ok++;
  } catch (e) {
    console.warn('échec', e.statusCode, s.endpoint.slice(0, 60));
    if (e.statusCode === 404 || e.statusCode === 410) {
      await fetch(`${SUPABASE_URL}/rest/v1/push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', headers });
    }
  }
}
console.log(`Notification envoyée à ${ok}/${subs.length} appareil(s).`);
