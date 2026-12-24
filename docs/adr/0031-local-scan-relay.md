# ADR-0031 — Relais REST de numérisation local

## Métadonnées

- Statut : Proposé
- Date : 2026-12-24
- PR de référence : lot 1
- ADR associés/remplacés : ADR-0003, ADR-0011

## Contexte

La boîte de sélection web de Safari et de la PWA installée ne permet pas toujours d'utiliser Continuité caméra. Le professeur souhaite transférer des documents du téléphone vers l'ordinateur via un Mac mini déjà disponible.

## Alternatives envisagées

Continuité native (non portable), WebRTC (signalisation nécessaire), serveur cloud (hors périmètre de la confidentialité), relais REST local.

## Décision

Piloter un composant autonome Rust/Axum/Tokio dans `services/scan-server`, distribué en binaire macOS. Le téléphone charge une page du relais directement en HTTPS. GitHub Pages héberge uniquement le frontend. Caddy termine TLS sur le réseau local et Rust écoute exclusivement en loopback. Une session créée par le laboratoire fournit un QR et un jeton d'envoi éphémère, distinct du jeton de réception. Le laboratoire reçoit les octets puis confirme leur réception. Le service ne dépend ni de Bionic ni des fournisseurs IA. Conserver l'import natif comme repli.

## Conséquences positives

Pas de service hébergé externe, pas de base de données, pas de runtime sur le Mac, limites de mémoire et de durée explicites, chaîne de compilation distincte.

## Compromis et limites

L'accès d'une PWA HTTPS publique à un serveur LAN dépend des permissions et des certificats des navigateurs. La recette iPhone/Safari/Dock sur le réseau réel demeure nécessaire, avec uniquement des fichiers fictifs. L'autorité TLS de test doit être approuvée explicitement et retirée ensuite. Aucun scanner multipage ni intégration professeur dans ce lot.

## Garde-fous et tests

Sessions et autorisations séparées, limite de taille, contrôle des types et signatures, lecture puis accusé de réception, nettoyage à expiration, absence de persistance côté relais. Tests Rust et parcours automatisé navigateur sur HTTPS réel, binaire macOS universel en CI.

## Références

- [Installation et API du relais](../../services/scan-server/README.md)
- [Local First](0003-local-first-privacy.md)
- [Laboratoire](0011-teacher-laboratory.md)
