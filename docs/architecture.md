# Architecture logicielle — Companion Correcteur de devoirs

Voir le [registre des décisions d’architecture](adr/README.md) pour le contexte historique et les compromis. Ce document décrit l’architecture courante ; les [références techniques](README.md#références-techniques) détaillent son fonctionnement.

## Objectif et contraintes

L'application aide les enseignants universitaires en biologie à analyser des copies manuscrites à partir d'un barème. La confidentialité est une contrainte d'architecture : les images sont préparées dans le navigateur. Les nouvelles connexions utilisent LM Studio par défaut ou une API compatible. Les anciennes connexions restent lisibles. Voir [ADR-0027](adr/0027-local-generation.md). Dans le parcours enseignant, le modèle Vision classe d'abord les pages (réponse rédigée, schéma scientifique ou ambiguë) via l'endpoint API compatible OpenAI configuré par l'utilisateur, qui peut être auto-hébergé. Seules les pages reconnues comme schémas sont transmises ensuite à la correction scientifique spécialisée ; les pages ambiguës restent dans le parcours textuel avec un signalement. Aucun fournisseur cloud tiers n'est imposé ni utilisé par défaut.

L'application suit une **architecture hexagonale (ports et adaptateurs)** avec dépendances orientées vers le cœur métier. React, IndexedDB, les APIs du navigateur et les serveurs IA sont des détails externes remplaçables.

## Règle de dépendances

```text
                 Adaptateur entrant
                    React / UI
                        |
                        v
              Application / cas d'usage
                        |
                        v
                 Domaine + ports
                  ^             ^
                  |             |
          Adaptateur stockage  Adaptateur IA
               IndexedDB        Serveur IA
                  |             |
                  +------|------+
                         |
                 APIs du navigateur

Composition root : src/main.tsx
```

Le domaine ne dépend d'aucune autre couche. L'application dépend du domaine et des ports. Les adaptateurs implémentent les ports et peuvent dépendre du domaine. L'UI appelle les services applicatifs et ne doit pas connaître les adaptateurs concrets. `src/main.tsx` est le **composition root** qui assemble les implémentations.

[ADR-0028](adr/0028-shell-composition.md) décrit le partage entre les hooks de session, les commandes et les écrans. `App.tsx` assure leur assemblage. Les dépendances sont regroupées par responsabilité dans `src/shell/ui`, avec des dossiers distincts pour le carnet, le barème, la correction, la file de copies, la validation, le laboratoire, le diagnostic, la configuration et la navigation.

Le shell conserve les rapports du laboratoire dans `useLaboratoryReports` pendant les changements de vue. `useBiologyProtocols` gère les essais de biologie, leur historique et leur export. `createDiagramProtocols` orchestre les séries de schémas, leur reprise et leur archivage. Les deux utilisent le même évaluateur et les mêmes signaux d’arrêt via `LaboratoryProtocol`.

## Contextes métier

### Carte des contextes

Le trait plein va de l’appelant vers le contexte qui expose l’API. Les pointillés vont du contexte qui publie l’événement vers celui qui le reçoit. Chaque événement inter-contexte nomme un fait accompli avec un verbe au participe passé.

```mermaid
flowchart TB
    evaluation["Laboratoire"]
    correction["Correction des copies"]
    engine["Moteur de correction IA"]
    correction -->|"Exécuter les critères"| engine
    evaluation -->|"Planifier les essais"| engine
    evaluation -->|"Appels directs à l’API de Correction"| correction
    correction -.->|"correction.proposal-produced"| evaluation
    correction -.->|"correction.response-rejected"| evaluation
```

| Échange | Utilisation |
| --- | --- |
| Appels directs d’Évaluation à Correction | Évaluation valide et compare les barèmes (`validateRubric`, `rubricEvaluationSignature`), lit leurs sous-critères et prépare les décisions à tester. |
| `correction.proposal-produced` | Correction a interprété la réponse du modèle. Évaluation reçoit la proposition et ses preuves, puis calcule la note comparable si la proposition est complète. |
| `correction.response-rejected` | Correction a rejeté la réponse du modèle car elle ne permettait pas de construire une proposition de notation. Évaluation conserve un résultat sans proposition ni note. |

La dépendance de code va d’Évaluation vers Correction. Pour un essai de notation, le shell relie `reportGradingOutcome` à `observeGradingOutcome` et livre en mémoire l’un des deux événements, de manière synchrone. Correction ignore quel contexte le reçoit. Une lecture Vision seule ne déclenche aucun des deux événements.


| Racine | Responsabilités |
| --- | --- |
| `src/correction/` | Devoirs, barèmes, copies, propositions justifiées, annotations et décision de l’enseignant. |
| `src/evaluation/` | Protocoles, images de référence dans `assets/pilot/`, campagnes, comparaisons et radars. |
| `src/ai-engine/` | Planification, exécution, capacités, reprises et observation des appels IA. |
| `src/shared/` | Fondations communes dont la configuration IA, la lecture de pixels, le design system et l’ouverture de la base IndexedDB. |
| `src/shell/` | Navigation, assemblage des parcours, observabilité transversale et livraison des événements entre contextes. |

Les décisions et les points d’intégration des lots 2 et 3 sont décrits dans [l’ADR du moteur](./adr/0006-ai-engine.md).

Chaque contexte fonctionnel avec interface possède son `domain/`, ses cas d’usage dans `application/`, ses contrats dans `ports/`, ses implémentations dans `adapters/` et ses composants dans `ui/`. Les dépôts de correction et d’évaluation ouvrent la même base locale et conservent son schéma et ses clés. Les listes de corrections et la file de travail consultent des projections IndexedDB dérivées, maintenues dans la transaction des originaux ([ADR-0025](adr/0025-correction-storage-projections.md)).

### API entre contextes

Un module qui dépend de l’autre contexte importe uniquement son point d’entrée public, y compris pour les types et les événements. Chaque contexte utilise librement ses modules internes. Le shell assemble les parcours et les services. Le test `tests/domain/boundedContexts.test.ts` contrôle cette frontière et l’indépendance de Correction vis-à-vis d’Évaluation.

| Point d’entrée | Contrat utilisé entre les contextes |
| --- | --- |
| `src/correction/api/index.ts` | Types de barème et de proposition, opérations sur les critères et le barème scientifique, publication et type des événements de notation. |
| `src/evaluation/api/index.ts` | Réception d’un événement de notation via `observeGradingOutcome` et résultat observé (`ObservedGrade`). Le shell relie cette opération au producteur de Correction pour l’essai en cours. |

Une note justifiée de zéro reste zéro. Une lecture Vision seule, une proposition incomplète ou une réponse inexploitable donnent une note absente.

La mémoire est un rappel local léger fondé sur le recouvrement de termes, pas un moteur vectoriel, un fine-tuning ou un entraînement automatique. Les retours sont associés à une correction et à l'empreinte du barème. Ils peuvent être recherchés dans le périmètre pertinent, mais ne modifient pas silencieusement le barème courant. Les règles ne doivent être réutilisées comme règles de barème que si l'enseignant les a explicitement promues.

### Observabilité locale — `src/shell/domain/observability.ts` et `src/shell/ui/ObservabilityDashboard.tsx`

Les métriques agrègent deux sources locales : les traces du parcours de correction et les évaluations de modèles enregistrées dans IndexedDB. Chaque résultat de profil d'une campagne d'évaluation devient une trace distincte, avec ses modèles Vision/Analyse, ses durées, son statut, sa note proposée et les compteurs de tokens disponibles. Les campagnes Vision seule et Analyse seule ne renseignent que l'étape réellement exécutée. Les valeurs absentes restent distinctes de zéro. L'interface présente une vue d'ensemble commune, des graphiques de durée et de répartition Vision/Analyse, les modèles les plus sollicités et un explorateur distinguant corrections et évaluations. Chaque appel détaillé expose à la demande le texte exact envoyé au modèle, les paramètres de génération non sensibles (streaming, thinking, format, nombre d'images, contexte et budget de génération) et la réponse brute, y compris lorsqu'elle est tronquée. Les octets Base64 des images et les secrets d'endpoint ne sont jamais conservés dans les détails de trace. Les prompts et réponses peuvent contenir des informations pédagogiques ou issues des copies : ils sont conservés dans le stockage local du navigateur et doivent être traités comme des données sensibles. Les réponses partielles des campagnes d'évaluation sont conservées même lorsque l'exécution échoue. L'historique agrégé est limité aux 100 dernières exécutions.

### Expérience de correction enseignant

Les règles de conception pérennes du parcours de correction sont décrites dans [`correction-experience.md`](./product/correction-experience.md). Elles sont prioritaires pour toute évolution de la correction : lecture par exceptions, justifications repliées, preuves minimales et confirmation humaine explicite des seuls critères fiables sans déduction. Le but mesurable est de réduire le temps de lecture et de décision du professeur, pas de maximiser le volume d'explications.

### Interfaces des contextes et du shell

Les composants React présentent l'état et traduisent les interactions en appels applicatifs. Ils ne doivent pas importer directement les adaptateurs concrets, construire de requêtes IndexedDB ou devenir le lieu des règles métier.

L'espace de révision présente deux zones complémentaires :
- **Copie de référence** : pages originales archivées et transcription reconnue, consultable dans une section repliable.
- **Révision de la notation** : synthèse de la proposition, critères, points proposés puis retenus, justifications, preuves et confiance.

Sur grand écran, le panneau source reste visible pendant la révision afin de comparer les affirmations avec le manuscrit. Sur petit écran, les zones s'empilent et le panneau cesse d'être sticky. La progression de la file de copies est séparée des alertes qui nécessitent une décision du professeur.

Le mode Diagnostic IA est distinct du parcours normal de correction. Il sert à comparer les modèles et stratégies, consulter les notes globales et par critère, les sorties et les durées ; les stratégies expérimentales, dont l'arbitre, ne sont pas activées par défaut dans la correction enseignante.

### Composition root — `src/main.tsx`

Seul point d'assemblage des adaptateurs concrets, services applicatifs et composants racine. Il instancie le dépôt IndexedDB, le service de persistance, le fournisseur IA et le service de préparation/correction, puis les injecte dans l'interface.

## Flux principaux

1. L'enseignant crée ou sélectionne un devoir, ajuste son barème et choisit entre questions intégrées à la copie ou sujet de référence séparé.
2. Les fichiers sont préparés localement. Les PDF sont rendus en images dans le navigateur ; aucun téléversement de fichier n'est effectué par l'application.
3. L'enseignant configure un modèle de lecture (vision) et un modèle d'analyse/notation. Pour un barème importé depuis une image, le modèle de vision demande une sortie structurée qui est validée et présentée à l'enseignant pour vérification.
4. Le modèle de vision lit les images de la copie. Le texte extrait reste consultable et peut être réutilisé lors d'une nouvelle analyse sans rappeler le modèle de vision. En mode sujet séparé, la transcription du sujet est conservée en mémoire de la session et réutilisée pour les copies suivantes.
5. Le modèle d'analyse propose une note globale et des notes par critère avec justifications, éléments de preuve et confiance. La validation du résultat n'accepte pas automatiquement la proposition : l'enseignant contrôle et ajuste les critères, puis finalise.
6. Une correction finalisée peut être archivée dans IndexedDB avec son instantané de révision, ses images, ses transcriptions, le barème, la proposition et l'éventuelle analyse visuelle des schémas. Elle peut ensuite être rouverte pour consultation. Les données restent dans le profil de navigateur ; elles ne sont pas synchronisées entre appareils.
7. Les écarts entre les notes proposées et les décisions de l'enseignant, ainsi que les commentaires explicites, peuvent être mémorisés localement. Le contexte récupéré est consultatif et ne remplace jamais la décision enseignante.
8. La file de copies facilite le passage à la copie suivante pendant une session. Elle ne doit pas être confondue avec un traitement serveur en lot ni avec un service cloud.
9. Avant la correction textuelle, le parcours enseignant classe les pages de la copie en une passe Vision. Les pages reconnues comme schémas sont retirées du lot transmis au parcours textuel, puis seules ces pages sont envoyées à la correction scientifique spécialisée ; les pages ambiguës restent dans le lot textuel et sont signalées. La classification et les résultats sont archivés avec la correction.
10. Le Diagnostic IA permet d'évaluer séparément les modèles et stratégies expérimentales, sans changer le comportement par défaut du parcours de correction enseignant.

## Confidentialité et limites

- Le parcours courant transmet les données aux serveurs choisis pour chaque rôle. Les requêtes adressées à un serveur distant quittent l’appareil.
- La classification des pages et la correction spécialisée des schémas utilisent l'endpoint API compatible OpenAI configuré par l'utilisateur, qui peut être auto-hébergé. La classification légère examine chaque page dans une requête Vision isolée ; seules les pages reconnues comme schémas sont ensuite transmises à la correction graphique. Les requêtes de correction graphique sont plafonnées à 2 048 tokens de sortie pour rester compatibles avec les serveurs configurés.
- Les archives, images et retours sont stockés dans IndexedDB du navigateur et peuvent être supprimés avec les données du site. Ce stockage n'est ni chiffré par l'application ni synchronisé.
- La transcription du sujet de référence est en mémoire de page et n'est pas un dossier persistant partagé entre appareils.
- La confiance déclarée par un modèle n'est pas calibrée statistiquement. Les preuves et justifications générées doivent être comparées à la copie originale.
- Les performances de lecture manuscrite varient selon le modèle et la qualité des images.

## Tests et garde-fous d'architecture

La pyramide de tests attendue est :

1. **Unitaires** : domaine et cas d'usage avec ports simulés, sans React ni APIs navigateur lorsque possible.
2. **Intégration** : adaptateurs avec APIs simulées, notamment IndexedDB via `fake-indexeddb` et appels HTTP simulés.
3. **Interface et parcours** : tests de contrat de structure/styles UI et parcours Playwright dans Chromium pour les interactions réelles, dont la réouverture d'une correction et l'adaptation desktop/mobile.

Les tests d'architecture vérifient les frontières d'import : le domaine n'importe aucune couche externe ; l'application ne dépend que du domaine et des ports ; l'UI n'importe pas les adaptateurs ; les adaptateurs ne dépendent pas de l'UI ou de l'application ; seul le composition root assemble les implémentations. Toute nouvelle dépendance inter-couche doit être justifiée et couverte par ces tests.

Commandes de validation :

- `npm run typecheck` — vérification TypeScript.
- `npm test` — tests unitaires, d'intégration et de contrat.
- `npm run test:coverage` — rapport de couverture global.
- `npm run test:coverage:core` — rapport ciblé sur domaine et application.
- `npm run build` — compilation et build de production.
- `npm run test:e2e` — parcours Playwright.

La CI du dépôt exécute le typecheck, Vitest, les deux rapports de couverture, le build et les tests Playwright sur les pull requests.

## Limites connues

- Le serveur IA doit être accessible depuis le navigateur. Une configuration CORS peut être nécessaire.
- Un modèle de vision est requis pour analyser des images.
- La qualité de transcription varie avec le modèle et la photo.
- Les photos, transcriptions et corrections archivées ne forment pas encore un dossier de devoir synchronisé ou exportable entre appareils.
- Le rappel local est lexical et limité au contexte de correction/barème ; il ne constitue pas un apprentissage automatique du modèle.

### Contrôle automatique des couches

`tests/architectureBoundaries.test.ts` découvre récursivement les sources TypeScript de `src/` (y compris les nouveaux fichiers et contextes), analyse la syntaxe des imports avec le parseur ESLint et contrôle les directions de dépendance entre couches. Le contrôle couvre imports statiques, type-only, réexportations, imports dynamiques littéraux et require littéraux. Les tests existants de frontières des contextes et de composition root restent complémentaires. Les imports calculés et les accès globaux au navigateur ne sont pas prouvés par ce contrôle d'import ; ils nécessitent des tests dédiés et une revue de code.

#### Dette historique et cliquet de non-régression

Les 30 imports non conformes relevés lors de l’audit du 2 décembre 2026 ont été corrigés. L’inventaire `tests/helpers/knownArchitectureDebt.ts` est vide. Toute nouvelle dépendance interdite détectée par le test fait échouer la CI.

La résorption a extrait les contrats métier, séparé les calculs de zoom du recadrage navigateur et introduit des ports pour l’audit du barème, les transports IA, les opérations sur les images, les brouillons, les sauvegardes et les diagnostics. Le point de composition de l’application injecte les adaptateurs concrets.

## Pilote Carnet vocal

Le Carnet réutilise le devoir et un instantané de ses critères mais isole les points
attribués par le professeur des propositions du moteur de correction. La composition
injecte deux adaptateurs, stockage local et transport vocal. Whisper ne traite que
l’extrait audio ; LM Studio ne reçoit que le texte et le contexte nécessaire à la
saisie. L’aperçu n’écrit rien avant confirmation. Voir [ADR-0018](adr/0018-voice-notebook-pilot.md).

### Contrôle local des performances

L'historique persistant des essais est chargé à l'entrée des outils Laboratoire et suivi/diagnostic, puis relâché à la sortie (sauf expérience active). Les résultats dont la sauvegarde a échoué restent disponibles pendant la session. Les campagnes de schémas sont chargées uniquement dans les écrans qui les consultent.

Pour vérifier la navigation, enregistrer une trace Performance dans le navigateur, ouvrir un devoir de 50 copies de 5 pages, alterner 30 fois entre carnet, copie et barème, puis comparer les snapshots du tas après une collecte de mémoire. La mesure User Timing `companion:navigation-post-commit-frame` indique le délai entre l'effet React et le prochain frame (pas entre le clic et l'affichage). Seul le dernier échantillon est conservé et aucun identifiant de copie n'y figure. Mesurer aussi la latence clic-affichage et le pic mémoire du processus avec les outils du navigateur ; les allocations natives des images ne sont pas toutes visibles dans le tas JS.

Le test d'intégration de projections impose zéro lecture de copie complète durant 30 lectures de liste de 50 copies, puis une seule lecture pour le prochain travail. Les durées et la RAM réelles dépendent du navigateur, de la taille des scans et de l'appareil.

### Adaptateur de correction locale

Le point d’entrée `gradingProvider.ts` conserve le contrat public du fournisseur ([ADR-0005](adr/0005-ai-provider-abstraction.md)). Dans le même adaptateur, `modelReadiness.ts` gère les sondes et le cycle de vie des modèles. `rubricImportTransport.ts` traite les fichiers de barème. `gradingSchemas.ts` prépare les schémas de réponse et `gradingStream.ts` construit un transport par génération, avec ses propres rappels de diagnostic. `generationStream.ts` décode les événements sans dépendre de l’interface.

Dans la couche application, `modelInactivity.ts` distingue l’arrêt du professeur de l’absence de réponse du modèle. `backgroundRetry.ts` construit la prochaine tentative sans écrire dans le stockage. Le service de file reste seul responsable de la persistance et du lancement du traitement.

### Flux de génération locale

Pour la correction et l’import de barèmes, la requête Chat Completions reste un objet jusqu’à l’envoi HTTP. `generationStream.ts` consomme les événements SSE directement, sans fabriquer une seconde réponse NDJSON. Les fragments de raisonnement sont écartés. Le lecteur conserve les mesures de consommation même lorsqu’elles arrivent après la réponse. Les anciens profils natifs conservent leur protocole et leur adresse.

Le test de parallélisme du laboratoire accepte les serveurs compatibles de la machine locale. Ces serveurs gèrent la durée de vie de leurs modèles. Les commandes historiques de libération mémoire restent réservées aux anciens profils natifs locaux sans jeton.

### Connexions de correction et du laboratoire

Depuis l’[ADR-0029](adr/0029-retire-native-ollama.md), LM Studio local est proposé à la première connexion. Les réglages natifs Ollama sont ignorés. Les profils compatibles conservent leurs clés de stockage. Le serveur gère le chargement et la libération des modèles.

### Diagnostics de génération

Le transport est déterminé par la route du serveur configuré. Le décodage de Chat Completions, LM Studio Chat et Responses alimente directement deux extraits bornés indépendants, pour la réponse et le raisonnement. Le débit affiché utilise la durée réseau complète et les compteurs de sortie observés. Les noms historiques des clés de stockage partagées restent inchangés pour conserver les profils compatibles (ADR-0029).

### Étapes de la correction

Le fournisseur choisit la stratégie puis délègue à `readSubmission`, `gradeDirectImage`, `gradeDecisions` ou `gradeCriteria`. La réparation d’une réponse complète et l’arbitrage ont chacun leur module. Les flux et rappels de diagnostic restent propres à la requête.

Le service de file conserve la sélection des travaux, les abonnements et l’annulation. `processBackgroundCopy` exécute une seule copie et utilise la fonction de sauvegarde fournie par la file. Le cache de lecture du sujet est privé à la session. Voir [ADR-0030](adr/0030-grading-stages.md).

### Laboratoire de schémas scientifiques

Le panneau assemble les commandes de lancement, les résultats et le formulaire personnel. Le hook `useDiagramBatteries` gère les lancements manuels et ceux du radar, en conservant la même identité de requête pendant les rendus. `DiagramFixtureResults` affiche les résultats partiels ou complets et délègue les exports. Les comparaisons de concurrence et les campagnes sauvegardées importent directement `diagramFixtureImages` pour préparer les images intégrées. Les diagnostics utilisent l’utilitaire de téléchargement partagé sans importer le panneau scientifique.
