# ADR-0002 — DDD et frontières des contextes

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #645, #646, #647. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Correction et Laboratoire ont des objectifs, états et règles distincts ; les politiques communes d’exécution ont ensuite émergé.

## Alternatives envisagées

L’organisation historique mêlait certaines responsabilités ; les comparaisons formelles d’alternatives ne sont pas établies.

## Décision

Séparer Correction, Laboratoire (`evaluation`) et moteur IA. Exposer des API publiques de contexte ; le shell compose les échanges, `shared` reste une fondation non métier.

## Conséquences positives

Évolution indépendante des parcours, langage et responsabilités explicites.

## Compromis et limites

Coût de mapping et d’intégration ; ne pas déplacer la logique pédagogique dans le moteur ni transformer shared en fourre-tout.

## Garde-fous et tests

Tests de frontières et de composition root ; voir ADR-0006 pour l’extraction.

## Références

- [architecture](../architecture.md)
- [adr/ai-engine](0006-ai-engine.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #645 — Extraction du moteur (2026-12-01)](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/645)
- [PR #646 — Isolation de Correction](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/646)
- [PR #647 — Isolation du Laboratoire](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/647)
