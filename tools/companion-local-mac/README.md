# Compagnon Services (macOS)

Application de contrôle des services locaux. Elle ne contient pas de copie et ne démarre pas le moteur LLM lui-même.

## Migration sur un Mac déjà configuré

1. Arrêter les anciens fichiers .command avec Ctrl+C ; laisser Bionic ou LM Studio ouvert avec son serveur local.
2. Télécharger le ZIP **Compagnon-Services-macOS.zip** d'une release Scan depuis GitHub, décompresser, déplacer Compagnon Services.app dans Applications et l'ouvrir. Si macOS affiche un blocage Gatekeeper, vérifier la provenance et autoriser uniquement ce programme dans Confidentialité et sécurité. Le pilote utilise une signature ad hoc, pas une notarisation.
3. Les deux groupes démarrent à l'ouverture. Si le proxy ou Whisper n'est pas disponible, vérifier le moteur LLM, le Caddyfile, les outils Homebrew et le modèle installés. L'application n'installe aucun outil manquant silencieusement. Choisir explicitement un autre modèle Whisper autorise son téléchargement au prochain démarrage.
4. Le proxy historique sur :8443 conserve son Caddyfile et son autorité, le relais :9443 conserve celle dans Application Support/Companion Scan. Ne supprimer aucun certificat.
5. Le jeton Scan généré dans le trousseau est nouveau lors de cette migration ; le copier avec le bouton Jeton de la carte Import iPhone. Il reste stable ensuite. Le jeton Whisper existant est lu uniquement à la demande.

## Utilisation

Le tableau affiche des contrôles réseau réels, et non simplement des PID. Les compteurs Rust ne contiennent aucune donnée personnelle ; ils correspondent aux fichiers acceptés depuis le démarrage et non à la validation du carnet. Fermer la fenêtre ne quitte pas les services ; quitter l'application les arrête. L'option Démarrer à l'ouverture démarre les deux groupes au lancement suivant de l'application. Les anciennes commandes restent utilisables séparément mais ne doivent pas tourner en même temps que l'application. Les ports restent inchangés.

Le bouton Mettre à jour récupère la version publique Scan publiée sur le dépôt GitHub, vérifie le digest SHA-256 fourni par GitHub et la signature macOS, installe le binaire dans un nouveau dossier et vérifie son démarrage. Aucun ZIP n'est à manipuler. Un transfert actif reporte la mise à jour. Le binaire antérieur est conservé en cas de problème. Gatekeeper peut demander l'autorisation d'un nouveau binaire non notarié. Le proxy de dictée et ses modèles ne sont pas modifiés par cette mise à jour Scan.

## Développement

`build-macos.sh <binaire-scan-universel> <sortie> <build>` compile l'application native et les tests Swift, rassemble les lanceurs et le relais vocal canonique, signe l'archive et vérifie son contenu. Le workflow Scan server macOS effectue cette construction et publie le binaire seul et l'application dans les releases Scan dédiées.


## Mode serveur et mémoire GPU

Le maintien éveillé démarre par défaut avec l'application : `caffeinate -i -s -w <pid>` protège de la veille système pendant l'usage, sans maintenir l'écran allumé. Le switch libère cette assertion ; quitter l'application la libère aussi. Il ne modifie pas les préférences macOS globales.

Sur Apple Silicon, l'application lit `iogpu.wired_limit_mb`. Le bouton **Appliquer 28 000 Mio** propose la commande fixe `/usr/sbin/sysctl -w iogpu.wired_limit_mb=28000` via l'autorisation administrateur standard de macOS. Ce réglage non garanti sur toutes les versions est un plafond de mémoire GPU câblée, pas de RAM allouée. Sur 32 Gio il laisse environ 4,7 Gio en dehors du plafond. Le preset est désactivé si le paramètre n'est pas disponible ou s'il laisserait moins de 4 Gio de mémoire physique au système. L'appliquer et le rétablir avant de lancer les corrections ; selon le moteur, recharger le modèle pour qu'il voie la nouvelle limite. On n'enregistre aucun mot de passe et aucun service privilégié persistant n'est installé. **Réappliquer à l'ouverture** est optionnel, désactivé par défaut ; inutile de demander une autorisation si la valeur est déjà appliquée. La lecture après modification est la preuve affichée. Restaurer la valeur précédente (ou le réglage macOS 0) désactive cette réapplication ; quitter l'application ne modifie pas la limite en cours. Les tests CI vérifient les garde-fous sans écrire de sysctl.

## Mise à jour automatique de Whisper

**Mise à jour de Whisper.cpp → Au démarrage** est activé par défaut. Lors du démarrage du groupe IA locale et dictée, l'application vérifie les mises à jour Homebrew et exécute uniquement `brew upgrade --formula whisper.cpp` si une nouvelle version est disponible. Les dépendances nécessaires peuvent être mises à jour par Homebrew ; pas de mise à jour générale, de nettoyage automatique, ni de sudo. Le changement de ce réglage prend effet au prochain démarrage du groupe. Les installations hors Homebrew ne sont pas modifiées.

La vérification est bornée à 45 secondes et la mise à jour à trois minutes. En cas d'absence de réseau ou d'échec, la version locale est testée. Si une nouvelle version ne démarre pas avec le modèle multilingue existant, Compagnon Services essaie le binaire précédent conservé dans le Cellar Homebrew. L'application n'annonce le retour à l'ancienne version qu'après réponse de `/health`. Si Homebrew a supprimé l'ancienne version ou modifié ses dépendances et qu'elle ne démarre plus, un message d'erreur est affiché. Une version précédemment refusée n'est pas réessayée tant qu'une autre version n'est pas disponible et que le dernier binaire fonctionnel est toujours présent.

Les fichiers modèles (et leur contrôle d'intégrité), le jeton et le certificat restent inchangés par une mise à jour du moteur. La version active et le résultat de la vérification s'affichent dans l'application. Aucun nouveau ZIP de Compagnon Services n'est nécessaire pour les mises à jour ultérieures de Whisper.


## Modèle de transcription

Dans **Whisper · transcription**, arrêtez le groupe **IA locale et dictée**, choisissez Small, Medium, Large-v3 Turbo ou Large-v3 puis redémarrez ce groupe. Small reste la valeur existante par défaut. Medium est le premier compromis à essayer si la transcription courte de Small est imprécise. La sélection est mémorisée et le modèle actif est affiché après contrôle de disponibilité. Un modèle externe ne peut pas être identifié par cette application.

| Modèle multilingue non quantifié | Disque | Mémoire indicative whisper.cpp |
| --- | ---: | ---: |
| Small | 0,49 Go | 0,85 Go |
| Medium | 1,53 Go | 2,1 Go |
| Large-v3 Turbo | 1,62 Go | À mesurer |
| Large-v3 | 3,10 Go | 3,9 Go |

Ces estimations ne sont pas des mesures de mémoire Metal sur le poste. Vérifiez la pression mémoire avec le modèle LLM chargé et comparez la transcription du même audio ; une lettre isolée reste ambiguë même avec un grand modèle.

Le modèle choisi est téléchargé uniquement s'il est absent, depuis une révision épinglée du [catalogue whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp), avec contrôle préalable de l'espace libre, taille et SHA-256 avant publication atomique. Les autres fichiers ne sont jamais remplacés ni supprimés. Interrompre le service annule le téléchargement et nettoie le fichier temporaire. En cas d'échec, choisir Small et redémarrer : pas de bascule silencieuse vers un modèle différent. La procédure historique séparée reste inchangée et utilise Small. Aucune saisie de notes, requête LLM, URL ou configuration de certificats n'est modifiée.
