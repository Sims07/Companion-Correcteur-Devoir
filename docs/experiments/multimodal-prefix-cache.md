# Expérience de cache de préfixe multimodal

Décisions d’architecture associées : [ADR-0009](../adr/0009-multimodal-context.md).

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

Dans **Tests → Schémas scientifiques → Cache multimodal et contexte partagé**, choisir **Comparer les préfixes multimodaux**. Le test lance les trois stratégies historiques par cas, ainsi que le contexte mère pour les profils compatibles, avec le plafond sélectionné pour les variantes parallèles. Il évalue les mêmes 19 sous-critères, un de ces sous-critères sert de première requête utile et sa durée est comprise dans la mesure. Les trois stratégies historiques n’envoient aucune requête de préchauffage dédiée au cache. Les contrôles de disponibilité existants sont inclus dans la durée. L’ordre des stratégies tourne entre les cas. La campagne ne modifie pas le niveau de parallélisme automatique.

Comparer la durée complète, les réponses exactes et les points par sous-critère. L’export fournit aussi les durées par appel, les tokens de prompt, les tokens déclarés cachés et la durée d’évaluation du prompt, selon ce que le fournisseur remonte. Une valeur absente correspond à un compteur non observé. Un total positif ne précise pas à lui seul si le cache visuel ou le KV multimodal a été réutilisé. L’ordre tournant réduit un biais d’ordre sans garantir un cache froid. Pour des mesures à froid, reproduire les trois stratégies avec un état serveur réinitialisé entre les séries. Garder les mêmes poids, résolution, contexte, moteur, Thinking, MTP ou DFlash.

Pour contrôler le **prompt rendu**, utiliser les traces de gabarit locales du moteur si elles sont accessibles, uniquement avec les cas synthétiques. Comparer deux sous-critères d’un même cas puis un cas différent. Relever la position des marqueurs d’image, des définitions d’outil et de schéma et le premier token divergent. Vérifier séparément l’encodage vision dans les traces du moteur et la réutilisation du préfixe entre paires séquentielles et entre emplacements parallèles. Les tests automatisés ont contrôlé les payloads côté navigateur et les résultats avec réponses simulées. Les gabarits rendus et l’effet sur les modèles n’ont pas été mesurés dans cet environnement.

### Références

- [Benchmark textuel #324](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/324) et [prompts incrémentaux #257](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/257)
- [LM Studio Chat natif](https://lmstudio.ai/docs/developer/rest/chat), [Responses](https://lmstudio.ai/docs/developer/openai-compat/responses), [cache KV MLX](https://lmstudio.ai/blog/mlx-engine-agentic-workloads) et [notes Bionic](https://lmstudio.ai/changelog/bionic-v1.1.10)
- [Configuration du serveur llama.cpp](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- [Schéma OpenAPI Ollama](https://github.com/ollama/ollama/blob/main/docs/openapi.yaml)
- [Cache de préfixe OpenAI](https://developers.openai.com/api/docs/guides/prompt-caching)

## Contexte mère partagé sur Responses

Dans **Tests → Schémas scientifiques → Cache multimodal et contexte partagé**, un profil génératif Responses sur une adresse locale peut lancer une comparaison A/B/C à quatre stratégies (12 combinaisons), ou **Tester le contexte mère partagé** sur un cas ou sur A/B/C, de ×1 à ×16. Les autres transports proposent la comparaison historique à neuf combinaisons. Les exports v2 conservent les lignes et compteurs historiques et ajoutent le nombre de combinaisons prévues, l’issue et les mesures Responses. Les exports v1 à neuf lignes conservent leur interprétation. L’option du profil présélectionne le test ciblé dans le laboratoire.

Companion place les consignes générales et l’énoncé dans un message de l’historique suivi des images préparées, des indices communs et d’une demande d’accusé de réception **OK**. Il attend la réponse terminale avec un identifiant avant de distribuer les sous-critères. Chaque première requête fille référence directement cette mère et envoie son barème et son contrat de sortie. Les réparations ou vérifications qui repartent de la copie héritent également de la mère. Les tours d’outil du zoom continuent leur propre branche et transmettent les recadrages pertinents. Sans zoom, les filles utilisent **store: false**. Avec zoom, leurs réponses restent disponibles pour les continuations. Les hybrides logprobs et décisionnel restent hors du test.

Une mère est créée pour chaque cas et chaque exécution. Une reconstruction au maximum coordonne les échecs concurrents d’une même copie. Une seconde perte ou un refus de création entraîne un repli explicite pour les unités encore à traiter. Les notes déjà validées sont conservées. Une ligne ayant utilisé le repli est exportée avec **successful: false**, même si toutes les notes ont pu être récupérées.

### Microtest sur LM Studio

1. Charger Gemma 4 31B QAT dans LM Studio avec Responses, MTP et l’assistant Gemma 4 31B Instruct QAT MTP Q8. Garder Unified KV activé, Context Checkpoints à 2, K/V Q8_0 et Thinking désactivé. Renseigner les valeurs effectives dans **Configuration et mesures du moteur**.
2. Lancer **Vérifier les branches et le zoom**. Le microtest génère dans le navigateur un rectangle rouge sur fond bleu. Il contrôle la transmission de la catégorie commune et l’accès à la photo avec deux branches successives, répète avec deux branches simultanées et vérifie qu’un marqueur injecté dans une branche n’est pas visible dans l’autre. Il vérifie ensuite qu’un outil de zoom reçoit son recadrage dans la même branche. Conserver l’export des tours et des compteurs. En cas d’échec, vérifier le moteur et les traces avant la campagne.
3. Lancer la comparaison à ×4 sur A/B/C. Répéter à réglages identiques pour mesurer la variabilité, puis tester ×8 et éventuellement Qwen 27B. Comparer les durées complètes, la qualité des 19 décisions, les volumes de requêtes et les compteurs réellement déclarés par le serveur.

L’inspecteur identifie la mère, les branches et leurs continuations. L’export Responses enregistre le poids du **corps JSON** envoyé (hors en-têtes HTTP), le nombre d’images et de recadrages inclus dans les envois, la durée par tour et le premier delta texte SSE, lorsqu’il est observable. Les durées de traitement du prompt dépendent des mesures remontées par le fournisseur. Les réglages propres au moteur peuvent être saisis avant le lancement et le pic mémoire relevé avant l’export. Les compteurs absents restent absents, y compris dans les totaux. Un lien entre deux réponses ne suffit pas à établir la réutilisation du cache KV. Le gain de durée de 20 % reste une cible de comparaison.

### Rétention et limites

Le support de **previous_response_id** est documenté par LM Studio. Les tests automatiques exercent le contrat applicatif avec un serveur simulé. Le microtest sur le moteur de référence reste à réaliser. Les sources publiques Responses consultées ne fixent ni délai de rétention des réponses, ni politique de conservation de leurs images, ni mécanisme de suppression de ces objets. La persistance après redémarrage et le comportement de **store: false** sur l’installation cible sont à vérifier avant d’étendre le périmètre. Companion ne réemploie aucun identifiant entre exécutions et n’appelle aucune route de suppression. L’usage reste réservé aux images synthétiques intégrées au laboratoire et au serveur local configuré.

[Référence Responses](https://lmstudio.ai/docs/developer/openai-compat/responses) · [Open Responses avec LM Studio et compteurs déclarés](https://lmstudio.ai/blog/openresponses)

### Zoom adaptatif avec une mère partagée

Le premier tour d’un sous-critère est textuel et sans outil. Son schéma reprend le contrat de correction et autorise une propriété racine facultative `inspection`. Une demande visuelle contient `kind: "visual"` et les quatre textes non vides `detail`, `reason`, `zone` et `verify`. Une observation certaine retourne directement la correction. Une ambiguïté de barème se signale par `questionForTeacher`.

Seule une demande complète issue d’une génération terminée ouvre une inspection. Le moteur accepte les réparations syntaxiques locales avant de lire cette demande. L’inspection attend la fin de la phase principale, reprend l’identifiant de la réponse fille et propose `inspect_region`. Le serveur reçoit le recadrage calculé localement. La correction finale retrouve le schéma strict et toute demande d’inspection encore présente est rejetée. Si aucun recadrage n’a pu être transmis, le modèle doit signaler la limite et poser une question à l’enseignant. La réparation après inspection peut reprendre la branche qui contient le recadrage. La reprise après expiration du contexte conserve les compteurs d’inspection de la copie.

La campagne « Tester le contexte mère partagé » est limitée à ×8. Pour vérifier le recadrage avec un modèle réel, sélectionner le schéma D, rendu à 1 800 px depuis le SVG, et activer le zoom intelligent. Les images A, B et C font 850 × 1 133 px. Leurs résultats restent comparables aux campagnes précédentes, mais leur vue globale contient déjà tous les pixels disponibles pour le zoom.

## Comparer le zoom et l’hybride avec contexte mère

Dans le Laboratoire des schémas, choisissez un profil hybride décisionnel sur LM Studio
Responses local, puis **Comparer les stratégies du contexte mère**. Le profil génératif et
le profil décisionnel peuvent utiliser le même modèle. Vous pouvez sélectionner un second
profil Responses pour les décisions courtes.

| Stratégie | Méthode | Zoom adaptatif |
| --- | --- | --- |
| A | Générative | Désactivé |
| B | Générative | Activé |
| C | Hybride décisionnelle | Désactivé |
| D | Hybride décisionnelle | Activé sur les replis génératifs |

Choisissez les variantes, les schémas, la concurrence et le nombre de répétitions.
Le plafond de concurrence est de huit. Les inspections utilisent les budgets du profil
et la limite d’inspections simultanées. Le schéma D utilise une image synthétique de
1 800 pixels pour tester un recadrage. Le microtest forcé demande explicitement une
indétermination et un zoom. La campagne comparative laisse le modèle décider quand
un recadrage est nécessaire.

L’état du cache est inconnu par défaut. Le protocole à chaud exécute une préparation
identique avant chaque mesure, séparée des résultats. Pour mesurer à froid, réinitialisez
le cache selon les commandes disponibles sur votre serveur, puis confirmez l’opération
dans le Laboratoire avant une mesure unique. Répétez l’opération sur chaque variante
pour comparer les premiers essais. Zéro jeton mis en cache peut être une mesure
valide et ne permet pas d’établir à lui seul l’état des caches internes du serveur.

L’export version 3 inclut la configuration de la campagne, les mesures disponibles,
les notes de référence et les diagnostics structurés. Les temps des requêtes utilisent
des offsets relatifs à la copie. Une série partielle reste exportable et seules les
configurations avec toutes leurs mesures valides alimentent les recommandations.
Les compromis vitesse et qualité privilégient les configurations que les autres
n’améliorent pas simultanément sur la durée, l’exactitude et l’écart au barème.

Lancez d’abord A, B et C avec Qwen 3.8 27B 4 bits sur Metal, Responses, thinking
désactivé et concurrence ×8. Utilisez D pour mesurer les recadrages sur une image
haute résolution. Comparez les durées et la précision à état de cache équivalent et
documentez les réglages LM Studio, dont le décodage spéculatif. Les tests automatisés
simulent les réponses du moteur et la campagne locale mesure les performances réelles.
