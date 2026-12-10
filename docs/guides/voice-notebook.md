# Essayer le Carnet vocal de correction

Le pilote est destiné aux **données fictives**. Le professeur lit la copie sur papier et
décide des points. La dictée en facilite la saisie ; elle ne corrige jamais à sa place.

1. Préparez un devoir et un barème dans le parcours habituel (l'import actuel de
   barème reste disponible). Dans **Mes devoirs**, ouvrez **Carnet de correction · Pilote**
   sur le devoir préparé.
2. Ajoutez deux copies fictives, Mia et Noah, avec des libellés distincts. Sélectionnez Mia.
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
5. En haut du carnet, vérifiez la **copie active**, cliquez sur **Dicter** puis sur
   **Terminer la dictée**. L’encadré **Vérifier la dictée** présente les points avant et après
   par copie et par question. Cliquez sur **Appliquer la dictée** pour les enregistrer.
   Pour corriger le texte, choisissez **Ne pas appliquer**, puis **Relire ou corriger la transcription**.
   Sans micro, ouvrez **Saisir une consigne au clavier**.
6. Fermez puis rouvrez le Carnet pour vérifier les notes enregistrées. Les sauvegardes Companion
   incluent les points du Carnet. Supprimer le devoir retire ses données du Carnet sans supprimer
   les corrections assistées déjà archivées.

## Suivre les résultats du devoir

Sur l’écran de dictée, **Copies du devoir** affiche la note de chaque copie terminée
et l’avancement des copies en cours. Cliquez sur une ligne pour ouvrir la copie.
La **Moyenne du devoir** et sa courbe s’actualisent à l’enregistrement des points.
Ouvrez **Résultats détaillés** pour consulter également l’écart-type. Une question sans note ne
compte jamais comme zéro. La courbe conserve les 200 derniers relevés où le nombre
de copies terminées ou la moyenne a changé, après enregistrement des notes. Pour un
carnet existant, le premier relevé reflète l’état actuel sans inventer d’historique.

## Ce qui circule

L'extrait audio est envoyé au relais Whisper configuré, pas à LM Studio. Une liste
de points chiffrés et de numéros de questions peut être interprétée directement
sur la copie sélectionnée, sans redire son nom ni appeler LM Studio. L'aperçu reste
à confirmer. Pour les autres formulations, LM Studio reçoit la transcription, les
libellés et identifiants des copies et des questions ainsi que les limites du barème. N'utilisez que des serveurs locaux que
vous contrôlez. Il n'y a pas de fournisseur de secours automatique. Une sauvegarde de
Companion contient les notes et les libellés de leurs copies : ne la partagez pas sans les protéger.

## Cas à vérifier sur le poste pilote

- Avec une copie sélectionnée : « 2 points pour la question 1 et 1 point pour la question 2 ».
- « Pour la copie de Lina, finalement je vais mettre deux points pour la question 1 » :
  remplacez uniquement la première note et vérifiez le nom dans l’aperçu.
- « Mia, question 1 : deux points ; question 2 : un point ».
- « Finalement, deux et demi à la deuxième ; je passe à Noah, un point à la première ».
- Une question qui n'existe pas, un score trop élevé et un changement de copie non identifié
  doivent conduire à une précision, sans modifier les notes déjà saisies.
- Chronométrez la durée entre la fin de la parole et l'aperçu. Vérifiez le vrai Mac mini
  puis le navigateur utilisé, notamment Safari et les autorisations de réseau local.

Le pilote saisit les points par critère du barème, sans sous-critères ni malus. S'il
détecte un nouveau barème, il ne déplace ni ne recalcule les points automatiquement.
Le remplissage du classeur Excel existant n'est pas activé dans cette première tranche.

## Diagnostiquer une dictée

Dans **Suivi & diagnostic → Inspecteur réseau → Dictée · échange LM Studio**,
choisissez **Capturer le prochain parcours normal** et revenez au Carnet. La capture
ne change pas le fonctionnement de la dictée : démarrez le micro ou interprétez
le texte saisi ou corrigé. Au retour dans l’inspecteur, les étapes montrent :

1. Le format, la taille et la langue transmis à Whisper, le statut HTTP et le
   texte de la transcription. Sans micro, aucun appel Whisper n’est effectué.
2. Le texte effectivement interprété. L’inspecteur indique si Companion a reconnu
   localement la consigne ou si LM Studio a reçu le texte et le contexte
   (copie active, liste des copies, questions et maximums du barème). Dans ce
   dernier cas, il montre le payload, le statut HTTP et la réponse brute, après
   masquage des jetons connus et des adresses.
3. Le résultat du contrôle local et l’issue de l’aperçu : appliqué, non appliqué
   ou quitté sans enregistrer. L’enregistrement exige toujours une confirmation.

**Capturer la prochaine interprétation** est un test distinct qui force le passage
par LM Studio même si Companion reconnaît habituellement la phrase seul.

Testez avec des copies fictives. La capture unique peut contenir des noms,
des notes et du texte dicté. Elle ne contient ni enregistrement audio ni en-têtes
HTTP, ne rejoint pas l’historique et n’est incluse dans aucun export. Pour l’effacer,
utilisez **Effacer la trace de dictée** ou rechargez l’application.
