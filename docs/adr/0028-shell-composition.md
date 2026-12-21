# ADR-0028 — Composition des espaces de travail

## Métadonnées

- Statut : Accepté
- Date : 2026-12-21
- PR de référence : extraction des sessions et des écrans, lots 2 et 3
- ADR associés : [ADR-0026](0026-workspace-lifecycle.md)

## Contexte

La racine React détenait les états de navigation, la durée de vie des sessions, les actions asynchrones et le rendu des espaces. Des vérifications de structure supposaient que toutes les interactions étaient définies dans un seul fichier.

## Alternatives envisagées

Un contexte React unique aurait abonné chaque écran à tous les changements de session. Déplacer les traitements dans les écrans aurait aussi interrompu le suivi lors d’un changement de vue.

## Décision

App assemble des groupes de dépendances explicites. Les hooks conservent les états et les références d’annulation à la racine. Les fonctions de commande orchestrent les services et renvoient les opérations disponibles. Le domaine reste propriétaire des règles, notamment du comptage des points à vérifier.

WorkspaceBindings est un contrat TypeScript sans instance à l’exécution. Chaque consommateur indique les groupes utilisés avec Pick. Les composants de présentation sont rangés par responsabilité. Les résultats, le radar et la configuration du laboratoire sont chargés à la demande. Une campagne scientifique en cours garde son espace monté pendant la navigation.

## Conséquences positives

Les écrans et commandes peuvent évoluer séparément. La configuration initiale du modèle est lue une fois à la création de l’état. Le carnet peut être ouvert sans charger les vues secondaires du laboratoire.

## Compromis et limites

L’état détenu par des hooks à la racine peut encore provoquer un rendu de cette dernière. Le découpage ne garantit donc pas à lui seul une baisse de consommation mémoire. Les groupes de dépendances les plus utilisés restent à affiner quand les parcours évoluent.

## Garde-fous et tests

Le test d’architecture limite la racine à 500 lignes et interdit les accès directs au stockage et les traitements asynchrones. Les contrats d’interface suivent les imports statiques et différés. Les tests navigateur couvrent le changement de vue pendant une évaluation, la restauration et la validation.

## Références

[Architecture](../architecture.md)
