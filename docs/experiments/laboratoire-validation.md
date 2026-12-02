# Validation des profils du Laboratoire

Le parcours **Correction expérimentale** exécute des copies importées dans le Laboratoire avec la configuration experte sélectionnée. L’ajout d’une copie ouverte dans Correction est une action explicite qui en prend un instantané. Le Laboratoire utilise les passerelles de notation et de lecture de Correction. Pour les schémas, il appelle le service de correction directe et le même répartiteur du moteur. Pour un devoir mixte, le service de classification détermine quelles pages alimentent les deux chemins de notation.

Les campagnes conservent le profil demandé, les réglages résolus et les mesures observées. Les mesures d’appel décrivent les contrôles effectivement transmis par Companion lorsque le fournisseur les renseigne. Un défaut décidé par le serveur ou une propriété affirmée dans le catalogue du modèle ne constitue pas une mesure. Les révisions publiées correspondent à une campagne enregistrée et n’embarquent ni les copies ni les clés. Les versions et leur historique sont locaux à l’installation de Companion.

## Seuils initiaux

| Indicateur | Seuil |
| --- | --- |
| Corpus | Au moins deux copies de classe distinctes et anonymisées, notes de référence vérifiées |
| Répétitions | Au moins deux par copie |
| Écart absolu sur les critères et sous-critères | Moyenne au plus 5 % du barème et aucun essai au-delà de 10 % |
| Exactitude des unités évaluées | Au moins 90 % |
| Complétude | 100 % |
| Essais comportant une erreur d’appel ou de correction | 0 % |
| Essais demandant une intervention humaine | Au plus 10 % |
| Variation maximale par copie entre les répétitions | Au plus 5 % du barème |

L’écart absolu est la somme des écarts sur les sous-critères, ou sur le critère lorsque celui-ci ne contient aucun sous-critère. Le dénominateur est la somme des amplitudes du barème. La complétude est le nombre de notes obtenues divisé par le nombre de notes attendues. La variation cumule les écarts entre notes minimale et maximale sur chaque unité. Le classement compare les campagnes sur le même sujet, le même barème, les mêmes copies et les mêmes notes de référence. La qualité et la complétude priment sur la durée.

Ces seuils forment un point de départ pour les catégories biologie, schéma et devoir mixte. L’attestation du corpus et la validation explicite restent nécessaires. Le faible effectif limite la portée des conclusions au corpus, aux critères, au modèle, à sa quantification et au moteur testés.

## Publication et adoption

Un brouillon créé à partir d’une campagne devient expérimental, candidat, validé, puis publié. Les transitions vers une candidature, une validation ou une publication exigent des preuves admissibles. La campagne et son profil restent attachés à la version. Pour modifier ce profil, lancez une nouvelle campagne puis créez une nouvelle version dans la même famille. Les stratégies d’arbitrage et les options que le profil v1 ne peut transporter restent accessibles pour la recherche.

Dans **Correction → Réglages IA → Profil de correction**, saisissez l’identifiant publié et adoptez-le explicitement. Les modèles et le protocole doivent correspondre à la publication. Le profil s’applique à la catégorie validée. Une révocation empêche une adoption ultérieure et signale l’indisponibilité de la version déjà adoptée. Les copies terminées et les reprises qui portent un instantané gardent leur historique d’exécution.
