# Companion Correcteur Devoir

[![Tests](https://github.com/Sims07/Companion-Correcteur-Devoir/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/Sims07/Companion-Correcteur-Devoir/actions/workflows/tests.yml)
[![Couverture unitaire](https://img.shields.io/endpoint?url=https%3A%2F%2Fraw.githubusercontent.com%2FSims07%2FCompanion-Correcteur-Devoir%2Fmain%2Fbadges%2Fcoverage.json)](https://github.com/Sims07/Companion-Correcteur-Devoir/actions/workflows/tests.yml)

Application React + TypeScript pour aider les enseignants en biologie à corriger des copies manuscrites à partir d'un barème. Le professeur garde la décision finale ; l'application privilégie un traitement local via LM Studio.

## Stack

- React + TypeScript + Vite
- Vitest pour les tests unitaires et d'intégration
- Playwright pour les parcours navigateur
- PDF.js pour convertir les pages PDF en images dans le navigateur
- LM Studio par défaut et serveurs compatibles OpenAI
- IndexedDB pour archiver localement des corrections et conserver les retours de l'enseignant

## Démarrage

```bash
npm ci
npm run dev
```

Vérifications utilisées par la CI (dépendances verrouillées dans `package-lock.json`) :

```bash
npm run lint
```

```bash
npm run typecheck
npm test
npm run test:coverage
npm run test:coverage:core
npm run build
npm run test:e2e
```

## Couverture et tests

- Tous les tests sont regroupés dans `tests/`. La [convention de contribution](docs/guides/CONTRIBUTING_AI_AND_TESTING.md#où-ajouter-un-test) précise où ajouter chaque suite.
- `npm test` exécute les tests Vitest unitaires et d'intégration.
- `npm run test:coverage` mesure la couverture du code TypeScript inclus dans la configuration Vitest et produit un rapport dans `coverage-unit/`.
- `npm run test:coverage:core` produit un rapport ciblé sur le domaine et les cas d'usage dans `coverage-unit-core/`.
- `npm run test:e2e` exécute les parcours Playwright dans Chromium.
- Les contrats TypeScript sans comportement exécutable ne constituent pas une cible utile de couverture. La couverture ne remplace ni les tests de parcours ni l'évaluation de la qualité pédagogique des corrections.

Les seuils de couverture ne sont pas encore bloquants. Le badge de couverture est recalculé par la CI sur les pushes vers `main` ; les pull requests n'ont pas à le modifier manuellement.

## Expérience de correction : priorité au temps enseignant

La règle produit centrale est de rendre la correction nettement plus rapide à lire que la copie originale. Le parcours enseignant privilégie les exceptions (points retirés, preuves manquantes, ambiguïtés et incertitudes), replie les justifications et conserve le diagnostic technique dans un espace séparé. Voir [`docs/product/correction-experience.md`](docs/product/correction-experience.md) : cette ligne directrice s'applique à toute évolution de l'application.

## Parcours de correction

1. **Préparer le devoir.** Modifiez le barème ou importez-en un depuis un fichier pris en charge. Pour un barème photographié, le modèle de vision configuré extrait une structure JSON que l'enseignant peut vérifier et ajuster. Les documents texte sont importés localement.
2. **Choisir le format.** Les questions peuvent être intégrées aux copies, ou un sujet de référence peut être fourni séparément. Dans ce second mode, la transcription du sujet est réutilisée pendant la session.
3. **Configurer l’IA.** Dans les réglages de Correction, choisissez LM Studio ou un serveur compatible. Testez la connexion puis sélectionnez un modèle principal capable de lire les photos. Vous pouvez choisir un modèle distinct pour les schémas scientifiques et lui donner sa propre connexion. Le modèle décisionnel reste facultatif et sert aux profils compatibles adoptés explicitement.
4. **Lire puis analyser.** La lecture des images et l'analyse du barème sont deux étapes distinctes. La transcription obtenue reste consultable ; une nouvelle analyse peut réutiliser le texte déjà extrait sans relire les images. Le flux affiche l'avancement des étapes et leurs durées dans les diagnostics disponibles.
5. **Réviser les propositions.** L'espace de révision maintient la copie originale à côté des critères, des justifications, des éléments de preuve et des niveaux de confiance. La transcription est consultable dans le panneau de référence. Une confiance faible ou un signal de lecture incertaine appelle une vérification ; le professeur ajuste les notes et commentaires.
6. **Finaliser et retrouver une correction.** Les corrections finalisées peuvent être enregistrées dans le stockage local du navigateur, puis rouvertes pour consultation. Le professeur peut continuer avec une autre copie du devoir ou préparer un devoir distinct.
7. **Améliorer les corrections suivantes.** Les décisions et commentaires de l'enseignant sont conservés localement et peuvent alimenter un contexte de rappel léger, associé à la correction et/ou à l'empreinte exacte du barème. Ce mécanisme de recherche locale n'entraîne pas le modèle et ne remplace jamais le barème courant.
8. **Comparer les modèles dans le Laboratoire.** L’éditeur d’expérimentation permet de régler le raisonnement, le zoom, le parallélisme et la comparaison de plusieurs avis. Les paramètres du Laboratoire sont indépendants des réglages de Correction.

### Modes Professeur et Laboratoire

Les nouvelles installations démarrent en mode **Professeur**. Activez le **Mode Laboratoire** dans **Paramètres généraux → Fonctionnalités avancées** pour accéder aux tests. Les Radars et l’Observabilité disposent de leurs propres interrupteurs. Les installations existantes conservent leurs préférences.

Dans **Réglages IA**, le mode simple montre la méthode, son origine et le modèle prévus pour chaque catégorie. Le switch **Mode expert** affiche les modèles spécialisés, la lecture et les paramètres d’exécution. Il ne modifie pas la méthode active et conserve tous les réglages quand vous le désactivez.

Pour utiliser vos paramètres sans publier de profil, ouvrez **Réglages personnels** pour la biologie ou les schémas, configurez-les, puis activez **Utiliser mes réglages pour cette catégorie**. Les réglages personnels restent actifs quand le mode expert est masqué. Le **Profil de correction** accessible en mode expert permet toujours d’activer une méthode du Laboratoire ou de revenir au Standard. Une méthode mixte explicitement activée prime sur le routage par contenu lorsqu’elle est compatible. Chaque copie conserve les réglages et la méthode capturés au lancement.


## Barème et sous-critères

Le barème de l’enseignant est la source de vérité pour la notation. Chaque critère peut être décomposé en sous-critères réutilisables, avec un intitulé, une description et un maximum de points. Cette décomposition s’applique aux réponses textuelles comme aux schémas scientifiques ; l’IA ne doit ni créer de sous-critères ni déduire leurs points à partir d’un statut. Les anciens barèmes utilisant `expectedElements` sont migrés à la lecture vers cette structure commune.

Pour un sous-critère scientifique, les points doivent être explicitement fournis et cohérents avec son statut : un élément absent vaut zéro, un élément présent doit recevoir strictement plus de zéro. Une donnée manquante ou incohérente ne déclenche aucun calcul de remplacement : la proposition est mise à zéro pour ce sous-critère, une preuve manquante est signalée et une vérification enseignante est exigée. De même, si la somme des sous-critères agrégés ne correspond pas à la note du critère, la proposition est signalée.

La confiance du modèle reste un indicateur de fiabilité de lecture, pas un plafond de note. Elle ne réduit donc plus mécaniquement les points. La revue enseignante remplace ce plafonnement : notamment, une note maximale attribuée alors qu’un sous-critère est partiel ou incertain doit être vérifiée par le professeur.

## Réutilisation des critères du barème

Depuis l’éditeur d’un barème, l’enseignant peut exporter un ou plusieurs critères dans un fichier JSON versionné (`companion-correcteur-rubric`, version 1). L’export conserve les identifiants, intitulés, descriptions, points maximum, mode d’analyse et sous-critères. Les anciens éléments `expectedElements` sont convertis vers `subcriteria` à l’export. Le fichier est généré directement dans le navigateur ; aucun contenu de copie ni aucune donnée du devoir source n’est ajouté. L’enseignant peut ensuite importer ce JSON dans un autre devoir : un aperçu classe les nouveaux critères, les doublons exacts et les conflits d’identifiant ou d’intitulé. Seuls les critères sélectionnés sont ajoutés ; les éléments existants ne sont jamais écrasés. Les identifiants en collision sont régénérés.

## Confidentialité et limites

- Pour importer une copie ou un sujet : PDF de 50 Mo et 20 pages maximum par fichier ; JPG, PNG ou WebP de 15 Mo maximum par fichier.
- Les photos et PDF sont préparés dans le navigateur ; les PDF sont rendus en images localement. Aucun fichier n'est téléversé vers un service de stockage cloud par défaut.
- Correction transmet les requêtes uniquement aux serveurs choisis pour le modèle principal et les rôles spécialisés. Les diagnostics techniques exportés par défaut excluent les jetons et les images.
- À chaque correction, le modèle Vision classe les pages une par une, dans des requêtes isolées pour éviter les confusions entre pages : réponse rédigée, schéma scientifique ou page ambiguë. Seules les pages identifiées comme schémas sont ensuite envoyées à la correction scientifique spécialisée ; les pages ambiguës restent dans le parcours textuel et sont signalées au professeur. Les deux parcours restent séparés et les propositions graphiques ne sont pas ajoutées automatiquement au total.
- **Vérifiez l’adresse du serveur IA avant d'importer des copies.** Si vous le configurez sur une machine distante, les données envoyées à cet endpoint quittent l'appareil. Pour un usage strictement local, utilisez LM Studio sur la même machine et vérifiez aussi les connexions des modèles spécialisés.
- Selon le navigateur et la configuration réseau, le serveur peut nécessiter une règle CORS autorisant l'origine de l'application.
- La qualité de lecture de l'écriture manuscrite varie selon le modèle, la résolution et la qualité des photos. Un score de confiance fourni par un modèle n'est pas une mesure statistique calibrée.
- Les propositions, preuves et justifications générées peuvent être erronées. Contrôlez-les sur la copie originale ; aucune note n'est validée automatiquement.
- Les corrections archivées, les images incluses dans leur instantané et les retours de l'enseignant sont conservés dans IndexedDB du profil de navigateur. Ils ne sont pas synchronisés par l'application, mais peuvent disparaître si les données du site sont effacées. Ce stockage local n'est pas un coffre-fort : protégez l'accès à l'appareil et au profil navigateur.
- La transcription du sujet de référence reste en mémoire de la page pendant la session ; les photos et transcriptions ne constituent pas encore un dossier complet de devoir partagé entre appareils.

## Architecture

Voir l’[index documentaire](docs/README.md) et le [registre des décisions d’architecture](docs/adr/README.md).

La [carte des contextes](docs/architecture.md#carte-des-contextes) montre les appels et les événements entre Correction, Laboratoire et le moteur IA.

- `src/correction/` regroupe les règles de notation, les cas d’usage, les ports, les adaptateurs et les écrans du parcours enseignant.
- `src/evaluation/` regroupe les protocoles, les campagnes, leurs images de référence, la persistance et les radars.
- `src/ai-engine/` mutualise l’exécution des unités IA, les profils et les politiques de transport.
- `src/shared/` contient les fondations communes. `src/shell/` assemble les parcours et leurs échanges dans la PWA.
- `tests` : tests unitaires, d'intégration, de contrat UI et parcours Playwright.

La décision finale appartient toujours à l'enseignant.

## Design system

The shared UI foundations are documented in [`docs/reference/design-system.md`](docs/reference/design-system.md). The interactive component reference is available through Storybook (`npm run storybook` locally; `npm run build-storybook` to build it).

- Design tokens live in `src/shared/ui/design-system/tokens.css`.
- Shared control styles live in `src/shared/ui/design-system/controls.css`.
- Reusable React primitives are exported from `src/shared/ui/design-system/index.ts`.
- Feature styles own layout and domain composition; they must not fork the appearance of shared controls.
- Contract tests run as part of `npm test`.

New forms should use `Field`, `TextInput`, `TextArea`, `Checkbox` and `Button`. Existing native selects keep native keyboard and assistive-technology semantics; their closed control is styled consistently, while the operating-system option popup remains browser-controlled.

## LM Studio sur macOS

Le [lanceur sans veille](tools/lmstudio-https-mac/README.md) exécute le lanceur HTTPS déjà installé sur le Mac. La configuration initiale pointe sur LM Studio en local. Pour un serveur sur une autre machine, renseignez son adresse dans les réglages. La vérification du barème nécessite une API Chat Completions sur la machine du navigateur.

Pour mesurer le parallélisme local des schémas, voir [Ordonnancement des appels IA](docs/reference/ai-call-scheduling.md).
