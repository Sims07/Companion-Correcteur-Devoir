# Hybride décisionnel avec contexte mère

Dans **Évaluer les modèles → Tests → Schémas scientifiques → Cache multimodal et contexte partagé**, choisir un profil **Hybride décisionnel** sur LM Studio Responses local. La campagne utilise les 19 sous-critères du barème synthétique, le zoom désactivé et jusqu’à huit workers. Le même modèle remplit les deux rôles par défaut. Un second profil Responses local peut fournir le modèle décisionnel.

Chaque décision rapide part de la mère avec une demande de réponse en un token. Le contrat existant accepte A comme une proposition de réussite complète à vérifier. B et C déclenchent une analyse justifiée, tout comme une réponse indéterminée ou invalide. La branche générative repart de la mère et applique les validations et réparations habituelles. Elle ne reçoit pas la lettre précédente.

Une mère stockée est propre à l’exécution, au modèle, à l’endpoint et aux identifiants d’accès. Avec deux modèles, la mère générative est ouverte à la demande et mutualisée entre les workers. Les deux rôles partagent la limite globale et le plafond configuré sur le profil décisionnel supplémentaire s’applique également. En cas de contexte perdu, une reconstruction est partagée. Si elle échoue, les requêtes indépendantes restent visibles dans les diagnostics et la campagne est signalée comme dégradée.

L’export expose la méthode demandée et la méthode exécutée, les raisons des replis, le pic de workers, les requêtes par rôle et les transmissions d’image. Les temps par type de requête sont cumulés et la durée du cas est mesurée séparément. Les compteurs de cache restent absents si le serveur ne publie pas la métrique. Une seule image transmise démontre la réutilisation du contexte Responses, tandis que le cache KV est mesuré par les tokens déclarés par le serveur.

## Mesures sur le serveur local

Avec Qwen 3.8 27B 4 bits, comparer le profil génératif à ×8 et le profil hybride à ×2, ×4 et ×8. Utiliser les cas A, B et C, puis les cas D et E proposés individuellement. Garder le zoom désactivé et répéter les essais à cache froid et chaud. Comparer la durée médiane et moyenne, la précision exacte, les écarts de score, la part de décisions acceptées, les replis, les tokens, les images transmises et le cache déclaré. Le seuil exploratoire de 20 secondes nécessite des mesures sur le serveur réel.
