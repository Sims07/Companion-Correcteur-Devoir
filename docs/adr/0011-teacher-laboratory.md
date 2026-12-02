# ADR-0011 — Séparation des usages Professeur et Laboratoire

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #643, #646, #647, #649. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Les réglages experts et campagnes ne doivent pas encombrer ni modifier silencieusement le parcours enseignant.

## Alternatives envisagées

Le partage antérieur de certains réglages est attesté ; alternatives historiques non établies.

## Décision

Distinguer configuration opérationnelle et expérimentations. Publier des révisions de profil sans clés ni copies ; adoption explicite par Correction, avec instantané par copie et possibilité de retour.

## Conséquences positives

Parcours enseignant simplifié et expérimentations reproductibles.

## Compromis et limites

Gestion de versions, validation de compatibilité et historique local nécessaires.

## Garde-fous et tests

Tests de publication, adoption, séparation des réglages et parcours enseignant.

## Références

- [architecture](../architecture.md)
- [laboratoire-validation](../experiments/laboratoire-validation.md)
- [correction-experience](../product/correction-experience.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #643 — Modes Professeur et Laboratoire](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/643)
- [PR #646 — Isolation de Correction](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/646)
- [PR #647 — Publication des profils](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/647)
- [PR #649 — Externalisation des réglages IA](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/649)
