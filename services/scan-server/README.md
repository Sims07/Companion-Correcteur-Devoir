# Relais de numérisation Companion — import local (lots 1 et 2)

Le laboratoire (lot 1) transfère **un fichier fictif** d’un smartphone. Le lot 2 ajoute un import groupé de PDF locaux directement dans le suivi des copies du devoir. Aucun fichier ne transite par GitHub Pages ou un service tiers.

## Utilisation sur macOS

1. Télécharger l'artefact `companion-scan-macos` du workflow [Scan server macOS](../../.github/workflows/scan-server.yml), décompresser, puis ouvrir le dossier. Le binaire universel prend en charge Apple Silicon et Intel, sans Rust ni Python à installer. Vérifier la provenance et le SHA-256 (`shasum -a 256 -c SHA256.txt`) ainsi que la signature (`codesign --verify --strict --all-architectures --verbose=2 companion-scan-server`). Le binaire universel final est signé ad hoc pour Apple Silicon, mais n'est pas signé avec un certificat Developer ID ni notarié par Apple. Ne désactivez pas Gatekeeper.
2. Caddy doit être installé ; le lanceur le cherche dans le PATH et les emplacements Homebrew usuels. Il lance une configuration séparée, port HTTPS **9443**, sans modifier le proxy existant de LM Studio/Bionic sur 8443. Le service Rust n'écoute que sur `127.0.0.1:8766`.
3. Ouvrir `Demarrer-Companion-Scan.command` et garder le terminal ouvert. L'adresse proposée utilise le nom Bonjour du Mac ; si nécessaire lancer avec `SCAN_HOST=192.168.1.155 ./Demarrer-Companion-Scan.command` (remplacer par l'adresse réelle du Mac mini). Le jeton affiché au démarrage est réservé au navigateur Companion.
4. Le certificat HTTPS doit être **réellement approuvé** sur les deux appareils. Le lanceur crée une autorité de test autonome dans `~/Library/Application Support/Companion Scan/data/caddy/pki/authorities/local/root.crt`. Après démarrage, ajouter ce certificat public (seulement `root.crt`, jamais la clé privée) au trousseau du Mac et l'approuver pour SSL selon les règles de votre environnement. Transférer ce certificat public vers l'iPhone, installer le profil puis vérifier l'approbation manuelle dans Réglages → Général → Informations → Réglages des certificats. N'installez cette CA que sur vos appareils de test, ne contournez pas les avertissements HTTPS et retirez-la à la fin de l'expérimentation.
5. Les deux appareils doivent être sur le même réseau, joindre l'adresse HTTPS sans alerte de certificat et accepter l'éventuelle permission réseau local. Dans **Laboratoire → Tests**, déplier **Transfert depuis un smartphone (relais local)**, saisir l'adresse HTTPS et le jeton, vérifier le relais, puis créer le QR code.
6. Scanner le QR sur l'iPhone, choisir un PDF/JPEG/PNG/WebP fictif de 20 Mio maximum, envoyer. Companion affiche le nom et le nombre d'octets reçus ; télécharger et vérifier le fichier. Après accusé de réception, le relais supprime la session. Le bouton Effacer le résultat libère aussi la copie temporaire du navigateur. Les formats HEIC ne sont pas pris en charge dans ce lot.
7. Arrêter avec Ctrl+C dans le terminal. Aucune redirection de port sur la box ; ne pas exposer ce service à Internet.

Si le certificat est acceptable mais Safari/PWA refuse encore l'accès local, tester la page dans Safari et l'import natif existant en repli. La compatibilité iPhone + PWA installée reste une recette matérielle ; Chrome/WebKit automatisés ne la démontrent pas.

## Import groupé (lot 2)

1. Dans Fichiers sur l’iPhone, sélectionner « Sur mon iPhone », créer un dossier et scanner un PDF par étudiant, avec toutes ses pages. Éviter la synchronisation iCloud ; vérifier aussi les sauvegardes de l’appareil.
2. Dans le devoir, ouvrir le suivi des copies → Ajouter des copies → Importer depuis mon téléphone. Fournir l’adresse et le jeton du nouveau relais. Le certificat local existant reste utilisable si son autorité n’a pas changé.
3. Créer un QR, le scanner, sélectionner plusieurs PDF dans Fichiers et toucher Envoyer les copies. Le relais accepte 100 PDF maximum, 20 Mio par PDF, 128 Mio par lot. Une session expire après 15 minutes.
4. Companion importe les fichiers dans **le devoir de départ**, un PDF par copie, toutes les pages ensemble. Les corrections restent en attente. En cas de navigation revenir au devoir pour suivre ou terminer le transfert. Le téléphone peut reprendre un envoi interrompu tant que la session est active ; aucune copie n’est supprimée sur le téléphone.
5. Vérifier la confirmation d'import et la liste des copies avant d'effacer manuellement les PDF locaux. Pour les premières recettes, utiliser uniquement des PDF fictifs. L'import local classique reste disponible.

## API v2 — import groupé

| Requête | Autorisation | Résultat |
|---|---|---|
| POST /v2/batches | jeton du relais | QR et URL /batch avec jeton d'envoi dans le fragment |
| POST /v2/batches/{id}/files/{index} | jeton d'envoi | PDF binaire ; index de 0 à n-1 ; même fichier réessayé sans duplication |
| POST /v2/batches/{id}/finish/{count} | jeton d'envoi | confirme le nombre attendu de PDF |
| GET /v2/batches/{id} | jeton du relais | liste ordonnée des métadonnées et état de fin |
| GET /v2/batches/{id}/files/{index} | jeton du relais | octets, seulement après confirmation de fin |
| DELETE /v2/batches/{id} | jeton du relais | libère le lot après import ou annulation |

Les deux écrans mobiles embarquent directement les feuilles de tokens et de contrôles, ainsi que l’icône du Design System Companion : aucun appel externe n’est nécessaire.

La santé du serveur annonce `batchApi: 2` sans casser `api: 1`. Aucun transfert de copie sur Internet ni correction IA déclenchée par le relais. Les PDF sont temporairement conservés en RAM ; le navigateur réutilise le service existant d'import et de stockage local des copies. Les métadonnées et les jetons ne figurent pas dans le diagnostic réseau.

## API v1

| Requête | Autorisation | Résultat |
|---|---|---|
| GET /health | aucune | identité et version du service |
| POST /v1/sessions | jeton du relais | identifiant, QR SVG, URL /phone avec jeton d'envoi dans le fragment, durée 300 s |
| POST /v1/sessions/{id}/file | jeton d'envoi | corps binaire, Content-Type et X-Scan-Filename encodé ; 201 |
| GET /v1/sessions/{id} | jeton du relais | métadonnées ou null |
| GET /v1/sessions/{id}/file | jeton du relais | octets |
| DELETE /v1/sessions/{id}/ack | jeton du relais | nettoyage après réception |
| DELETE /v1/sessions/{id} | jeton du relais | annulation idempotente |

Authorization: Bearer. Jetons séparés de 256 bits aléatoires, un fichier par session, quatre sessions maximum, limite 20 Mio par fichier et délai d'envoi 60 secondes. Les doublons sont refusés (409), les sessions expirées renvoient 410. Le service ne conserve aucun fichier sur disque, ni nom de fichier dans ses logs ; le cache HTTP est interdit. Les signatures simples de format ne constituent pas une analyse antivirus. Ne pas traiter de copies réelles pendant la recette.

Configuration : `SCAN_PUBLIC_URL` origine HTTPS correspondant au Caddyfile, `SCAN_ALLOWED_ORIGIN` par défaut `https://sims07.github.io`, `SCAN_BIND` loopback uniquement, `SCAN_ADMIN_TOKEN` optionnel (sinon généré à chaque démarrage). Le jeton reste en mémoire du laboratoire, pas dans le stockage local. Les sessions expirent même en cas d'arrêt du navigateur. Le navigateur téléphone ne peut pas récupérer les fichiers ni créer d'autres sessions.

## Développement

```sh
cargo test --locked --manifest-path services/scan-server/Cargo.toml
npm run test -- tests/ui/LocalScanProbe.test.tsx tests/ui/ContinuityScanProbe.test.tsx
```

Le workflow dédié teste un aller-retour via HTTPS et le vrai backend avec Playwright, compile et signe le binaire macOS universel, vérifie les signatures des deux architectures et teste l'archive décompressée via le lanceur macOS et HTTPS avec le certificat local approuvé par le client de test. Le CI normal reste indépendant. L'ADR du pilote est [ADR-0031](../../docs/adr/0031-local-scan-relay.md).

### Supervision locale

`GET /v2/metrics` exige le jeton administrateur. Les compteurs de fichiers, PDF et octets reçus (hors réessais idempotents) vivent en mémoire depuis le démarrage, ainsi que le nombre de lots et sessions non expirés. Ils ne contiennent ni fichier, ni nom, ni jeton et ne signifient pas que les copies ont été importées dans le carnet.
