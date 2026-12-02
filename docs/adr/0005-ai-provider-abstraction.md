# ADR-0005 — Abstraction des fournisseurs IA

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historiques attestées : #645. Ces références documentent les évolutions ; elles ne prouvent pas nécessairement la date d’adoption initiale.

## Contexte

Les moteurs locaux offrent des transports, modèles et capacités différents.

## Alternatives envisagées

Le fournisseur unique Ollama est le point de départ historique ; la comparaison exhaustive des options n’est pas documentée.

## Décision

Isoler les appels derrière des ports et des adaptateurs ; configurer les rôles et vérifier les capacités nécessaires avant exécution. Ne pas lier les règles de notation à un modèle nommé.

## Conséquences positives

Fournisseurs et modèles interchangeables ; tests réseau simulés.

## Compromis et limites

Compatibilités variables et coût de maintenance des adaptateurs ; ne pas masquer les capacités absentes.

## Garde-fous et tests

Tests de contrat des transports, résolution des profils et erreurs explicites.

## Références

- [architecture](../architecture.md)
- [correction-strategies](../reference/correction-strategies.md)
- [adr/ai-engine](0006-ai-engine.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
- [PR #645 — Profil d’exécution v1 et résolution des capacités](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/645)
