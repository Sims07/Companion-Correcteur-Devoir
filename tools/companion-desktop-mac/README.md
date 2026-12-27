# Compagnon macOS

Application native pour Intel et Apple Silicon, mêmes interfaces React que la PWA HTTPS. Le navigateur classique demeure disponible. Le PDF reçu via Continuité ne passe pas par le relais QR : il va au devoir sélectionné, une copie par scan, sans lancer l'IA. Le menu Apple reste Fichier → Importer depuis l'iPhone → Scanner des documents après avoir cliqué sur Scanner depuis l'iPhone.

## Transfert de données

1. Dans le Compagnon Safari, ouvrir Paramètres généraux → Sauvegarde et transfert et télécharger une sauvegarde dans un dossier local. Conserver cette copie et Safari intacts.
2. Ouvrir Compagnon.app, vérifier que le carnet est vierge pour une nouvelle installation, puis ouvrir le même panneau.
3. Sélectionner la sauvegarde, vérifier le résumé, restaurer et recharger. Les notes et copies doivent correspondre. Ne jamais écraser une installation native découverte non vide sans sauvegarde préalable. Tester d'abord avec des données fictives.
4. Vérifier les réglages de connexion (les secrets non sauvegardés peuvent être à ressaisir), lancer un test IA et une dictée. Exporter une sauvegarde native.

Le premier chargement du front exige l'accès au site HTTPS. Aucun transfert de fichiers vers GitHub n'est ajouté par le wrapper. Les réglages de relais existants restent utilisables. Le stockage de l'application et de Safari n'est pas synchronisé.
