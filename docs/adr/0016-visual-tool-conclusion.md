# ADR-0016 — Valider la conclusion visuelle indépendamment des recadrages

## Métadonnées

- Statut : Accepté
- Date : 2026-12-04
- ADR associés : [Moteur](0006-ai-engine.md), [Contexte multimodal](0009-multimodal-context.md), [Batterie de la configuration enregistrée](0015-saved-configuration-radar.md)

## Contexte

Après une demande d’inspection adaptative et deux rejets, le serveur Responses peut terminer un dernier tour sans outil, avec un JSON de correction complet. L’ancien adaptateur levait pourtant une exception si aucun zoom n’avait abouti et si `questionForTeacher` était vide. Ce contrôle intervenait après le décodage du flux, mais avant la normalisation, la validation du barème et la réparation de la réponse. Le fournisseur accompagnait la requête HTTP 200 d’un statut `completed` ; l’échec venait de Companion, qui assimilait l’exception à un incident de connexion. La [PR #667](https://github.com/Sims07/Companion-Correcteur-Devoir/pull/667) rendait le texte lisible sans modifier ce chemin.

Le test de reproduction a échoué de cette manière avant la correction. Ni le thinking, ni la séparation des flux de raisonnement, ni la limite de tokens, ni le partage du contexte ne sont la cause reproduite.

## Décision

Le transport renvoie la réponse finale au chemin de correction habituel, indépendamment du succès du zoom. Il signale les rejets et l’absence de recadrage pendant l’inspection. Le validateur normalise et valide la réponse puis conserve un résultat conforme ; une conclusion de faible confiance sur la seule vue globale reste à vérifier par le professeur et ses points ne sont pas inclus dans la note consolidée. La syntaxe seule n’autorise aucune attribution. Une demande d’inspection toujours présente dans la réponse finale reste hors contrat. Les sorties partielles ou le raisonnement seul ne sont pas des réponses finales.

Le code existant conserve ses réparations locales, sa réparation ciblée et ses limites de relance. La note d’un sous-critère est intégrée une seule fois après acceptation. Les diagnostics enregistrent l’étape d’échec et, pour les corrections visuelles découpées, pourquoi aucune autre tentative n’a été faite. Les exports utilisent des catégories fermées sans ajouter de texte de copie. Une batterie peut conserver des résultats partiels, mais ne les présente pas comme une comparaison complète. Un incident récupéré suivi d’une note validée n’est pas un échec définitif.

## Alternatives envisagées

Imposer une question après tout échec du zoom recrée le défaut. Accepter tout JSON contournerait le barème. Relancer systématiquement renchérit les campagnes.

## Conséquences positives

Une conclusion valide n’entraîne aucun appel supplémentaire. Les résultats récupérés ne sont pas assimilés à des échecs.

## Compromis et limites

La validation automatique ne prouve pas l’exactitude scientifique de l’observation sur la vue globale. Les diagnostics et statistiques historiques ne sont pas réécrits.

## Garde-fous et tests

Responses simulé en streaming : deux appels d’outil rejetés, dernière génération terminée avec thinking faible et résultat de 0,33 point. Variantes : réparation locale, réparation de points hors barème, incertitude et absence de texte final. Le Radar vérifie aussi le rapport après un refus du fournisseur sur une autre copie, avec contexte mère et branches à ×8. En pratique, relancer les campagnes dont les traces montrent un échec après une conclusion complète sans outil, à configuration et corpus identiques.

## Références

- [Guide du Laboratoire](../experiments/laboratoire-validation.md)
