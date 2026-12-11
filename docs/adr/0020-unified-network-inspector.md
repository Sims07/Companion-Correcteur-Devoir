# ADR-0020 — Un seul inspecteur pour les requêtes HTTP de l’application

## Métadonnées

- Statut : Accepté
- Date : 2026-12-11

## Contexte

Les appels Whisper, d’interprétation du Carnet et d’analyse d’Excel manquaient
dans le fil HTTP. La capture ponctuelle présentait un deuxième outil.

## Alternatives envisagées

Conserver la capture aurait laissé deux outils. Ajouter les corps au stockage
normal aurait stocké des transcriptions et des données de copies.

## Décision

Le fil observe les appels `fetch` de la page, y compris les demandes de version,
de catalogue, de transcription, d’interprétation et de plan Excel. L’intention
est locale et n’est pas ajoutée aux en-têtes HTTP. Pour le Carnet et Excel,
l’inspecteur obtient le texte de la lecture déjà bornée du transport, sans
dupliquer le flux. Le multipart Whisper n’est représenté que par la langue,
le contexte et les métadonnées de l’audio. Les lignes du Carnet et d’Excel
n’entrent ni dans le stockage local ni dans les exports, même détaillés.

## Conséquences positives

Les tentatives et les relances figurent au même endroit, sans capture à armer,
sans appel supplémentaire et sans modifier la notation.

## Compromis et limites

La limite de 100 requêtes reste partagée. Les chargements implicites du
navigateur, les appels hors de la page et les traitements locaux ne sont
pas observés. Un statut HTTP est distinct de la validation des notes
ou du résultat du plan Excel.

## Garde-fous et tests

Les tests simulent transcription et interprétation, analysent les données
visibles dans le fil et vérifient les masquages, le stockage et l’export.

## Références

- [Guide du carnet vocal](../guides/voice-notebook.md#diagnostiquer-une-dictée)
