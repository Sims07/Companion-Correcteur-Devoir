# ADR-0030 — Étapes de correction et file de copies

## Métadonnées

- Statut : Accepté
- Date : 2026-12-21
- PR de référence : lot 2 du contre-audit
- ADR associés : [ADR-0005](0005-ai-provider-abstraction.md)

## Contexte

La lecture de la copie, les stratégies de notation et l’arbitrage partageaient une fonction de génération. Le parcours de chaque copie et la gestion de la file partageaient aussi leur état.

## Alternatives envisagées

Un service unique avec un contexte mutable partagé rendrait les dépendances implicites et compliquerait les appels simultanés.

## Décision

Conserver le contrat public. Passer à chaque étape ses paramètres et ses rappels. La file crée et libère le contrôleur d’annulation dans un bloc protégé. Une copie reçoit ce contrôleur, une fonction de sauvegarde et un accès au cache de sujet de la session.

## Conséquences positives

Une évolution des stratégies de notation peut être testée indépendamment du choix du prochain travail. Le cache peut vérifier l’identité du sujet et les réglages sans accéder aux copies des autres élèves.

## Compromis et limites

Les signatures internes exposent les données nécessaires aux étapes. La coordination des chemins texte et schémas reste dans le traitement d’une copie.

## Garde-fous et tests

Les tests de file vérifient la reprise et l’isolation du cache. Les tests d’architecture limitent les imports entre modules. Les tests de transport couvrent les erreurs de lecture, la réparation et l’arbitrage.

## Références

[Architecture](../architecture.md)
