# ADR-0025 — Projections locales des corrections

## Métadonnées

- Statut : Accepté
- Date : 2026-12-18
- PR de référence : lot 2 de l'optimisation mémoire
- ADR associés : [ADR-0004](0004-pwa-indexeddb.md), [ADR-0023](0023-validated-corrections-in-gradebook.md)

## Contexte

Produire un résumé en parcourant les copies complètes matérialise à répétition les images originales, y compris lors de la progression en arrière-plan.

## Alternatives envisagées

- Cache uniquement en RAM : évite certaines lectures mais gonfle la mémoire et pose des problèmes d'invalidation.
- Migration immédiate de toutes les images en Blob : exige la modification du contrat de sauvegarde et des chemins d'export ; risque non nécessaire pour supprimer les lectures des images dans les listes.

## Décision

IndexedDB v8 ajoute deux projections dérivées, mises à jour dans la même transaction que les originaux. Les listes consultent les projections, le traitement FIFO choisit une copie par ses métadonnées et charge uniquement l'original correspondant. La migration v7 construit les projections par curseur, sans altérer les originaux. Les sauvegardes portables restent au format canonique v7 ; la restauration reconstruit les projections lors de l'écriture. Les index ne contiennent pas les octets des images et restent locaux.

La reprise d’une correction interrompue et la mise à jour des anciens libellés lisent uniquement les originaux signalés par les projections. Les vues ouvertes ensemble partagent ces réparations, effectuées une par une ; l’original et sa projection sont réécrits dans la même transaction, sans modifier les pages.

## Conséquences positives

La navigation et les notifications ne rematérialisent plus toutes les images. Les formats d'appel IA et d'export demeurent inchangés.

## Compromis et limites

Les métadonnées de correction occupent un peu plus de stockage local ; le premier démarrage après migration parcourt la base. La migration des images vers des Blob et la mutualisation persistante des sujets sont reportées pour éviter une modification simultanée de la sauvegarde et de l'inférence. Les écritures directes des magasins canoniques hors adaptateur ne font pas partie du contrat.

## Garde-fous et tests

Migration v7, absence de lecture d'original durant les listes, écriture/suppression cohérente, sauvegarde/restauration v7, parcours de correction existants.

## Références

- [Architecture logicielle](../architecture.md)
