# ADR-0026 — Cycle de vie des écrans et validation

## Métadonnées

- Statut : Accepté
- Date : 2026-12-20
- PR de référence : consolidation du Shell, lot 2
- ADR associés : [ADR-0025](0025-correction-storage-projections.md)

## Contexte

La navigation entre le carnet et les copies doit conserver les tâches en cours tout en limitant les lectures locales.

## Alternatives envisagées

Démonter le laboratoire à chaque navigation interromprait les abonnements. Un magasin global supplémentaire imposerait deux sources de vérité.

## Décision

Le Shell conserve les hooks des tâches et de la navigation. Les vues coûteuses sont importées à la demande. Les services de correction décident de la validation, de l’ordre des écritures et de la préparation séquentielle des recorrections. Le Shell injecte les accès aux données et affiche les résultats.

## Conséquences positives

Une seule lecture initiale des profils alimente le devoir et ses paramètres. Les règles de validation et d’annulation se testent sans navigateur.

## Compromis et limites

Un hook monté dans le Shell partage sa durée de vie. Le précache hors ligne conserve les modules différés. Le chargement différé réduit le travail initial de JavaScript, sans garantir une baisse de la mémoire résidente.

## Garde-fous et tests

Les tests applicatifs simulent les échecs de stockage, les archives absentes et l’arrêt pendant la lecture. Playwright compte les lectures IndexedDB lors de deux retours successifs.

## Références

[Architecture](../architecture.md)
