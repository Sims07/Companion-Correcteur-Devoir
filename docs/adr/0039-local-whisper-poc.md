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

## Retour de recette iPhone

Le navigateur a rechargé sa page pendant l’enregistrement avec WebGPU chargé. La cause n’est pas établie. Le microphone se teste désormais sans modèle en mémoire, avec WASM proposé par défaut, sélection du format audio compatible et attente du dernier bloc avant de libérer les pistes. La transcription est déclenchée séparément sur le clip fictif conservé en mémoire. Un marqueur local technique (étape, modèle, moteur prévu, heure) signale une interruption après rechargement ; aucun texte ni audio n’est persisté. Tester le microphone seul puis la transcription Tiny/WASM, ensuite WebGPU si souhaité. Cela ne démontre pas que l’incident matériel est résolu.

Un essai réel ultérieur en Tiny/WASM sur iPhone 17 Pro a réussi (chargement 0,8 s, transcription 1,3 s pour une phrase courte). Conserver le parcours CPU déjà chargé avec transcription automatique à la fin de la dictée, sans interaction supplémentaire. L’isolation est réservée au microphone seul, à WebGPU ou au changement de modèle/moteur.

Un second essai réel en Tiny/WASM, environ 7 secondes d’audio, a produit une longue répétition du chiffre 3. La détection conservatrice de répétitions contiguës manifeste (12 occurrences du même mot/nombre ou 8 d'une phrase courte) signale une transcription non fiable sans supprimer ni modifier le résultat. Le même audio fictif est réécoutable et peut être testé directement avec Base/WASM. Les répétitions courtes et notes identiques associées à des questions distinctes ne sont pas rejetées. L’origine de la répétition demeure inconnue : l’audio décodé est rééchantillonné en mono à 16 kHz, le moteur impose une limite de 128 nouveaux tokens ; ne pas changer ces paramètres ni la quantification sans essai comparatif sur le même audio.

## Comparaison expérimentale de modèles plus lourds

Small (244 M paramètres) et Large-v3 Turbo (809 M, pas Large complet 1,55 Md) disponibles uniquement après sélection et action explicite au Laboratoire, WASM proposé à chaque sélection. Transformers.js 4.4.0 résout q8 vers `_quantized`, le modèle Whisper Seq2Seq utilise `encoder_model` et `decoder_model_merged`. Les fichiers publiés aux révisions épinglées sont 92,3 + 157 Mo pour [Small](https://huggingface.co/onnx-community/whisper-small/tree/36050c46d777d46dc4b5f43f6d90574fc38f8732/onnx) (modèle source [Apache-2.0](https://huggingface.co/openai/whisper-small)), et 645 + 440 Mo pour [Turbo](https://huggingface.co/onnx-community/whisper-large-v3-turbo/tree/2f3ff544dec10f61ab7bcc7ba538766300ab5f91/onnx) (MIT). Avec le moteur : environ 280 Mo et 1,12 Go, hors métadonnées. Le préprocesseur de Turbo est configuré pour 128 bandes mel et 16 kHz. Les deux exports sont publiés pour Transformers.js, mais aucune garantie de chargement sur iPhone : la mémoire réelle excède la taille de téléchargement. Aucun poids téléchargé automatiquement, pas de nouveau modèle simultané (le Worker précédent est terminé avant toute préparation et avant la capture avec modèle lourd). Aucun audio ni texte persisté; l'export explicite permet de conserver un clip fictif si Safari recharge la page. Comparer les modèles un à un sur le même audio, puis vérifier sur iPhone.
