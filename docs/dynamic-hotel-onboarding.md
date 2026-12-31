# Configuration dynamique des hôtels — Hotel Soonré V2

## Décision produit

Hotel Soonré est une plateforme multi-établissements configurable. Le logiciel ne doit pas imposer une structure unique : chaque hôtel décrit son organisation et les espaces fonctionnels sont activés à partir de cette configuration.

Le questionnaire est un assistant adaptatif : une réponse ouvre uniquement les sous-questions qui la concernent. Il ne doit jamais afficher d'avance un long formulaire fixe. Les quantités et catalogues sont demandés avant les détails, puis les formulaires sont générés à partir des réponses.

## Parcours propriétaire visé

1. Le propriétaire crée son compte et vérifie son adresse e-mail.
2. Il démarre l'assistant de configuration. Le brouillon est sauvegardé automatiquement.
3. Il renseigne l'identité de l'hôtel.
4. Il décrit la structure des bâtiments et la répartition des chambres.
5. Il définit les types de chambres, leurs quantités, capacités et tarifs.
6. Il indique les installations présentes; chaque réponse positive déclenche un sous-parcours propre à l'installation.
7. Il sélectionne les équipes et départements réellement présents.
8. Il définit les premières règles d'exploitation : horaires, paiements, acompte et annulation.
9. Le serveur valide et crée atomiquement l'hôtel, son profil propriétaire et sa configuration initiale.
10. Le propriétaire arrive sur un tableau de bord construit à partir des capacités activées.

## Logique adaptative obligatoire

### Bâtiments et chambres

- Demander d'abord si l'hôtel possède un seul bâtiment ou plusieurs.
- Si plusieurs : demander le nombre exact de bâtiments, puis afficher une fiche par bâtiment.
- Pour chaque bâtiment : demander son nom (ou proposer un nom temporaire), son nombre d'étages et le nombre total de chambres.
- Ne pas demander les numéros individuels des chambres pendant l'inscription. La numérotation et l'affectation détaillée pourront être configurées plus tard dans la gestion des chambres.
- Vérifier que la somme des chambres réparties par type correspond au total annoncé pour chaque bâtiment. Si la répartition n'est pas encore connue, permettre de la compléter plus tard plutôt que bloquer sans explication.

### Types de chambres et tarifs

- Demander si l'hôtel propose un seul type de chambre ou plusieurs.
- Si plusieurs : demander combien de types, puis permettre au propriétaire de créer/nommer chaque type librement (ex. Standard, Supérieure, Suite, Familiale, VIP).
- Pour chaque type : demander la capacité maximale, les équipements ou caractéristiques utiles, le nombre de chambres de ce type et le tarif par nuit.
- Permettre de répartir les quantités par bâtiment lorsque l'hôtel en possède plusieurs.
- Les tarifs doivent être saisis par type de chambre; demander ensuite, si nécessaire, si le prix varie selon la saison, le jour, le nombre de personnes ou la formule.
- Ne jamais imposer une liste fermée de catégories : proposer des exemples tout en laissant le propriétaire saisir ses propres types.
- Vérifier les cohérences entre le nombre total de chambres, les quantités par type et les quantités par bâtiment.

### Installations et espaces

Pour chaque installation, demander d'abord si elle existe. Si la réponse est non, passer à la suivante. Si oui, demander combien il y en a, puis créer une fiche par unité.

Exemples de sous-parcours :
- Salles de conférence : nombre de salles, nom de chaque salle, capacité, configurations possibles (théâtre, classe, réunion), équipements, disponibilité et tarif de location si payant.
- Restaurants : nombre de restaurants, nom, horaires, capacité ou nombre de tables, service en chambre, modes de facturation.
- Bars : nombre, nom, horaires et capacité.
- Piscines : nombre, nom, horaires, accès réservé aux clients ou payant, règles principales.
- Parkings : nombre de zones, capacité approximative et accès.
- Salles de sport, spas, blanchisseries, espaces événementiels et transports : quantité, nom, caractéristiques utiles, horaires et tarification si applicable.

Ne pas afficher les sous-questions d'un service non sélectionné. Autoriser « Je ne sais pas encore » ou « Configurer plus tard » pour les détails non indispensables.

## Modèle de configuration V1

- `hotel` : identité, coordonnées, devise et fuseau horaire.
- `buildings[]` : bâtiments nommés, étages et nombre de chambres.
- `roomTypes[]` : types personnalisés, capacités, quantités, caractéristiques et tarifs.
- `facilities[]` : installations activées, chacune avec quantité et fiches détaillées.
- `departments[]` : équipes existantes.
- `operations` : règles de séjour et moyens de paiement.
- `onboarding` : état du questionnaire et horodatage.

Le modèle est versionné (`schemaVersion`) afin de permettre des évolutions et migrations ultérieures.

## Principes d'expérience utilisateur

- Une question principale à la fois, avec une progression claire et un récapitulatif modifiable.
- Les sous-questions apparaissent immédiatement après la réponse qui les déclenche.
- Les fiches répétées sont générées selon le nombre saisi (ex. trois bâtiments = trois fiches bâtiment).
- Préremplir des exemples, jamais des données supposées; laisser le propriétaire modifier les noms et valeurs.
- Sauvegarder le brouillon et permettre de revenir en arrière sans perdre les réponses.
- Séparer la configuration essentielle au démarrage des réglages avancés facultatifs.
- Autoriser la finalisation avec des éléments facultatifs à compléter plus tard.
- Afficher un résumé final des bâtiments, chambres, types, tarifs et installations avant validation.

## Règles de sécurité et de cohérence

- La configuration est rattachée à un `hotel_id`; aucune donnée d'un hôtel ne doit être accessible à un autre.
- Le navigateur ne décide jamais du rôle propriétaire ni du `hotel_id` autorisé. Le serveur rattache le compte authentifié à l'hôtel.
- La création du compte, de l'hôtel, du profil propriétaire et de la configuration doit être atomique côté serveur.
- Les autorisations reposent sur l'identité authentifiée et des données serveur, jamais sur `user_metadata` modifiable.
- Les tableaux de bord et menus ne sont qu'une adaptation d'interface : les contrôles d'accès restent appliqués par RLS côté base.
- Les capacités désactivées ne doivent pas supprimer les données historiques si un hôtel désactive temporairement un service.
- Les modifications ultérieures sont journalisées et validées; les suppressions de bâtiments/chambres liés à des opérations historiques doivent être bloquées ou archivées.

## État de la livraison dans cette branche

### Livré
- Prototype responsive de questionnaire en cinq étapes.
- Questions conditionnelles pour les installations.
- Ajout/suppression de bâtiments et de chambres, totaux automatiques.
- Brouillon local et reprise dans le même navigateur.
- Normalisation et validation du modèle versionné.
- Export JSON de démonstration.
- Test automatisé du modèle ajouté à la suite CI.

### Non livré / bloquant avant intégration réelle
- Inscription Supabase du propriétaire et vérification e-mail.
- Création atomique serveur de l'hôtel, du profil et de la configuration.
- Tables et politiques RLS de configuration.
- Adaptation réelle des menus et modules de l'application selon les capacités.
- Éditeur de configuration dans les paramètres.
- Tests d'isolation multi-hôtels et tests end-to-end.

Le projet Supabase de test « Hotel Soonre V2 » est actuellement inactif. Aucune migration n'a été exécutée sur la production. Il faut rétablir un environnement de test avant toute migration ou intégration d'authentification. La page de démonstration ne doit pas être présentée comme un parcours d'inscription fonctionnel tant que ces éléments ne sont pas terminés.
