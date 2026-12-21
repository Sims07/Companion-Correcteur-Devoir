# ADR-0029 — Retrait du protocole natif Ollama

## Métadonnées

- Statut : Accepté
- Date : 2026-12-21
- PR de référence : retrait du protocole natif Ollama
- ADR associés : [ADR-0027](0027-local-generation.md)

## Contexte

Les enseignants utilisent LM Studio en local. L’ancien transport imposait des règles distinctes pour le chargement des modèles, le format des images et le suivi des requêtes.

## Alternatives envisagées

Maintenir deux clients prolongerait la gestion de ces différences. Convertir automatiquement une ancienne adresse risquerait de transmettre un jeton ou une copie au mauvais serveur.

## Décision

LM Studio local est le réglage initial. La correction et le laboratoire utilisent les routes LM Studio ou une API compatible explicitement configurée. Le serveur gère la résidence des modèles. Les réglages natifs retirés sont ignorés, sans transfert du jeton, du modèle ou de l’adresse. Une connexion spécialisée retirée ne remplace pas la connexion principale valide.

## Conséquences positives

L’import manuel ne déclenche plus de requête de préchauffage. La dictée conserve son propre cycle de vie. Les anciens noms de clés de stockage partagées restent stables pour les profils compatibles.

## Compromis et limites

Une ancienne connexion native doit être reconfigurée. Les devoirs et les résultats enregistrés ne sont pas effacés. Les durées internes absentes des réponses du serveur restent indisponibles.

## Garde-fous et tests

Les tests couvrent les profils mixtes, les secrets, les appels multimodaux, la lecture des réponses en flux et la connexion depuis les réglages.

## Références

[Architecture](../architecture.md)
