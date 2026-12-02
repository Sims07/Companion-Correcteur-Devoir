# ADR-0009 — Contexte multimodal partagé en opt-in

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #632, #634, #638. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Répéter images et préfixes à chaque unité peut augmenter la latence et le traitement des prompts.

## Alternatives envisagées

Requêtes indépendantes, préfixe stable et contexte mère Responses sont documentés.

## Décision

Maintenir le chemin indépendant comme référence ; permettre le préfixe multimodal et le contexte mère sur transports locaux compatibles, avec isolation par exécution, modèle et connexion. Ne pas imposer le cache ni prétendre à un gain non mesuré.

## Conséquences positives

Réutilisation possible du contexte et comparaison mesurable.

## Compromis et limites

Rétention serveur, reconstruction, incompatibilités et cache non garanti ; les variantes restent optionnelles.

## Garde-fous et tests

Tests des requêtes, isolation du contexte et repli ; mesures expérimentales distinctes.

## Références

- [multimodal-prefix-cache](../experiments/multimodal-prefix-cache.md)
- [hybride-contexte-mere](../experiments/hybride-contexte-mere.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #632 — Préfixe multimodal](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/632)
- [PR #634 — Contexte mère Responses](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/634)
- [PR #638 — Hybride décisionnel avec contexte mère](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/638)
