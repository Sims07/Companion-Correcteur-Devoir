# ADR-0006 — Extraction du moteur de correction IA

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #645. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Les mécanismes d’exécution se retrouvaient dans Correction, Laboratoire et le shell.

## Alternatives envisagées

L’implémentation répartie est l’état antérieur attesté ; les autres alternatives ne sont pas établies.

## Décision

Extraire le moteur d’exécution partagé. Correction garde les règles pédagogiques, Laboratoire les protocoles et le moteur les unités, profils, politiques et mesures.

## Conséquences positives

Une seule implémentation d’exécution et des frontières plus explicites.

## Compromis et limites

Les passerelles historiques subsistent là où elles construisent les prompts et images ; migration progressive sans changer les contrats de notation.

## Garde-fous et tests

Tests de frontières, de profils, de répartition et de repli ; conserver les résultats pédagogiques.

## Références

- [architecture](../architecture.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #645 — Extraction du moteur et profil d’exécution v1 (2026-12-01)](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/645)

## Annexe — Contrats et état de l’extraction historique

### Décision

Correction construit les unités à partir du barème, valide les propositions et conserve les états partiels. Le Laboratoire choisit les protocoles et compare leurs résultats. Le moteur exécute des unités identifiées dans l’ordre fourni par le consommateur. Cette frontière permet de partager la planification en production tout en gardant les critères pédagogiques et les références expérimentales dans leurs contextes.

| Mécanisme audité | Point d’exécution après extraction |
| --- | --- |
| Critères, sous-critères et reprise pédagogique | Correction prépare les groupes et valide les preuves déjà acquises dans `gradeDiagramImages`. |
| Parallélisme, vagues, préfixe et inspections | Les deux parcours utilisent `dispatchCriteria`. Le moteur gère les créneaux, la première unité utile et la barrière entre vagues. |
| Responses, cache et contexte mère | Le moteur suit la création, la reconstruction et les mesures de cache. Le transport de génération historique construit encore les requêtes. |
| Décision visuelle et LogProbs | Les sondes, le décodage et les règles de capacité résident dans le moteur. Correction traduit les décisions acceptables en propositions justifiées. |
| Génération, décision native et zoom | Les passerelles historiques Ollama et compatibles assemblent les prompts et images. Le moteur fournit les politiques de transport, de budget et de réparation syntaxique JSON. |
| Échecs et observabilité | Le moteur classe les erreurs temporaires, applique les délais et expose les mesures par appel. Correction garde les checkpoints, le shell présente les diagnostics. |
| Campagnes | Le Laboratoire choisit la granularité du protocole dans `diagramExecutionPlan`, appelé depuis le shell. |

Le maintien des adaptateurs pédagogiques évite de changer les prompts, les seuils de décision et la représentation des copies lors de l’extraction. Les anciens chemins d’import délèguent aux mêmes implémentations. Les clés locales, les archives et les sauvegardes gardent leur format.

### Contrats publics

- `ai-engine/api/execution.ts` expose la répartition des unités et les événements de mesure. Le consommateur apporte le signal d’annulation et reçoit les résultats dans les coordonnées du barème.
- `ai-engine/api/profile.ts` expose le profil v1. Chaque rôle associe un identifiant de connexion local et un identifiant de modèle. Le rôle de schéma utilise la génération principale par défaut. Le catalogue injecté dans `resolveExecutionPlan` vérifie les capacités de chaque étape, y compris le repli, avant tout appel.
- `evaluateUnits` accepte le plan résolu, les unités avec instruction et références de preuves, et une passerelle `EvaluationProvider`. Chaque unité correspond à la granularité préparée par l’appelant. Le handle expose `completed` et `cancel()`. Les notifications partielles arrivent à mesure des réponses, le résultat final respecte l’ordre demandé. Une abstention peut déclencher le repli explicite. Une erreur laisse l’unité `unassessed`, avec sa raison. Seule une proposition porte des points.
- `ai-engine/api/legacyProfile.ts` projette en lecture seule les réglages historiques. L’appelant fournit la référence de connexion, le niveau automatique mesuré et le contexte d’utilisation. Les identifiants de connexion sont résolus localement par la passerelle. Les profils publiables ne contiennent ni clé API ni images.

### Travaux parallèles

| Responsable | Point d’intégration | Donnée détenue |
| --- | --- | --- |
| Laboratoire | `evaluation/ports/publishedExecutionProfiles.ts` | Révision publiée, profil v1 et campagnes de validation |
| Correction | `correction/ports/operationalExecutionProfile.ts` | Révision adoptée explicitement et instantané opérationnel |

Les deux lots peuvent implémenter leurs dépôts et leurs écrans indépendamment. Le shell injecte ces dépôts à la composition. Une publication n’écrit pas de réglage opérationnel. L’adoption conserve l’instantané qui permettra à une correction de reprendre avec sa configuration initiale.
