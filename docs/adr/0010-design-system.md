# ADR-0010 — Design System centralisé et thème clair

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #648, #650. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Des styles métier divergents introduisent des régressions et une incohérence entre les espaces.

## Alternatives envisagées

Les styles redéfinis localement sont un état observé ; autres alternatives historiques non établies.

## Décision

Partager tokens, contrôles et états du Design System. Les styles métier gèrent la disposition ; thème clair commun, changement de thème seulement par décision explicite et centralisée ; préserver les couleurs forcées d’accessibilité.

## Conséquences positives

Cohérence visuelle et composants réutilisables.

## Compromis et limites

Les exceptions locales nécessitent une revue ; le thème sombre automatique est exclu du périmètre actuel.

## Garde-fous et tests

Tests de contrat UI, Storybook et régression visuelle.

## Références

- [design-system](../reference/design-system.md)
- [atelier-b-fidelity](../product/atelier-b-fidelity.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #648 — Unification des switches](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/648)
- [PR #650 — Rétablissement et protection du thème clair (2026-12-01)](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/650)
