# ADR-0014 — Affecter les méthodes de correction par catégorie

## Métadonnées

- Statut : Accepté
- Date : 2026-12-03

## Contexte

La promotion depuis le Radar rend des méthodes disponibles mais ne suffit pas à choisir
celle qui traite une copie. Une révision active globale remplaçait simultanément les
méthodes de biologie et de schémas alors que les preuves ne couvrent pas les mêmes corpus.

## Alternatives envisagées

Activer automatiquement la dernière promotion globale pouvait changer un devoir non
concerné. Recopier les réglages ou les adresses depuis le Radar aurait cassé le caractère
portable du profil et la maîtrise des connexions côté professeur.

## Décision

Le Laboratoire publie des profils portables et indique leur disponibilité dans son contrat
public. La gestion des configurations peut aussi publier un instantané direct, sans
campagne ni score inventés : la source est la configuration enregistrée, et seuls
les réglages exécutables de la catégorie choisie (biologie ou schémas) sont publiés.
Les réglages exclusifs aux essais comparatifs ne sont pas exécutés en Correction ;
une configuration qui en dépend doit être modifiée avant publication. Le transport
est conservé, pas l’adresse ni le jeton. L’édition ou la suppression du profil de
test ne modifie pas une révision déjà publiée. La promotion d’une configuration
directe ne constitue pas une preuve d’évaluation pour un devoir mixte. La publication seule ne déplace aucune affectation. Correction valide puis
enregistre une décision locale par catégorie (biologie, schéma, mixte). Le moteur vérifie
les capacités, les modèles et les transports avant de résoudre le plan. Une méthode
mixte évaluée prime sur le routage spécialisé seulement si son affectation est confirmée
et compatible. Sinon, le barème est partitionné et le texte comme les schémas résolvent
chacun leur propre méthode, avec le Standard comme repli local explicite.

Le [mode expert](0017-teacher-expert-settings.md) ajoute les réglages personnels
locaux à ce même mécanisme, sans modifier les promotions enregistrées.

## Conséquences positives

Les affectations, retours arrière et révocations sont indépendants. Une nouvelle
promotion ne remplace pas un profil qui fonctionne tant que la nouvelle méthode n’est
pas validée pour Correction. Une version remplacée reste disponible pour un retour
arrière, contrairement à une version retirée. Le lancement fige les réglages et les
motifs de repli dans l’instantané, dont la version d’archive n’expose aucun jeton.

## Compromis et limites

Seules les adresses locales identifiables sont autorisées avec une méthode du Laboratoire.
Les sondes d’activation ne traitent aucune copie réelle. L’activation d’une méthode
hybride vérifie le protocole décisionnel avec une image artificielle ; le repli génératif
peut ensuite intervenir sur un véritable critère si le modèle s’abstient.
Les profils historiques sans catégorie restent inchangés jusqu’à une décision explicite.
Les annotations, relevés et résultats déjà archivés ne sont pas recalculés.

## Garde-fous et tests

Les tests couvrent les affectations indépendantes, les réglages effectifs, le routage
mixte, la révocation, la migration idempotente et la conservation des instantanés.
Les parcours navigateur vérifient l’activation depuis le Radar, le Standard et la
sélection explicite de versions historiques.

## Références

- [Publication depuis le Radar](0013-radar-promotion.md)
- [Mode opératoire](../experiments/laboratoire-validation.md)
