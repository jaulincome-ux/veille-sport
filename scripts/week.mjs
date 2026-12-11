// Outils de dates : semaine ISO et période couverte (les 7 jours qui précèdent le samedi).
export function isoWeek(d) {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

const ymd = (d) => d.toISOString().slice(0, 10);

// Référence = le samedi de la semaine en cours (ou le jour même si c'est samedi).
// Période = du samedi précédent au vendredi (7 jours).
export function periodFor(now = new Date()) {
  const ref = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = ref.getUTCDay(); // 6 = samedi
  ref.setUTCDate(ref.getUTCDate() + ((6 - day + 7) % 7) - (day === 6 ? 0 : 7));
  const to = new Date(ref); to.setUTCDate(to.getUTCDate() - 1);
  const from = new Date(ref); from.setUTCDate(from.getUTCDate() - 7);
  return { from: ymd(from), to: ymd(to), ref };
}
