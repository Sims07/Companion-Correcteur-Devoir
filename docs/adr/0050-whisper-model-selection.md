# ADR-0050 — Choix explicite du modèle de transcription local

## Métadonnées

- Statut : Proposé
- Date : 2026-12-30
- PR de référence : feat/whisper-model-selection
- ADR associés/remplacés : [ADR-0047](0047-whisper-auto-update.md)

## Contexte

Le retour terrain montre que Whisper Small transcrit « E deux » en « 1, 2. ». Qwen ne reçoit plus la référence et ne doit pas inventer une note. Le modèle Small était fixe dans le lanceur. Le Mac mini héberge également le LLM ; le professeur veut essayer Medium avant Large-v3.

## Alternatives envisagées

Remplacer Small systématiquement augmente la mémoire et le téléchargement sans preuve d'amélioration. Un nouveau prompt ne peut pas garantir la transcription d'une lettre isolée. Autoriser des modèles sans contrôle d'intégrité rend le lancement moins fiable.

## Décision

Permettre de choisir dans Compagnon Services un modèle multilingue officiel non quantifié (Small, Medium, Large-v3 Turbo, Large-v3), uniquement groupe vocal arrêté. Small est le défaut historique ; le modèle sélectionné est mémorisé et le téléchargement d'une alternative absente est déclenché par le prochain démarrage explicite. Les fichiers sont vérifiés par taille et SHA-256, à partir de révisions immuables, puis publiés sans écraser un autre modèle. Afficher l'étape et l'état de disponibilité ; l'arrêt annule l'opération. Ne jamais substituer silencieusement un autre modèle. Le retour à Small reste disponible et la mise à jour du moteur ainsi que son mécanisme de restauration sont conservés.

## Conséquences positives

Le professeur peut comparer plusieurs modèles sans réinstaller Homebrew ni modifier les certificats, les adresses ou Qwen. La sélection et le modèle en service sont distincts.

## Compromis et limites

Large-v3 nécessite environ 3,9 Go de mémoire selon whisper.cpp, pas une mesure de Metal. Le choix du modèle augmente la consommation totale avec le LLM. Le premier lancement peut télécharger jusqu'à 3,1 Go ; aucun score ne doit être déduit d'un texte ambigu. La précision de Medium sur la voix réelle reste à vérifier en comparant le même audio.

## Garde-fous et tests

Catalogue épinglé, rejet d'une référence inconnue, cache vérifié, espace insuffisant, intégrité incorrecte, annulation et conservation de Small. Tests de supervision de la version et du service local, compilation Swift universelle et vérification de l'archive. Pas de téléchargement de poids dans la CI ; essai matériel distinct.

## Références

[Guide Compagnon Services](../../tools/companion-local-mac/README.md).
[Catalogue whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp).
[Estimations de mémoire whisper.cpp](https://github.com/ggml-org/whisper.cpp#memory-usage).
