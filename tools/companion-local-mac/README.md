# Compagnon Services (macOS)

Application de contrôle des services locaux. Elle ne contient pas de copie et ne démarre pas le moteur LLM lui-même.

## Migration sur un Mac déjà configuré

1. Arrêter les anciens fichiers .command avec Ctrl+C ; laisser Bionic ou LM Studio ouvert avec son serveur local.
2. Télécharger le ZIP **Compagnon-Services-macOS.zip** d'une release Scan depuis GitHub, décompresser, déplacer Compagnon Services.app dans Applications et l'ouvrir. Si macOS affiche un blocage Gatekeeper, vérifier la provenance et autoriser uniquement ce programme dans Confidentialité et sécurité. Le pilote utilise une signature ad hoc, pas une notarisation.
3. Les deux groupes démarrent à l'ouverture. Si le proxy ou Whisper n'est pas disponible, vérifier le moteur LLM, le Caddyfile, les outils Homebrew et le modèle installés. L'application n'installe aucun outil ni modèle silencieusement.
4. Le proxy historique sur :8443 conserve son Caddyfile et son autorité, le relais :9443 conserve celle dans Application Support/Companion Scan. Ne supprimer aucun certificat.
5. Le jeton Scan généré dans le trousseau est nouveau lors de cette migration ; le copier avec le bouton Jeton de la carte Import iPhone. Il reste stable ensuite. Le jeton Whisper existant est lu uniquement à la demande.

## Utilisation

Le tableau affiche des contrôles réseau réels, et non simplement des PID. Les compteurs Rust ne contiennent aucune donnée personnelle ; ils correspondent aux fichiers acceptés depuis le démarrage et non à la validation du carnet. Fermer la fenêtre ne quitte pas les services ; quitter l'application les arrête. L'option Démarrer à l'ouverture démarre les deux groupes au lancement suivant de l'application. Les anciennes commandes restent utilisables séparément mais ne doivent pas tourner en même temps que l'application. Les ports restent inchangés.

Le bouton Mettre à jour récupère la version publique Scan publiée sur le dépôt GitHub, vérifie le digest SHA-256 fourni par GitHub et la signature macOS, installe le binaire dans un nouveau dossier et vérifie son démarrage. Aucun ZIP n'est à manipuler. Un transfert actif reporte la mise à jour. Le binaire antérieur est conservé en cas de problème. Gatekeeper peut demander l'autorisation d'un nouveau binaire non notarié. Le proxy de dictée et ses modèles ne sont pas modifiés.

## Développement

`build-macos.sh <binaire-scan-universel> <sortie> <build>` compile l'application native et les tests Swift, rassemble les lanceurs et le relais vocal canonique, signe l'archive et vérifie son contenu. Le workflow Scan server macOS effectue cette construction et publie le binaire seul et l'application dans les releases Scan dédiées.
