# ADR-0040 — Interprétation JSON locale du texte dicté

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/local-json-probe
- ADR associé : [ADR-0039](0039-local-whisper-poc.md)

## Contexte

Séparer la qualité de transcription du modèle qui interprète les notes. Le clavier natif du téléphone fournit un texte éditable ; son propre traitement vocal dépend des réglages iOS, le laboratoire ne contrôle pas sa localisation.

## Alternatives envisagées

Le relais Mac et les appels vers une IA distante ne permettent pas cette expérimentation autonome. L'intégration native n'est pas nécessaire pour tester le champ HTML.

## Décision

Laboratoire uniquement, Qwen2.5 0,5B Instruct de ONNX Community, révision immuable cc5cc01a65cc3ff17bdb73a7de33d879f62599b0, quantification q8 (512 Mo de poids, environ 550 Mo avec le runtime et tokenizer). Q8 choisi plutôt que l'export q4 de 786 Mo. Transformers.js 4.4.0, WASM CPU monothread, Worker dédié, température déterministe par do_sample=false et plafond de 192 nouveaux tokens. Préparation et rechargement du cache explicites, sans poids Git ni téléchargement à l'ouverture. Aucune note modifiée. Le texte et résultat restent seulement en mémoire. Libérer Whisper avant le test.

## Conséquences positives

Comparer les couples question/note sur des cas fictifs connus, distinguer la syntaxe JSON et la validité du barème de la fidélité sémantique. Le texte brut du modèle est affiché avant validation stricte, sans réparation locale du JSON.

## Compromis et limites

Le prompt incite le modèle à produire du JSON, sans grammaire de génération contrainte. Il n'est pas garanti que le modèle reconnaisse l'ambiguïté d'une dictée libre même lorsque le résultat respecte le contrat. La validation refuse notes hors barème, inconnues, doublons et mélange clarification/attribution. Débits et mémoire iPhone, précision linguistique et cache réellement hors ligne restent à tester.

## Garde-fous et tests

Cas de référence Q1=1 Q2=2 Q3=3, décimale 1,75 et zéro, excès de barème, phrase ambiguë, question inconnue, deux-points dicté (« : pour la question 2 » = 2 dans la convention de ce test) ou séparateur (« Q2 : 1,5 » = 1,5), point isolé sans valeur. Contrôle de couples exacts sur les cas prédéfinis uniquement, aucun parseur local de dictée. Tests navigateur simulant préparation annulée, cache absent, succès et sortie JSON valide mais incorrecte. Sur l'appareil réel, tester la dictée clavier, vérifier la phrase textuelle avant interprétation, comparer le résultat brut, puis relancer en mode avion Wi-Fi coupé. Aucun benchmark réel n'est déduit des tests simulés.

## Références

[Qwen2.5 0,5B Instruct (Apache-2.0)](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct), [poids quantifiés ONNX](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/blob/cc5cc01a65cc3ff17bdb73a7de33d879f62599b0/onnx/model_quantized.onnx).
