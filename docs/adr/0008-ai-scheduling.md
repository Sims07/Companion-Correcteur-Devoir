# ADR-0008 — Ordonnancement borné des appels IA

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #619, #644. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

L’inférence concurrente peut saturer le serveur et son traitement des prompts.

## Alternatives envisagées

Continu et vagues synchronisées sont les options implémentées et mesurables.

## Décision

Conserver le continu par défaut. Permettre les vagues synchronisées, bornées par le profil et l’inspection, avec ordre du barème et barrière entre vagues ; les reprises respectent la planification.

## Conséquences positives

Modes comparables sans changer le métier ni l’ordre final.

## Compromis et limites

Le gain dépend du moteur et de la charge ; les niveaux expérimentaux ne sont pas des garanties de capacité.

## Garde-fous et tests

Tests du répartiteur (ordre, concurrence, reprise, annulation) et campagnes locales.

## Références

- [ai-call-scheduling](../reference/ai-call-scheduling.md)
- [adr/ai-engine](0006-ai-engine.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #619 — Moteur parallèle par sous-critère](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/619)
- [PR #644 — Vagues synchronisées (2026-11-30)](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/644)
