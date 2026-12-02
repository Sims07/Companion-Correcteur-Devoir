# ADR-0001 — Architecture hexagonale : ports et adaptateurs

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #651. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Le métier de notation doit rester indépendant de React, des API navigateur et des fournisseurs IA.

## Alternatives envisagées

Les alternatives historiques ne sont pas documentées. Un couplage direct aux frameworks est une alternative théorique, non attestée comme étudiée.

## Décision

Orienter les dépendances vers le domaine ; l’application consomme les ports ; les adaptateurs implémentent les ports ; le composition root assemble les implémentations.

## Conséquences positives

Les règles restent testables sans navigateur ni serveur IA.

## Compromis et limites

Plus de contrats et de composition ; la dette d’import existante est suivie, sans tolérer de nouvelles violations.

## Garde-fous et tests

tests/architectureBoundaries.test.ts, tests/architecture.test.ts ; liste de dette historique à résorber.

## Références

- [architecture](../architecture.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #651 — Extension des garde-fous d’architecture (2026-12-02)](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/651)
