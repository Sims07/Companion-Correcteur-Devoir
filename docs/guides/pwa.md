# Installation PWA

Décisions d’architecture associées : [ADR-0003](../adr/0003-local-first-privacy.md), [ADR-0004](../adr/0004-pwa-indexeddb.md).

Sur Chrome ou Edge, ouvrir l'application en HTTPS puis utiliser **Installer l'application** dans le navigateur.
Sur iPhone/iPad, utiliser Safari → Partager → **Sur l'écran d'accueil**.
L’analyse IA nécessite un serveur accessible, par exemple LM Studio sur cette machine.

La construction de production (`npm run build`) génère `dist/sw.js` avec
la liste exacte des ressources compilées. Le cache est limité à l'interface :
les copies, les données IndexedDB et les appels IA ne sont jamais ajoutés au
cache du service worker. La consultation de l'interface hors ligne fonctionne
après une première visite en ligne réussie. Les fonctions IA restent indisponibles si le serveur est hors ligne.

La portée du service worker, le manifeste et les icônes suivent automatiquement
le chemin de déploiement de GitHub Pages (`/Companion-Correcteur-Devoir/`).
Chaque nouvelle compilation renouvelle la version du cache.

## Transférer le stockage de localhost vers la PWA

Les origines localhost et GitHub Pages ne partagent ni localStorage ni IndexedDB.
Dans **Paramètres généraux → Sauvegarde et transfert** :

1. Depuis la version locale lancée avec npm run dev, cliquez **Télécharger ma sauvegarde**.
2. Dans la PWA publiée, ouvrez le même écran, sélectionnez le JSON puis **Restaurer la sauvegarde**.
3. Rechargez l’application pour afficher les devoirs, les évaluations et les réglages restaurés.

La sauvegarde inclut tous les sept magasins IndexedDB (copies, corrections, mémoire,
évaluations, campagnes, transcriptions et traces) et les clés localStorage
préfixées par companion- ou companion:. Le fichier contient aussi les images
archivées et peut comporter des informations sensibles : conservez-le localement,
comme les copies d’origine. Aucune requête au serveur n’est effectuée pour
sauvegarder ou restaurer.

**Mode par défaut : fusion.** Les enregistrements IndexedDB déjà présents sont
conservés, les devoirs/profils et historiques Biologie portant de nouveaux
identifiants sont ajoutés aux listes existantes (même si la PWA a initialisé
le radar biologique à vide). Les autres réglages déjà présents ne changent pas. Pour
retrouver la configuration de l’ancienne application dans une PWA neuve,
cochez « Mettre à jour les éléments de même identifiant » : cela met à jour les
clés et les enregistrements correspondants sans supprimer les données absentes
du fichier. Une confirmation explicite est demandée.

Conservez le fichier et les données de localhost tant que la restauration n’est
pas contrôlée (devoirs, historiques et réglages). Le fichier est un instantané
à la date d’export : il ne synchronise pas automatiquement les deux origines.

### Radar Biologie vide après un import antérieur

Avant cette correction, le mode fusion ignorait `companion:biology-teacher-radar:v1`
si la PWA avait déjà créé cette clé avec `[]`. Les résultats sont bien contenus
dans l'ancien fichier s'il affiche désormais **Radar Biologie : N observation(s)**,
avec N supérieur à zéro. **Réimportez ce même fichier en mode fusion** puis
rechargez l'application : aucune relance de batterie IA n'est nécessaire.

Si le fichier affiche **0 observation**, les résultats n'y figurent pas :
retournez sur le localhost d'origine (même navigateur et port), vérifiez le
radar, puis exportez une nouvelle sauvegarde. Ne supprimez pas les données
localhost tant que le radar n'a pas été restauré.

### Connexion de la PWA HTTPS à LM Studio sur Mac

Sur une nouvelle installation, ouvrez **Réglages IA**, démarrez le serveur local de LM Studio sur le port 1234 puis cliquez sur **Tester la connexion**. Sélectionnez le modèle principal dans les résultats. Pour vérifier le barème sur la même machine, utilisez une adresse de boucle locale comme `http://localhost:1234`.

Depuis GitHub Pages, le navigateur peut bloquer la connexion HTTP à localhost. Vérifiez les autorisations du navigateur pour le réseau local et la configuration CORS du serveur. Sur Mac, vous pouvez aussi utiliser le [lanceur HTTPS pour LM Studio](../../tools/lmstudio-https-mac/README.md).

Ne publiez pas le port du serveur sur Internet. Si le serveur tourne sur un autre ordinateur, les documents quittent l’appareil qui affiche la PWA.

Les profils natifs historiques restent associés à leur adresse d’origine. Pour passer à LM Studio, choisissez ce fournisseur dans les réglages, vérifiez l’adresse et l’authentification puis sélectionnez un modèle détecté. La suppression d’un profil laisse les résultats antérieurs consultables.

### Plusieurs PWA sur le même domaine GitHub Pages

Le manifeste donne à Compagnon un identifiant stable et **propre à son
répertoire** : `/Companion-Correcteur-Devoir/`. Ne jamais utiliser `id: "."`
sur GitHub Pages : Chrome résout ce champ depuis l'origine
`https://sims07.github.io/`, ce qui provoque un conflit d'identité avec
d'autres PWA installées sur le même domaine (par exemple Saveurs & Notes).

Le `start_url` et le `scope` restent relatifs au fichier manifeste et
limités à `/Companion-Correcteur-Devoir/`.

Pour une installation Chrome déjà affectée, conserver les données et les
sauvegardes existantes. Une fois le nouveau manifeste déployé, installer
**Compagnon Correcteur** comme application distincte depuis Chrome. Si
Saveurs & Notes continue à proposer l'ouverture des liens Compagnon, vérifier
son installation d'origine ; ne supprimer aucune donnée de site sans sauvegarde.

## Conservation des résultats sur Safari (Mac)

Une app web créée via **Safari → Ajouter au Dock** conserve ses propres données,
distinctes des onglets Safari, même pour la même adresse. Rouvrez donc toujours
**la même icône d'application** pour retrouver l'historique de cette installation ;
ouvrir la même URL dans un onglet Safari ne permet pas d'accéder aux archives de la PWA.

Dans **Suivi & diagnostic → Suivi des corrections → Occupation du stockage local**,
vérifiez **Protection contre l'éviction**. Si le statut est **Stockage standard**,
cliquez **Protéger mon stockage**. Le navigateur peut accorder ou refuser la demande
`navigator.storage.persist()`. En cas de refus, le risque d'éviction subsiste.
La protection ne récupère aucune archive déjà disparue et ne protège pas des
effacements manuels ou de toute défaillance locale.

Après une campagne importante, utilisez **Télécharger ma sauvegarde** et conservez
le JSON sur le Mac (idéalement dans un répertoire sauvegardé). Les photos de copies
restent sur l'appareil, sans transfert cloud. Vérifiez les données avant toute
désinstallation, remise à zéro ou réimportation.

Références : [Apple — apps web Safari sur Mac](https://support.apple.com/fr-fr/104996)
et [WebKit — politique de stockage et persistance](https://webkit.org/blog/14403/updates-to-storage-policy/).
