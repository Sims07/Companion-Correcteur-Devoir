# ADR-0019 — Plan IA pour remplir le classeur du professeur

## Métadonnées

- Statut : Accepté
- Date : 2026-12-11
- ADR associé : [ADR-0018](0018-voice-notebook-pilot.md)

## Contexte

Un professeur fournit un classeur qui peut contenir un modèle vide ou une liste de classe.
Sélectionner les colonnes et recopier les noms annule une partie du gain recherché.

## Alternatives envisagées

Une grille de correspondance manuelle impose un paramétrage. Donner le fichier
et les notes au modèle lui permettrait de fabriquer directement un classeur,
mais exposerait les lignes d'élèves et risquerait de perdre des formules ou
de modifier la notation.

## Décision

L'import demande au modèle LM Studio de sélectionner un tableau et de relier
les colonnes existantes aux questions. La requête contient des identifiants
techniques, des en-têtes, le barème et des compteurs, pas le fichier ni les
notes. Companion valide le plan, affecte uniquement les notes existantes
aux lignes identifiées et utilise le même adaptateur XLSX pour écrire une copie.
Un modèle sans élèves reçoit de nouvelles lignes. Une feuille entièrement
vide reçoit également les en-têtes du barème. Le mode explicite de mise à jour
permet de remplacer uniquement les notes numériques différentes et d'ajouter
les élèves absents d'une liste simple à une colonne de nom. Le modèle ne décide
jamais d'un remplacement ou d'une identité.

## Conséquences positives

Aucune saisie des correspondances dans le parcours nominal. Le modèle
n'a pas le droit de produire ou de modifier une note.

## Compromis et limites

Une réponse inutilisable, des en-têtes contradictoires ou un modèle
injoignable donnent une erreur récupérable. Dans un classeur déjà renseigné,
un nom non unique n'est pas deviné. Les identifiants, noms scindés, tableaux
structurés ou filtrés ne sont pas étendus. Un tableau sans en-tête identifiable
n'est pas réécrit. Les cellules non ciblées, les formules, les plages fusionnées
et le fichier original sont préservés.

## Garde-fous et tests

Les tests navigateur couvrent l'import, l'appel automatique, l'annulation,
la reprise et le téléchargement sur des classeurs synthétiques. Les tests
d'adaptateur vérifient l'initialisation d'une feuille vide et la préservation
des cellules et feuilles non ciblées.

## Références

- [Guide du carnet vocal](../guides/voice-notebook.md)
