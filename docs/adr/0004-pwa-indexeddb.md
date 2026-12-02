# ADR-0004 — PWA et persistance IndexedDB

## Métadonnées

- Statut : Accepté
- Date de formalisation : 2026-12-02
- Nature : reconstitution a posteriori d’une décision documentée ; date de décision initiale non établie.
- PR historique : non attribuée sans preuve spécifique ; sources versionnées ci-dessous.

## Contexte

Permettre l’installation depuis le navigateur et la consultation locale sans infrastructure de stockage dédiée.

## Alternatives envisagées

Les alternatives historiques à une PWA et à IndexedDB ne sont pas établies.

## Décision

Déployer une PWA React/Vite, persister les archives dans IndexedDB du profil navigateur. Limiter le cache du service worker aux ressources de l’interface, jamais aux copies ni aux appels IA.

## Conséquences positives

Installation légère et stockage local ; interface disponible après mise en cache.

## Compromis et limites

Données liées à l’origine et au profil ; sauvegarde nécessaire, limites Safari et connexion au serveur IA requise.

## Garde-fous et tests

Tests de persistance, construction du service worker et parcours navigateur.

## Références

- [pwa](../guides/pwa.md)
- [architecture](../architecture.md)
- [État documentaire audité (commit source)](https://github.com/Sims07/Companion-Correcteur-Devoir/tree/8d9e4ef2b773612a0b48553fdd37c0afaae8c2d5/docs)
