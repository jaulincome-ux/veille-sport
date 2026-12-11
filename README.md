# 📚 Veille Sport

Veille scientifique hebdomadaire en sciences du sport, pour préparateur physique.

**Fonctionnement chaque samedi :**
1. **~07h** : GitHub Actions collecte sur PubMed les études de la semaine (revues à comité de lecture uniquement), par catégorie, par sport favori et par centre d'intérêt → `data/candidates/`.
2. **~08h15** : une tâche Claude programmée choisit le top 5 par catégorie, note fiabilité et importance (1–5), résume en français → `data/weeks/` (voir `TACHE_HEBDO.md`).
3. **10h** : GitHub Actions envoie la notification push sur le téléphone.

**Application** : PWA statique (GitHub Pages) ; bibliothèque, avis et préférences synchronisés via Supabase (gratuit).

## Secrets GitHub (Settings → Secrets and variables → Actions)
- `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (clé `service_role`)
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (notifications push)

## Structure
- `index.html`, `app.js`, `style.css`, `sw.js`, `manifest.webmanifest`, `config.js` : l'application
- `data/taxonomy.json` : catégories, sports et requêtes PubMed
- `scripts/fetch.mjs` : collecte · `scripts/publish.mjs` : validation/publication · `scripts/notify.mjs` : notification
- `supabase/schema.sql` : tables à créer dans Supabase
