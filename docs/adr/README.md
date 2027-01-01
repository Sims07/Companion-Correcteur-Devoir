# Registre des décisions d’architecture (ADR)

[Retour à la documentation](../README.md) · [Modèle d’ADR](0000-template.md)

Les ADR documentent le pourquoi des décisions durables. La date de formalisation des décisions historiques n’est pas la date de leur adoption initiale. Un ADR accepté peut être remplacé par un autre ADR ; conserver l’historique et actualiser les liens et statuts.

| ADR | Décision | Statut |
| --- | --- | --- |
| [ADR-0001](0001-hexagonal-architecture.md) | Architecture hexagonale : ports et adaptateurs | Accepté |
| [ADR-0002](0002-bounded-contexts.md) | DDD et frontières des contextes | Accepté |
| [ADR-0003](0003-local-first-privacy.md) | Local First et confidentialité des copies | Accepté |
| [ADR-0004](0004-pwa-indexeddb.md) | PWA et persistance IndexedDB | Accepté |
| [ADR-0005](0005-ai-provider-abstraction.md) | Abstraction des fournisseurs IA | Accepté |
| [ADR-0006](0006-ai-engine.md) | Extraction du moteur de correction IA | Accepté |
| [ADR-0007](0007-correction-strategies.md) | Stratégies de correction et repli explicite | Accepté |
| [ADR-0008](0008-ai-scheduling.md) | Ordonnancement borné des appels IA | Accepté |
| [ADR-0009](0009-multimodal-context.md) | Contexte multimodal partagé en opt-in | Accepté |
| [ADR-0010](0010-design-system.md) | Design System centralisé et thème clair | Accepté |
| [ADR-0011](0011-teacher-laboratory.md) | Séparation des usages Professeur et Laboratoire | Accepté |
| [ADR-0012](0012-human-grading.md) | Maîtrise de la notation et validation humaine | Accepté |
| [ADR-0013](0013-radar-promotion.md) | Promotion locale d’une méthode depuis le Radar | Accepté |
| [ADR-0014](0014-correction-method-assignments.md) | Affectation des méthodes de correction par catégorie | Accepté |
| [ADR-0015](0015-saved-configuration-radar.md) | Batterie Radar fidèle à la configuration enregistrée | Accepté |
| [ADR-0016](0016-visual-tool-conclusion.md) | Conclusion visuelle indépendante des recadrages | Accepté |
| [ADR-0017](0017-teacher-expert-settings.md) | Affichage expert et réglages personnels de correction | Accepté |
| [ADR-0018](0018-voice-notebook-pilot.md) | Carnet vocal et transcription locale | Proposé |
| [ADR-0019](0019-voice-notebook-workbook-plan.md) | Remplissage du classeur professeur piloté par un plan IA | Accepté |
| [ADR-0020](0020-unified-network-inspector.md) | Fil HTTP unique pour le Carnet, Excel et les autres outils | Accepté |
| [ADR-0021](0021-target-average.md) | Recherche locale de pondérations du carnet | Proposé |
| [ADR-0022](0022-ci-tests-par-contexte.md) | Sélection des tests CI par contexte | Accepté |
| [ADR-0023](0023-validated-corrections-in-gradebook.md) | Projection des corrections validées dans le carnet | Accepté |
| [ADR-0024](0024-hierarchical-rubric-notebook.md) | Barème hiérarchique partagé avec le carnet | Accepté |
| [ADR-0025](0025-correction-storage-projections.md) | Projections locales des corrections | Accepté |
| [ADR-0026](0026-workspace-lifecycle.md) | Cycle de vie des écrans et validation | Accepté |
| [ADR-0027](0027-local-generation.md) | Connexion locale et vérification du barème | Accepté |
| [ADR-0028](0028-shell-composition.md) | Composition des espaces de travail | Accepté |
| [ADR-0029](0029-retire-native-ollama.md) | Retrait du protocole natif Ollama | Accepté |
| [ADR-0030](0030-grading-stages.md) | Étapes de correction et file de copies | Accepté |
| [ADR-0031](0031-local-scan-relay.md) | Relais REST de numérisation local | Proposé |
| [ADR-0032](0032-local-batch-scan.md) | Import groupé de copies numérisées sur smartphone | Proposé |
| [ADR-0033](0033-macos-local-services.md) | Panneau macOS des services locaux | Proposé |
| [ADR-0034](0034-continuity-native-shell-poc.md) | Prototype Continuité et enveloppe macOS | Proposé |
| [ADR-0035](0035-macos-desktop-wrapper.md) | Enveloppe macOS du Compagnon | Proposé |
| [ADR-0036](0036-notebook-bonus.md) | Questions bonus du carnet | Proposé |
| [ADR-0037](0037-scale-search.md) | Vérification locale des propositions de barème | Proposé |
| [ADR-0039](0039-local-whisper-poc.md) | Expérimentation Whisper dans la PWA | Proposé |
| [ADR-0040](0040-local-json-probe.md) | Interprétation JSON locale du texte dicté | Proposé |
| [ADR-0041](0041-native-ci-scope.md) | Périmètres indépendants des contrôles natifs et du relais | Accepté |
| [ADR-0042](0042-apple-intelligence-notes-poc.md) | POC Apple Intelligence et raccourci iPhone pour les notes | Proposé |
| [ADR-0043](0043-apple-audio-shortcut-poc.md) | POC audio Apple sans collage entrant | Proposé |
| [ADR-0044](0044-technical-configuration-transfer.md) | Configuration technique portable | Proposé |
| [ADR-0045](0045-grade-thousandths.md) | Notes au millième | Proposé |
| [ADR-0046](0046-voice-letter-alias.md) | Lettres vocales des lignes notées | Proposé |
| [ADR-0047](0047-whisper-auto-update.md) | Mise à jour ciblée de Whisper.cpp | Proposé |
| [ADR-0048](0048-cumulative-scale-justification.md) | Justificatif cumulatif du barème | Proposé |
| [ADR-0049](0049-short-free-voice-grading.md) | Dictée libre et références courtes | Proposé |
| [ADR-0050](0050-whisper-model-selection.md) | Choix explicite du modèle de transcription local | Proposé |
| [ADR-0051](0051-individual-teacher-bonus.md) | Bonus individuel du professeur | Proposé |
| [ADR-0052](0052-individual-bonus-no-input-cap.md) | Bonus individuel sans maximum de saisie | Proposé |
