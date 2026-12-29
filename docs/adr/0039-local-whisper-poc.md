# ADR-0039 — Expérimentation Whisper dans la PWA

## Métadonnées

- Statut : Proposé
- Date : 2026-12-29
- PR de référence : feat/local-whisper-poc
- ADR associé : [ADR-0018](0018-voice-notebook-pilot.md)

## Contexte

Tester la dictée française directement sur iPhone, sans installer Xcode ni utiliser le serveur Mac.

## Alternatives envisagées

Une application Swift impose une distribution spécifique. Le relais Mac est indépendant de ce test. Une Web Speech API ne garantit pas une transcription sur l'appareil.

## Décision

Laboratoire uniquement : Transformers.js 4.4.0 et ONNX Runtime Web 1.31.1 (Apache-2.0 et MIT), modèles Xenova Whisper Tiny et Base multilingues q8, révisions immuables dans localWhisperProbe.ts. Télécharger les modèles et fichiers du moteur seulement sur action explicite. Exécuter dans un Worker dédié, avec choix WebGPU ou WASM. Caches du moteur et modèles activés ; le test depuis le cache interdit le téléchargement des poids, mais la preuve hors connexion nécessite une relance appareil en mode avion, Wi-Fi coupé. Le service worker du projet sert les scripts. Les fichiers modèles ne sont pas inclus au Git. Aucun API Mac ou LLM distant.

## Conséquences positives

Même interface web, enregistrement et décodage local du microphone à 16 kHz, mesure chargement et transcription, annulation par terminaison du Worker. Aucune note modifiée. Audio de recette conservé en mémoire seulement, réécoutable et exportable sur action.

## Compromis et limites

iOS peut évincer le cache. WebGPU, mémoire, précision, rapidité et chauffe restent à éprouver sur iPhone 17 Pro. La langue française est imposée, mais l'implémentation Whisper.generate de Transformers.js 4.4.0 n'applique pas prompt_ids ; ne pas prétendre avoir activé le prompt de notation avant un test vérifiable. La transcription n'est pas une interprétation de notes. Synchronisation et stockage durable d'audios incertains hors périmètre.

## Garde-fous et tests

Utiliser seulement une dictée fictive. Préparer en ligne, fermer la PWA, couper Wi-Fi en mode avion, rouvrir, tester depuis le cache avec le même modèle/moteur et enregistrer une nouvelle dictée. Mesurer premier traitement et essai suivant. Ne pas conclure de la seule disponibilité du cache. Contrôler les identifiants de question et décimales de la phrase de référence. Annuler et relancer sans résultat tardif.

## Références

[Transformers.js](https://huggingface.co/docs/transformers.js/en/index), [Whisper Tiny](https://huggingface.co/Xenova/whisper-tiny), [Whisper Base](https://huggingface.co/Xenova/whisper-base).
