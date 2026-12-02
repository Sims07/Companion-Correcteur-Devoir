# ADR-0007 — Stratégies de correction et repli explicite

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #629, #642. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

La génération et les décisions fermées peuvent avoir des coûts et des niveaux de preuve différents.

## Alternatives envisagées

Génératif classique, décision par attendu et stratégies hybrides sont documentés ; les mesures ne valident pas universellement un modèle.

## Décision

Conserver le génératif par défaut pour les configurations historiques, isoler la sélection de stratégie du parcours une copie/série et respecter le même contrat pédagogique. Les replis doivent être explicites et compatibles.

## Conséquences positives

Comparaison des stratégies sans changer les invariants de notation.

## Compromis et limites

Les variantes hybrides et logprobs peuvent rester expérimentales ; aucun seuil non calibré ne constitue une preuve pédagogique.

## Garde-fous et tests

Tests des stratégies, routage, repli et non-double-comptage ; campagnes séparées.

## Références

- [correction-strategies](../reference/correction-strategies.md)
- [hybrid-visual-logprobs](../experiments/hybrid-visual-logprobs.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #629 — Ajout de l’hybride décisionnel (2026-11-29)](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/629)
- [PR #642 — Comparaison des stratégies hybrides et génératives](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/642)
