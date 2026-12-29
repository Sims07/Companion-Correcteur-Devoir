# Transférer ses réglages d'une installation à une autre

1. Sur l'ancien Compagnon, ouvrir **Paramètres généraux → Configuration technique**.
2. Cliquer sur **Exporter la configuration**. Les adresses, modèles, options de correction personnelles et profils IA du laboratoire, ainsi que les préférences Whisper sauvegardées, sont exportés. L'adresse du relais QR est également exportée si elle a été mémorisée après un appairage réussi.
3. Si nécessaire, cocher auparavant **Inclure les jetons d'accès mémorisés**. Le fichier JSON contient alors les jetons en clair : ne pas l'envoyer par messagerie ou le publier. Les jetons non mémorisés et de session restent à saisir.
4. Sur le nouveau Compagnon, ouvrir le même panneau, sélectionner le fichier au moyen de **Importer une configuration**, lire le résumé et choisir **Importer et recharger**. Les réglages du fichier sont remplacés, les profils du laboratoire qui n'y figurent pas sont conservés et les devoirs existants restent intacts.
5. Vérifier la connexion IA et Whisper. Les certificats HTTPS demeurent ceux du système, à approuver sur chaque appareil si nécessaire. Pour déplacer également les devoirs, utiliser séparément **Sauvegarde et transfert**.

Les campagnes, méthodes publiées, copies, notes, historiques et jetons temporaires ne font pas partie du fichier technique. Une configuration sans jeton ne réutilise un jeton déjà mémorisé sur la destination que pour la même connexion.
