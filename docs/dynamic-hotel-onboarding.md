# Configuration dynamique des hôtels — Hotel Soonré V2

## Décision produit

Hotel Soonré est une plateforme multi-établissements configurable. Le logiciel ne doit pas imposer une structure unique : chaque hôtel décrit son organisation et les espaces fonctionnels sont activés à partir de cette configuration.

## Parcours propriétaire visé

1. Le propriétaire crée son compte et vérifie son adresse e-mail.
2. Il démarre l'assistant de configuration. Le brouillon est sauvegardé automatiquement.
3. Il renseigne l'identité de l'hôtel, les bâtiments, les étages et les chambres.
4. Il sélectionne ses installations (restaurant, bar, salles de conférence, piscine, sport, parking, spa, événements, blanchisserie, transport).
5. Il sélectionne les équipes et départements réellement présents.
6. Il définit les premières règles d'exploitation : horaires, paiements, acompte et annulation.
7. Le serveur valide et crée atomiquement l'hôtel, son profil propriétaire et sa configuration initiale.
8. Le propriétaire arrive sur un tableau de bord construit à partir des capacités activées.

## Modèle de configuration V1

- `hotel` : identité, coordonnées, devise et fuseau horaire.
- `buildings[]` : bâtiments nommés, étages et chambres.
- `facilities` : capacités activées, chacune avec métadonnées adaptées.
- `departments[]` : équipes existantes.
- `operations` : règles de séjour et moyens de paiement.
- `onboarding` : état du questionnaire et horodatage.

Le modèle est versionné (`schemaVersion`) afin de permettre des évolutions et migrations ultérieures.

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
