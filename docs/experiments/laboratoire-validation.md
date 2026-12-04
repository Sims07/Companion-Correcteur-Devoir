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

Ces indicateurs décrivent le corpus et les conditions du test.

## Lire l’axe Légendes du Radar scientifique

Pour les dessins D et E, l’axe **Légendes** mesure la fidélité aux points de référence sur les seuls traits de rappel : 100 × (1 − somme des écarts absolus / somme des maxima). La note globale du dessin n’est pas nécessaire. Par exemple, D = 0,57/0,68 et E = 0,23/0,68 donnent **75/100 de fidélité au barème**, avec un écart observé D − E de 0,34 pt. Ce n’est pas le pourcentage de traits individuellement reconnus.

Le Radar indique séparément l’accord exact des catégories (présent, partiel, absent). Une ancienne campagne contenant uniquement ces catégories conserve cet indicateur historique, sans conversion en points. Une note manquante, hors barème ou signalée à vérifier sur la cible reste **non mesurée**. Les archives sont relues sans être modifiées.

## Promotion depuis le Radar

Dans **Laboratoire → Radars**, choisissez le modèle, repérez la méthode et, si plusieurs campagnes existent, sélectionnez la campagne de référence. Cliquez sur **Promouvoir vers Correction**, vérifiez les mesures, le domaine et les réglages, puis confirmez. Les expériences libres restent accessibles dans **Correction expérimentale**.

Le Radar utilise la configuration enregistrée lors du test. Pour la biologie, les observations historiques peuvent être rapprochées des enregistrements détaillés. Pour un schéma historique, Companion peut retrouver la configuration experte si son empreinte correspond à celle du rapport et si les mesures confirment le transport, le raisonnement et les paramètres appliqués. Un rapport contenant uniquement les mesures reste consultable. Le Radar explique lorsqu’il manque les réglages nécessaires pour reproduire la méthode.

Un passage réussi et ses réglages d’exécution sont deux informations distinctes. Les
anciens rapports de schémas reconnus peuvent être promus sans relance lorsque l’empreinte
confirme la configuration d’origine et que les réglages réellement exécutés sont
identifiables. Une archive sans preuve suffisante reste consultable. Ne remplacez pas
ses réglages par ceux de l’éditeur : relancez uniquement la méthode qui vous intéresse
si la configuration d’origine ne peut pas être retrouvée.

Les promotions sont locales. **Historique des promotions** permet de retirer une méthode ou de restaurer une version. Les réglages IA proposent les méthodes disponibles pour adoption explicite. Les connexions du professeur sont vérifiées lors de cette adoption.

## Utilisation dans Correction

- Sans promotion, configurez le serveur et le modèle principal. Le profil Standard fonctionne sans ouvrir le Laboratoire.
- Dans la confirmation du Radar, activez « Activer pour cette catégorie dans Correction » si vous voulez l’utiliser pour les prochaines copies. Les modèles et le protocole du serveur doivent correspondre à la méthode testée. L’application vous prévient si ce n’est pas le cas, sans modifier la méthode précédente ni les connexions.
- Dans **Réglages IA → Mode expert → Profil de correction**, les cartes Biologie, Schémas et Devoirs mixtes indiquent les méthodes utilisées et permettent de choisir une autre méthode, de revenir à la précédente ou au Standard.
- Sans méthode mixte explicitement activée, le texte et les schémas suivent leurs réglages respectifs. Le Standard couvre les parties sans méthode compatible. Les critères restent partitionnés selon le barème ; les notes ne sont pas doublées.
- Le détail d’une correction conserve les modèles et les versions décidés au lancement. Les futures promotions ou révocations ne modifient pas les corrections enregistrées.


### Publier une configuration IA sans passer par le Radar

Dans le Laboratoire, ouvrez **Gérer les configurations IA** et choisissez **Promouvoir**
en face d’une configuration enregistrée. Sélectionnez **Biologie classique** ou
**Schémas scientifiques** et vérifiez les réglages copiés. La publication ne réutilise
aucun protocole du Radar et ne produit aucun score. Une configuration incompatible
avec la catégorie doit être modifiée, pas convertie automatiquement.

**Confirmer la promotion** ajoute une copie indépendante au catalogue de Correction.
L’activation est facultative et exige une connexion opérationnelle compatible. Le contrôle d’activation attend jusqu’à 60 secondes pour laisser au serveur le temps de charger un modèle à froid. Sans confirmation, la méthode active reste inchangée.
Les adresses et identifiants du Laboratoire ne sont jamais copiés. Modifier ou
supprimer la configuration de test n’altère pas une révision existante.
Pour appliquer de nouveaux réglages en Correction, publiez une autre version et
activez-la explicitement. Les batteries du Radar restent indépendantes : leur protocole
peut par exemple imposer la méthode générative, le zoom ou le parallélisme.

## Évaluer une configuration enregistrée dans le Radar

Dans **Radars → Schémas scientifiques → Analyse des méthodes**, choisissez le profil puis **Évaluer la configuration enregistrée**. La batterie exécute la notation sur les huit dessins de référence (A/B/C, D/E et R1/R2/R3) sans changer de méthode, de modèle ou de réglages entre les passages. C’est différent de **Évaluer avec cette méthode**, qui applique un protocole comparatif. Un réglage incompatible avec la batterie est expliqué, sans changement silencieux vers un autre transport ou une autre stratégie.

Le rapport affiche la note et sa référence provisoire, le temps, le pic de parallélisme, les branches du contexte mère observées, les tokens en cache déclarés et les requêtes avec recadrage. Le JSON distingue réglages enregistrés, réglages appliqués et mesures sans exporter les images ou la connexion. Le rapport est aussi accessible via **Correction expérimentale** dans l’historique. Cette mesure sur des dessins synthétiques ne valide ni ne promeut automatiquement une méthode.

### Diagnostic d’une conclusion sans zoom

Un recadrage rejeté n’annule pas une évaluation. La réponse finale sur la vue globale suit la même validation du barème qu’une réponse après recadrage. Dans **Suivi & diagnostic**, le rejet du zoom, les étapes de validation et le résultat final sont distincts. Une conclusion de faible confiance qui n’a reçu aucun recadrage reste à vérifier. Dans la batterie de configuration enregistrée, un passage incomplet n’est jamais converti en note nulle et la comparaison est signalée comme non concluante.

Pour comparer avec une campagne antérieure affectée, relancez les mêmes dessins et la même configuration, sans modifier le thinking. Comparez d’abord la couverture du barème et les erreurs techniques, puis les scores et la durée. Les rapports historiques restent intacts.

### Correspondance des légendes D/E non mesurée

Un passage terminé avec une réponse valide ne garantit pas une note exploitable pour chaque sous-critère. L’axe **Correspondance des légendes** exige une note des traits de rappel utilisable sur les deux dessins. Si elle manque, nécessite une validation du professeur, ou n’est pas compatible avec le barème, le Radar précise le dessin et le passage concernés. **Consulter la campagne** ouvre le résultat déjà enregistré : il n’est pas nécessaire de relancer uniquement pour lire ce diagnostic. Une note absente ou incertaine n’est pas convertie en 0.
