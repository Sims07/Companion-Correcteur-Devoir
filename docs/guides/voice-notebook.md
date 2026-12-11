# Essayer le Carnet vocal de correction

Le pilote est destiné aux **données fictives**. Le professeur lit la copie sur papier et
décide des points. La dictée en facilite la saisie ; elle ne corrige jamais à sa place.

1. Créez un devoir et choisissez **Préparer le barème**, puis **Saisir les notes**.
   Pour reprendre un devoir déjà préparé, le bouton **Saisir les notes**
   est aussi disponible dans **Mes devoirs**.
2. Dans **Copies du devoir**, saisissez le nom puis validez avec **Entrée** ou
   **Ajouter**. La nouvelle copie s’ouvre immédiatement ; pour l’essai, ajoutez
   Mia et Noah, puis sélectionnez Mia. Pour retirer une copie, ouvrez-la et
   utilisez **Supprimer la copie** à côté de son total. La confirmation indique
   combien de notes seront retirées avec elle.
3. Pour saisir au clavier, entrez des points ; un champ vide ne vaut pas zéro.
4. Pour la voix, configurez le [relais Whisper sur votre Mac mini](../../tools/voice-relay/README.md).
   Dans **Réglages IA → Connexion de dictée**, renseignez l’adresse HTTPS du relais et son jeton.
   Vérifiez l’adresse LM Studio, puis cliquez sur **Détecter les modèles LM Studio**. Le test lit
   son catalogue sans envoyer de dictée ni lancer de génération. Le modèle déjà compatible avec
   ce catalogue reste sélectionné ; un modèle unique est choisi automatiquement. Si plusieurs
   modèles sont proposés sans sélection valide, choisissez-en un dans la liste.
   La configuration principale LM Studio sert de point de départ sans être modifiée.
   Les adresses et le modèle sont conservés dans ce navigateur. Par défaut, les jetons
   restent en mémoire pour la session. Sur un appareil personnel, cliquez sur
   **Mémoriser le jeton Whisper sur cet appareil** pour éviter la ressaisie, ou sur
   **Oublier le jeton Whisper** pour l’effacer. Ce stockage local n’est pas un coffre-fort.
   Les préférences et le jeton mémorisé ne sont ni synchronisés ni inclus dans les sauvegardes.
   Le jeton LM Studio reste en mémoire ; un changement d’adresse retire le jeton correspondant.
5. Cliquez sur le micro, annoncez les points, puis cliquez sur le carré pour terminer.
   L’onde indique le niveau sonore pendant l’enregistrement.
   Les notes reconnues et validées par le barème sont enregistrées directement.
   Une coche signale les notes saisies par dictée ; un point d’exclamation indique les champs
   à compléter. En cas d’ambiguïté, aucune note du lot n’est modifiée et aucun
   dialogue ne s’ouvre. Si une note est supérieure au barème, le message précise
   la question, les points dictés et le maximum. Saisissez ou corrigez les points
   directement sur la copie.
   Si seule une note dépasse le maximum, les autres notes valides sont
   enregistrées. La note refusée garde sa précédente valeur ou reste vide, avec
   un avertissement à côté de la question.
   **Annuler la dernière dictée** rétablit les notes précédentes tant qu’aucune
   nouvelle saisie ne les a modifiées. Sans micro, saisissez directement les points dans leurs cases.
   Si aucune note ne peut être enregistrée, le carnet affiche le motif en français
   quand il est identifié (copie, question ou points manquants ou ambigus, par
   exemple). Le modèle renvoie un code et Companion l’explique sans afficher
   le raisonnement du modèle. En l’absence de motif précis, le carnet le signale
   sans inventer d’explication. La dictée demande à LM Studio de désactiver le
   raisonnement, sans changer les réglages de correction du devoir.
6. Fermez puis rouvrez le Carnet pour vérifier les notes enregistrées. Les sauvegardes Companion
   incluent les points du Carnet. Supprimer le devoir retire ses données du Carnet sans supprimer
   les corrections assistées déjà archivées.

## Préparer le barème

Sur **Mes devoirs → Créer un devoir**, renseignez le nom et, si vous le souhaitez,
la classe et la date. **Préparer le barème** ouvre la vue simple pour un nouveau
devoir classique. Choisissez **Ajouter une question** pour renseigner un intitulé
et un maximum, ou **Importer un barème depuis un document** si vous en avez déjà un. Le total se met à jour. Sélectionnez
**Saisir les notes**, puis ajoutez une copie et commencez la saisie ou la dictée.

**Détails pour la correction IA** montre la description, les sous-critères et
les autres réglages du même barème, sans les modifier en les repliant. Un devoir
existant peut adopter cette présentation via **Afficher le barème simple**.
Après la saisie de notes, le tableau simple est conservé en lecture seule :
passez par **Résultats détaillés → Ajuster le barème** pour recalculer les notes.

## Suivre les résultats du devoir

Sur l’écran de dictée, **Copies du devoir** affiche la note de chaque copie terminée
et l’avancement des copies en cours. Cliquez sur une ligne pour ouvrir la copie.
La **Moyenne du devoir** et sa courbe s’actualisent à l’enregistrement des points.
Ouvrez **Résultats détaillés** pour voir l’écart-type et la répartition des copies
terminées en quatre tranches égales du barème. Par exemple, pour une note sur
20 : 0 à moins de 5, 5 à moins de 10, 10 à moins de 15 et 15 à 20.
À partir de deux copies terminées, la **boîte à moustaches** présente la médiane,
les quartiles (rangs arrondis à l’entier supérieur) et les notes minimale et
maximale. Elle utilise l’échelle entière du barème et complète l’écart-type,
qui reste affiché en points. Sur écran large, les deux graphiques sont côte à
côte ; sur écran étroit, ils restent l’un sous l’autre.
Une question sans note ne compte jamais comme zéro. La courbe dans le carnet
conserve les 200 derniers relevés où le nombre
de copies terminées ou la moyenne a changé, après enregistrement des notes. Pour un
carnet existant, le premier relevé reflète l’état actuel sans inventer d’historique.

Dans **Résultats détaillés → Ajuster le barème**, modifiez le maximum d’une
question, puis cliquez sur **Appliquer et recalculer**. Par exemple, passer de
4 à 8 transforme 2/4 en 4/8 sur chaque copie concernée. Les points sont
arrondis au centième sans dérive au fil des ajustements. Un zéro reste zéro et
une case non notée reste vide. La moyenne et les totaux se mettent à jour.
La courbe du carnet repart avec le nouveau barème ; les anciens relevés restent
consultables dans **Historique des moyennes**. Ce réglage ne transforme ni le barème source ni les notes
des corrections assistées.

## Ce qui circule

L'extrait audio, la langue et un exemple de notation sans données de copies sont
envoyés au relais Whisper configuré, pas à LM Studio. Une liste
de points chiffrés et de numéros de questions peut être interprétée directement
sur la copie sélectionnée, sans redire son nom ni appeler LM Studio. Pour les autres formulations, LM Studio reçoit la transcription, les
libellés et identifiants des copies et des questions ainsi que les limites du barème. N'utilisez que des serveurs locaux que
vous contrôlez. Il n'y a pas de fournisseur de secours automatique. Une sauvegarde de
Companion contient les notes et les libellés de leurs copies : ne la partagez pas sans les protéger.

## Cas à vérifier sur le poste pilote

- Avec une copie sélectionnée : « 2 points pour la question 1 et 1 point pour la question 2 ».
- « Pour la copie de Lina, finalement je vais mettre deux points pour la question 1 » :
  remplacez uniquement la première note et vérifiez la note dans la copie de Lina.
- « Mia, question 1 : deux points ; question 2 : un point ».
- « Finalement, deux et demi à la deuxième ; je passe à Noah, un point à la première ».
- Une question qui n'existe pas, un score trop élevé et un changement de copie non identifié
  doivent laisser les notes déjà saisies intactes et signaler les champs encore vides.
- Chronométrez la durée entre la fin de la parole et l’enregistrement. Vérifiez le vrai Mac mini
  puis le navigateur utilisé, notamment Safari et les autorisations de réseau local.

Le pilote saisit les points par critère du barème, sans sous-critères ni malus. S'il
détecte un nouveau barème, il ne déplace ni ne recalcule les points automatiquement.
Le remplissage du classeur Excel est disponible depuis les résultats détaillés.

## Diagnostiquer une dictée

Dans **Suivi & diagnostic → Inspecteur réseau → Dictée · échange LM Studio**,
choisissez **Capturer le prochain parcours normal** et revenez au Carnet. La capture
ne change pas le fonctionnement de la dictée : démarrez et terminez la dictée comme d’habitude. Au retour dans l’inspecteur, les étapes montrent :

1. Le format, la taille, la langue et le contexte transmis à Whisper, le statut
   HTTP et le texte de la transcription. La capture indique si un ancien relais
   a refusé le champ de contexte et demandé une transcription sans ce champ.
2. Le texte effectivement interprété. L’inspecteur indique si Companion a reconnu
   localement la consigne ou si LM Studio a reçu le texte et le contexte
   (copie active, liste des copies, questions et maximums du barème). Dans ce
   dernier cas, il montre le payload, le statut HTTP et la réponse brute, après
   masquage des jetons connus et des adresses.
3. Le résultat du contrôle local et l’issue de la saisie : notes enregistrées,
   inchangées, refusées, ou opération interrompue sans écriture.

**Capturer la prochaine interprétation** est un test distinct qui force le passage
par LM Studio sans enregistrer de notes, même si Companion reconnaît habituellement la phrase seul.

Testez avec des copies fictives. La capture unique peut contenir des noms,
des notes et du texte dicté. Elle ne contient ni enregistrement audio ni en-têtes
HTTP, ne rejoint pas l’historique et n’est incluse dans aucun export. Pour l’effacer,
utilisez **Effacer la trace de dictée** ou rechargez l’application.

## Remplir automatiquement un classeur de notes

Dans **Résultats détaillés → Remplir mon classeur Excel**, chargez votre fichier
`.xlsx` (5 Mo maximum). LM Studio, configuré dans **Réglages IA → Dictée**,
identifie le tableau et les colonnes correspondant au barème dès l'import.
Le professeur n'a pas à choisir les colonnes ou à confirmer les correspondances.
Seuls les en-têtes, le barème et des compteurs de rapprochement sont envoyés
au serveur configuré ; les lignes d'élèves et leurs notes restent dans le navigateur.

- Modèle avec en-têtes mais sans liste d'élèves : Companion ajoute les copies
  notées et remplit les colonnes reconnues. Si LM Studio ne retient aucun tableau,
  Companion peut reprendre les en-têtes d’un modèle unique dont toutes les
  questions sont reconnues sans ambiguïté.
- Feuille entièrement vide : Companion fournit les en-têtes correspondant au
  barème et crée les lignes des copies notées.
- Classeur avec des élèves : Companion remplit les lignes qui correspondent
  de manière unique à un libellé de copie. Les homonymes et les copies sans
  ligne identifiable sont signalés et ne reçoivent pas de note.

Téléchargez ensuite **une copie `-rempli.xlsx`**. Les formules, valeurs existantes,
autres feuilles et le fichier source restent intacts. Zéro est exporté ; une
question non notée reste vide ; une copie incomplète ne reçoit pas de total.
Il n'y a pas de conversion implicite du barème. Les feuilles protégées et
masquées sont exclues. Pour un tableau déjà renseigné, une colonne d'identité
reconnue (par exemple **Élève**, **Copie**, **Nom complet**, **Nom** et **Prénom**
ou **Identifiant**) reste nécessaire dans les 40 premières lignes.
