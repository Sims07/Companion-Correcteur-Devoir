# ADR-0033 — Panneau macOS des services locaux

## Métadonnées

- Statut : Proposé
- Date : 2026-12-27
- ADR associés : 0018, 0031, 0032

## Contexte

L'enseignant doit lancer manuellement deux scripts sur le Mac mini qui héberge le moteur d'inférence. Leur autorisation macOS et leurs consoles demandent des manipulations répétées. Les services de dictée et de transfert restent indépendants et n'ont pas besoin de communiquer avec un service SaaS.

## Alternatives envisagées

Une page hébergée par le relais ne peut pas démarrer ce relais lorsqu'il est arrêté. Une application Electron ajouterait un moteur de navigateur au serveur local. Un serveur unique avec un nouveau certificat modifierait les deux chemins TLS déjà validés. Une application SwiftUI légère peut superviser les lanceurs sans remplacer leur architecture.

## Décision

Distribuer une application locale SwiftUI universelle (Mac Intel et Apple Silicon, macOS 13+) qui supervise deux groupes de processus à l'aide des lanceurs existants : IA/Whisper/Caddy sur 8443, Scan Rust/Caddy sur 9443. Les adresses, modèles, configuration et CA précédentes restent inchangés. Le relais canonique Python est embarqué directement depuis `tools/voice-relay`. Le moteur LLM reste indépendant.

Mesurer les états par des sondes de disponibilité, et les volumes par un endpoint authentifié de Scan. Les compteurs sont des fichiers effectivement reçus depuis le démarrage du serveur, pas des notes ni une preuve d'import dans le carnet. Le jeton Scan est généré une seule fois dans le trousseau macOS ; le jeton Whisper existant est conservé. Ne jamais afficher les jetons dans les journaux.

Publier les binaires Scan dans des releases dédiées, versionnées et distinctes des releases PWA. Un bouton télécharge depuis le dépôt officiel, vérifie taille, SHA-256, architecture et signature, installe en emplacement versionné neuf, puis vérifie la disponibilité avant de conserver le changement. En cas d'échec, revenir au binaire précédent. Pas d'arrêt volontaire pendant un transfert actif.

## Conséquences positives

Une fenêtre, deux interrupteurs, démarrage automatique à l'ouverture, copie des adresses et jetons, contrôle de disponibilité et mise à jour sans gérer des ZIP. Le processus Rust reste léger et le modèle Whisper déjà installé est réutilisé.

## Compromis et limites

L'application suppose le proxy HTTPS historique, Homebrew, Caddy, whisper.cpp, ffmpeg, Python et le modèle Whisper déjà installés. Elle n'installe pas de dépendance sans action de configuration. L'interface supervise uniquement ses propres processus ; un ancien Terminal doit être arrêté avant migration. La signature ad hoc n'est pas une notarisation Apple ; Gatekeeper peut demander une autorisation du premier lancement ou d'un nouveau binaire. Aucune protection système n'est désactivée. Le lancement à l'ouverture concerne l'application, pas la connexion macOS. Les mises à jour ne touchent que Rust, pas le moteur LLM ni l'application SwiftUI.

## Garde-fous et tests

Tests Rust d'authentification, comptage et idempotence ; tests navigateur des imports existants ; tests Swift de validation du manifeste et d'encodage des compteurs ; compilation et signature des deux architectures ; smoke test du relais HTTPS dans CI. Test d'acceptation sur un Mac mini réel avec configuration historique : arrêt/démarrage des deux groupes, dictée, transfert iPhone multipage et mise à jour avec retour arrière si échec.

## Références

[Guide du relais local](../../services/scan-server/README.md) et [guide de l’application](../../tools/companion-local-mac/README.md).


### Mode serveur

L'assertion de veille explicite est supervisée indépendamment des deux groupes, avec `caffeinate -i -s -w <pid>` lié à l'application plutôt qu'un changement global des réglages énergie. Le plafond GPU expérimental `iogpu.wired_limit_mb=28000` est une action administrateur explicite, bornée par la mémoire physique et disponible uniquement sur Apple Silicon si le sysctl est accessible ; elle ne doit pas être déclenchée pendant une correction. Le choix de réappliquer au démarrage est opt-in, vérifié par relecture et réversible. L'application ne modifie aucune politique de sécurité ni ne conserve de mot de passe.
