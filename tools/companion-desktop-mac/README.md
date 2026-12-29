# Compagnon macOS

Application native pour Intel et Apple Silicon, mêmes interfaces React que la PWA HTTPS. Le navigateur classique demeure disponible. Le PDF reçu via Continuité ne passe pas par le relais QR : il va au devoir sélectionné, une copie par scan, sans lancer l'IA. Cliquez sur « Scanner depuis l’iPhone » puis choisissez « Scanner des documents » dans le menu qui apparaît sous le bouton. Si macOS ne fournit pas encore la liste des actions, ouvrez la rubrique d’import dans ce même menu. Les versions précédentes de l’application utilisent toujours Fichier → Importer depuis l’iPhone.

Pour vérifier sur Mac avec un iPhone, ouvrez un devoir, faites défiler la page et cliquez sur le bouton. Vérifiez la position du menu et la présence directe de « Scanner des documents ». Fermez avec Échap, recommencez et scannez deux pages. Vérifiez qu’une seule copie en attente apparaît et qu’elle reste disponible après réouverture.

## Transfert de données

1. Dans le Compagnon Safari, ouvrir Paramètres généraux → Sauvegarde et transfert et télécharger une sauvegarde dans un dossier local. Conserver cette copie et Safari intacts.
2. Ouvrir Compagnon.app, vérifier que le carnet est vierge pour une nouvelle installation, puis ouvrir le même panneau.
3. Sélectionner la sauvegarde, vérifier le résumé, restaurer et recharger. Les notes et copies doivent correspondre. Ne jamais écraser une installation native découverte non vide sans sauvegarde préalable. Tester d'abord avec des données fictives.
4. Vérifier les réglages de connexion (les secrets non sauvegardés peuvent être à ressaisir), lancer un test IA et une dictée. Exporter une sauvegarde native.

Le même import PDF est utilisé dans la PWA et dans WKWebView ; le couple bibliothèque/worker PDF.js de compatibilité prend en charge les moteurs JavaScript plus anciens. La recette native vérifie les paramètres généraux avant le parcours de scan.

Le premier chargement du front exige l'accès au site HTTPS. Aucun transfert de fichiers vers GitHub n'est ajouté par le wrapper. Les réglages de relais existants restent utilisables. Le stockage de l'application et de Safari n'est pas synchronisé.
