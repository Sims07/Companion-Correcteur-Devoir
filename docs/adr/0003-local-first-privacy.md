# ADR-0003 — Local First et confidentialité des copies

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historique : non attribuée sans preuve spécifique ; sources versionnées ci-dessous.

## Contexte

Les copies et données pédagogiques sont sensibles ; l’application vise une utilisation sans service cloud imposé.

## Alternatives envisagées

Les alternatives historiquement évaluées ne sont pas établies. Un stockage cloud obligatoire est incompatible avec cette contrainte.

## Décision

Préparer images et PDF dans le navigateur, conserver les données localement et transmettre uniquement aux endpoints IA explicitement configurés. Ne pas exposer les clés ou les images dans les exports techniques par défaut.

## Conséquences positives

L’enseignant garde la maîtrise du fournisseur et de ses données.

## Compromis et limites

Un endpoint distant transmet des données hors appareil ; le stockage local n’est pas chiffré par l’application et peut être effacé. Local First ne signifie pas hors ligne intégral.

## Garde-fous et tests

Tests des adaptateurs, du stockage et des diagnostics ; revue des flux réseau.

## Références

- [architecture](../architecture.md)
- [pwa](../guides/pwa.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
