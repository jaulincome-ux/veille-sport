# Tâche hebdomadaire de Claude : sélectionner et résumer les études

Lecteur : **préparateur physique diplômé d'un master EOPS** (Entraînement et optimisation de la performance sportive).
Écris en **français**, de façon technique mais directe, sans remplissage. Garde les termes anglais consacrés
(RPE, 1RM, VO2max, CMJ, RSA, etc.).

## Étapes

1. `git pull` puis repère la semaine en cours : le fichier le plus récent dans `data/candidates/`
   (ex. `data/candidates/2026-W50.json`). S'il n'existe pas de fichier candidats daté de ce samedi,
   arrête-toi et signale-le (la collecte GitHub Actions a échoué).
   Si `data/weeks/<semaine>.json` existe déjà, ne refais rien.
2. Lis le fichier candidats. `sections` donne, pour chaque section, les PMID candidats pré-classés :
   - `cat:<id>` : 10 candidats par grande catégorie → **garde les 5 meilleurs** (moins s'il n'y a pas 5 études valables).
   - `sports:highlights` : études liées à un sport → **garde les 5 plus marquantes** (`category: "sports"`).
   - `sport:<id>` : sports favoris de l'utilisateur → **garde 3 études par sport** (`category: "sports"`,
     avec ce sport dans `sports`), sauf si elles sont déjà retenues ailleurs (dans ce cas ajoute juste le sport au tableau `sports`).
   - `interest:<mots>` : centres d'intérêt → **garde 3 études** (`category: "interets"`, mots-clés dans `interests`).
   - Une étude n'apparaît **qu'une seule fois** dans la sélection (choisis sa catégorie la plus pertinente).
   - Écarte les études hors sujet pour un préparateur physique, même si PubMed les a remontées.
3. Pour chaque étude retenue, évalue :
   - **reliability** (fiabilité, entier 1–5) : 5 = méta-analyse / revue systématique de qualité ou grand ECR
     pré-enregistré ; 4 = ECR correct ou grande cohorte ; 3 = essai contrôlé non randomisé, cohorte moyenne ;
     2 = transversal, petit échantillon (< 15), pas de groupe contrôle ; 1 = très faible niveau de preuve.
     Tiens compte du design (`pub_types`, `design_auto`), de l'échantillon (`n_auto` est une estimation, vérifie
     dans le résumé), de la revue, de la cohérence méthodologique visible dans le résumé.
   - **importance** (entier 1–5) : applicabilité terrain pour un préparateur physique, nouveauté, taille d'effet,
     population (athlètes > sujets actifs > sédentaires), portée de la question.
   - `reliability_note` et `importance_note` : une phrase courte chacune justifiant la note.
4. Rédige le résumé (`summary`), **à partir du résumé fourni uniquement** (ne jamais inventer de chiffres) :
   - `objectif` : 1 phrase.
   - `population` : n, niveau, sexe, âge si connus.
   - `protocole` : 1–2 phrases (intervention, durée, comparateur, mesures).
   - `resultats` : 2–3 phrases avec les chiffres clés (tailles d'effet, %, p, IC) quand ils sont donnés.
   - `application` : 1–2 phrases concrètes pour le terrain (ou « Pas d'application directe » si c'est le cas).
   - `limites` : 1 phrase.
5. Écris `data/weeks/<semaine>.json` :

```json
{
  "week": "2026-W50",
  "period": { "from": "2026-12-05", "to": "2026-12-11" },
  "headline": "titre FR court de l'étude la plus importante de la semaine",
  "studies": [
    {
      "pmid": "…", "doi": "…", "title": "titre original", "title_fr": "titre traduit",
      "journal": "…", "year": "…", "authors": "…", "authors_full": ["…"],
      "volume": "…", "issue": "…", "pages": "…",
      "url": "…", "free_url": "…",
      "category": "musculation",
      "sports": ["football"], "interests": [],
      "design": "Méta-analyse", "n": "24 études, 812 participants",
      "reliability": 5, "importance": 4,
      "reliability_note": "…", "importance_note": "…",
      "summary": { "objectif": "…", "population": "…", "protocole": "…", "resultats": "…", "application": "…", "limites": "…" }
    }
  ]
}
```

   Recopie `doi`, `title`, `journal`, `year`, `authors`, `authors_full`, `volume`, `issue`, `pages`, `url`,
   `free_url` depuis le fichier candidats sans les modifier. Pour `sports`, pars de `sports_auto` et corrige si besoin.
   Il est conseillé d'écrire le fichier avec un petit script Node à partir du fichier candidats
   (pour recopier les métadonnées) plutôt qu'à la main.
6. `node scripts/publish.mjs <semaine>` : corrige toutes les erreurs signalées puis relance jusqu'au ✅.
7. `git add data && git commit -m "Veille <semaine>" && git push` (réessaie en cas d'erreur réseau, `git pull --rebase` si besoin).
8. Termine par un récapitulatif en 3 lignes (nombre d'études, étude à la une).
