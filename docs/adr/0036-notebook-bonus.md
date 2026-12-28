# ADR-0036 — Questions bonus du carnet

## Métadonnées

- Statut : Proposé
- Date : 2026-12-28
- PR de référence : branche feat/bonus-questions
- ADR associés/remplacés : [ADR-0021](0021-target-average.md)

## Contexte

La promotion doit conserver les points acquis et pouvoir récupérer le poids de la question ailleurs.

## Alternatives envisagées

Une neutralisation efface les points. Un simple changement du total réduit le poids relatif des réponses justes.

## Décision

Conserver la question et ses scores. Répartir son maximum par ajouts positifs aux questions ordinaires. Mémoriser le barème avant chaque transformation et utiliser le total précédant la première comme dénominateur, avec plafond facultatif.

## Conséquences positives

Le carnet, la recherche de moyenne et les exports partagent la même échelle. Les scores sources restent disponibles localement.

## Compromis et limites

Le retrait suit l’ordre inverse des ajouts car une question bénéficiaire peut ensuite devenir bonus à son tour.

## Garde-fous et tests

Contrôler les centièmes, les bornes, la conservation des notes, la restauration et les totaux dépassant le maximum nominal.

## Références

[Guide du carnet](../guides/voice-notebook.md)
