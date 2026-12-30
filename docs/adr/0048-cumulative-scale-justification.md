# ADR-0048 — Justificatif cumulatif du barème

## Métadonnées

- Statut : Proposé
- Date : 2026-12-30
- PR de référence : feat/cumulative-scale-justification
- ADR associés/remplacés : [ADR-0037](0037-scale-search.md)

## Contexte

Après plusieurs ajustements validés, l'enseignant doit pouvoir justifier l'écart entre la note initiale et la note finale, sans imprimer chaque étape intermédiaire. Les cinq dernières étapes sont déjà conservées.

## Alternatives envisagées

Étendre indéfiniment l'historique augmenterait le volume du carnet. Reconstruire les notes initiales à partir des proportions courantes introduirait des données non enregistrées et perdrait les corrections manuelles.

## Décision

Conserver en plus des cinq dernières étapes un instantané cumulatif de taille bornée : maximums et notes réellement enregistrés avant le premier ajustement, et après le dernier ajustement validé. Composer par identifiant de question et de copie, préserver les valeurs absentes, la précision, les bonus et le plafonnement. Le PDF cumulatif est proposé par défaut, avec un choix explicite des étapes individuelles. Le carnet local conserve la synthèse, sans transfert externe.

## Conséquences positives

Les justificatifs restent stables après rechargement et après rotation de l'historique, sans refaire les calculs des notes. Aucune note initiale n'est inventée pour une copie notée ultérieurement.

## Compromis et limites

Un historique ancien déjà tronqué, une modification antérieure non enregistrée ou une structure de questions différente ne permettent pas de garantir l'état initial. Le document l'indique et compare le premier état comparable conservé. Les suppressions de copies sont répercutées ; les notes éditées après la dernière validation ne modifient pas l'instantané.

## Garde-fous et tests

Tester plusieurs ajustements, la rotation du journal, la lecture des anciens carnets, les notes absentes et nulles, les bonus et les plafonds, la suppression d'une copie et la validation de la synthèse persistée. Vérifier les exports PDF commun et individuel et le parcours de sélection après rechargement.

## Références

[Guide du carnet](../guides/voice-notebook.md)
