# ADR-0021 — Recherche locale de pondérations du carnet

## Métadonnées

- Statut : Proposé
- Date : 2026-12-13
- PR de référence : lot 3 de l’ajustement du barème
- ADR associés/remplacés : [ADR-0018](0018-voice-notebook-pilot.md)

## Contexte

L’enseignant souhaite comparer des barèmes proches d’une moyenne cible sans envoyer les notes à un service externe.

## Alternatives envisagées

Une énumération exhaustive devient coûteuse avec cent questions. Une suggestion générative ne garantit pas les contraintes individuelles.

## Décision

Exécuter une recherche déterministe bornée dans un Web Worker local. Estimer les transferts avec les taux moyens puis vérifier les notes avec le recalcul du carnet. La fenêtre conserve la recherche pendant les changements de mode et la ferme à l’annulation.

## Conséquences positives

Les contrôles et la prévisualisation utilisent les mêmes proportions et arrondis. Aucun accès réseau ni stockage des simulations.

## Compromis et limites

Examiner les cent directions les plus sensibles et les combinaisons des seize premières limite le coût. La recherche ne garantit pas l’optimum global.

## Garde-fous et tests

Les tests vérifient les baisses, les égalités, la cible inaccessible, les réponses tardives et le passage par une validation manuelle.

## Références

[Guide du carnet](../guides/voice-notebook.md)
