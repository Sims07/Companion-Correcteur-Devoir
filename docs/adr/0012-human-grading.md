# ADR-0012 — Maîtrise de la notation et validation humaine

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #631. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Une réponse IA syntaxiquement valide peut être incohérente avec les preuves ou le barème.

## Alternatives envisagées

La notation générée seule et la validation logicielle/enseignante sont les approches en présence ; alternatives historiques non établies.

## Décision

Le barème enseignant reste la source de vérité ; valider les propositions, signaler les incohérences, préserver les preuves et états partiels. La décision finale appartient au professeur ; privilégier la revue des exceptions.

## Conséquences positives

Réduction du temps de revue sans déléguer la décision finale à l’IA.

## Compromis et limites

La confiance n’est pas calibrée ; des vérifications restent nécessaires et le logiciel ne garantit pas la justesse pédagogique.

## Garde-fous et tests

Tests de domaine, cohérence des scores, reprise et confirmation humaine.

## Références

- [correction-experience](../product/correction-experience.md)
- [scientific-score-consistency](../reference/scientific-score-consistency.md)
- [architecture](../architecture.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #631 — Attendus élémentaires et calcul des points](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/631)
