# Expérience de cache de préfixe multimodal

Le réglage **Préfixe multimodal expérimental** est désactivé par défaut. Il s’applique aux schémas évalués directement sur les images dans Correction et aux profils utilisés dans le Radar schémas. L’ordre vérifié ici est celui des requêtes envoyées. Le modèle et le serveur appliquent ensuite leur propre gabarit de conversation.

## Audit des parcours

| Parcours | Construction observée | Portée de l’expérience |
| --- | --- | --- |
| Correction enseignant et Radar biologie avec transcription | Le prompt incrémental compact place déjà la consigne, le sujet puis la transcription avant le contrat variable du critère. Le mode par question peut réduire la transcription à la question courante. | Organisation existante issue de la PR #257. La transcription isolée et l’analyse texte ne sont pas réordonnées par ce réglage. |
| Correction schéma et Radar schémas par critère ou sous-critère | OpenAI Chat Completions plaçait tout le texte, dont le barème variable, avant les images. Chat natif et Responses plaçaient les images en premier et la consigne dans le même bloc que le barème. | Consigne et sujet communs, puis pages dans leur ordre d’origine, puis indices communs éventuels, barème de l’unité et format de sortie. |
| Génératif sur barème entier et batch groupé | Le premier utilise un barème complet dans une requête. Le batch historique du Radar distribue les critères sur quatre travailleurs. | Le premier bénéficie de la mise en ordre sans étape de préchauffage. Le batch peut attendre son premier groupe utile ou s’exécuter à ×1. |
| Logprobs et hybride avec ou sans choix direct | Les sondes locales Responses commençaient par l’image. Le contexte commun et le choix pédagogique figuraient ensuite dans le même bloc de texte. | Les consignes des sondes et leur contexte précèdent maintenant l’image dans le mode expérimental. Les sondes et le repli génératif d’une même correction utilisent la même préparation des pages. Le format une lettre et les règles de repli sont conservés. |
| System One natif | Les questions et les images ont leur contrat dédié. | La politique de cache de Chat ou Responses ne s’applique pas à System One. |
| Zoom, reprises et réparation | Le zoom s’appuie sur un tour de la même unité et envoie un recadrage calculé à partir de la page originale. Une reprise peut relancer l’unité. | Chaque nouvel appel de correction repart avec ses pages et son préfixe. Un tour d’outil peut garder temporairement l’identifiant Responses du même critère. La réparation JSON locale et l’assemblage des résultats partiels restent actifs. |
| Laboratoire | Les comparaisons historiques incluent des conversations cumulatives et partagées. | La campagne « Comparer les préfixes multimodaux » utilise des requêtes indépendantes pour les trois stratégies. |

Les prompts génératifs réordonnés sont versionnés dans le registre. Le préfixe des sondes visuelles en un token est documenté comme révision 1. Les pages préparées et les indices locaux associés sont calculés à la demande, au plus une fois par exécution de copie. Leur réutilisation dans le navigateur n’implique aucune économie de transmission des images ni de mémoire côté modèle. Changer de copie, de modèle, de consigne ou de sujet dans un nouveau lancement reconstruit les requêtes. Companion ne conserve ni état KV ni embeddings.

## Capacités serveur

| Fournisseur | Forme envoyée | Validation attendue sur le moteur réel |
| --- | --- | --- |
| LM Studio Metal / llama.cpp | Chat natif avec `system_prompt`, ou contenu ordonné pour Responses. | Confirmer que le modèle rend le texte puis les emplacements image dans cet ordre et vérifier les compteurs de réutilisation. Unified KV décrit une allocation de cache. Le partage entre requêtes doit être mesuré séparément. |
| LM Studio MLX | Même protocole selon l’API choisie. | Le moteur MLX documente le checkpoint KV et le batching VLM sur certaines versions. Vérifier séparément le préfixe texte, l’encodage vision, le KV multimodal et le partage entre requêtes simultanées pour le modèle et sa quantification. Vérifier également la politique locale de cache disque du moteur. |
| LM Studio Bionic | Même protocole que l’API choisie. | Relever le moteur effectif, sa version, le mode de batching et le décodage spéculatif. Bionic seul ne désigne pas un comportement unique de cache. |
| Ollama | Système, puis message utilisateur contenant les images et le suffixe. | L’emplacement des images est déterminé par le gabarit du modèle. `prompt_eval_cached_count` et `prompt_eval_duration` sont enregistrés si disponibles. |
| llama.cpp natif et autres API compatibles OpenAI | Message système, puis message utilisateur composé des images et du suffixe. | Les métriques, l’injection éventuelle du schéma de sortie dans le gabarit et les politiques de cache diffèrent selon l’implémentation. Un endpoint compatible ne permet pas d’inférer son moteur ou sa politique. |

Les requêtes gardent le fournisseur du profil. Companion n’ajoute aucun paramètre de cache propre à un moteur, identifiant de cache entre copies ou synchronisation de cache. Le mode envoie `store:false` pour les requêtes LM Studio indépendantes sans zoom. Le zoom Responses exige une conversation sur le serveur le temps du travail sur le critère. La résidence, la durée de rétention et l’isolation des données sur ce serveur relèvent de son déploiement. Utiliser une instance locale contrôlée pour les copies réelles. Les essais d’isolation côté application vérifient l’absence de référence à une réponse d’une autre copie et l’envoi des octets de la copie courante.

## Mesurer sur les cas synthétiques A, B et C

Dans **Tests → Schémas scientifiques → Comparer la concurrence sur les schémas**, choisir **Comparer les préfixes multimodaux**. Le test lance les trois stratégies par cas, à concurrence ×2, ×4 ou ×8 pour les deux variantes parallèles. Il évalue les mêmes 19 sous-critères, un de ces sous-critères sert de première requête utile et sa durée est comprise dans la mesure. La campagne n’envoie aucune requête de préchauffage dédiée au cache. Les contrôles de disponibilité existants sont inclus dans la durée. L’ordre des stratégies tourne entre les cas. La campagne ne modifie pas le niveau de parallélisme automatique.

Comparer la durée complète, les réponses exactes et les points par sous-critère. L’export fournit aussi les durées par appel, les tokens de prompt, les tokens déclarés cachés et la durée d’évaluation du prompt, selon ce que le fournisseur remonte. Une valeur absente correspond à un compteur non observé. Un total positif ne précise pas à lui seul si le cache visuel ou le KV multimodal a été réutilisé. L’ordre tournant réduit un biais d’ordre sans garantir un cache froid. Pour des mesures à froid, reproduire les trois stratégies avec un état serveur réinitialisé entre les séries. Garder les mêmes poids, résolution, contexte, moteur, Thinking, MTP ou DFlash.

Pour contrôler le **prompt rendu**, utiliser les traces de gabarit locales du moteur si elles sont accessibles, uniquement avec les cas synthétiques. Comparer deux sous-critères d’un même cas puis un cas différent. Relever la position des marqueurs d’image, des définitions d’outil et de schéma et le premier token divergent. Vérifier séparément l’encodage vision dans les traces du moteur et la réutilisation du préfixe entre paires séquentielles et entre emplacements parallèles. Les tests automatisés ont contrôlé les payloads côté navigateur et les résultats avec réponses simulées. Les gabarits rendus et l’effet sur les modèles n’ont pas été mesurés dans cet environnement.

### Références

- [Benchmark textuel #324](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/324) et [prompts incrémentaux #257](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/257)
- [LM Studio Chat natif](https://lmstudio.ai/docs/developer/rest/chat), [Responses](https://lmstudio.ai/docs/developer/openai-compat/responses), [cache KV MLX](https://lmstudio.ai/blog/mlx-engine-agentic-workloads) et [notes Bionic](https://lmstudio.ai/changelog/bionic-v1.1.10)
- [Configuration du serveur llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- [Schéma OpenAPI Ollama](https://github.com/ollama/ollama/blob/main/docs/openapi.yaml)
- [Cache de préfixe OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching)
