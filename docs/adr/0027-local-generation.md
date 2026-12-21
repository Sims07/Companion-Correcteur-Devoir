# ADR-0027 — Connexion locale et vérification du barème

## Métadonnées

- Statut : Accepté
- Date : 2026-12-21
- PR de référence : migration du moteur local, lot 1
- ADR associés : [ADR-0005](0005-ai-provider-abstraction.md)

## Contexte

Les profils historiques et les nouvelles installations partageaient le même réglage initial. L’audit du barème imposait le protocole natif d’Ollama même en présence d’un serveur compatible.

## Alternatives envisagées

Réécrire les adresses enregistrées aurait changé la destination des documents ou des jetons sans décision du professeur.

## Décision

Une nouvelle installation propose LM Studio sur la machine locale. Les nouvelles connexions utilisent LM Studio ou une API compatible. Une connexion existante garde son adresse et son protocole. Le choix de l’ancien protocole reste désactivé dans les sélecteurs.

La vérification du barème utilise directement Chat Completions sur la boucle locale, sans redirection. Seul le barème est envoyé. Les événements SSE fournissent la progression et la confirmation de fin.

## Conséquences positives

Le professeur peut vérifier son barème sans installer un deuxième serveur. Les anciens profils restent lisibles.

## Compromis et limites

L’ancien transport reste nécessaire aux profils natifs existants tant que les autres parcours ne sont pas migrés. L’audit exige une API compatible sur la machine locale.

## Garde-fous et tests

Les tests de transport vérifient l’URL, le jeton, les trames fragmentées, l’annulation et les réponses incomplètes. Les tests navigateur couvrent le changement de vue et la reprise.

## Références

[Architecture](../architecture.md)
