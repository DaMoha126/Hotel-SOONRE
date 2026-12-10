# Hotel Soonré — Sauvegardes et restauration

## Format des exports JSON

Les exports utilisent le format `hotel-soonre-business-backup`, version 2. Chaque fichier contient l'identifiant et le nom de l'hôtel, la date d'export et le snapshot métier. Les utilisateurs, profils et mots de passe ne sont pas exportés. Les sauvegardes contiennent toutefois des données personnelles, notamment les numéros de CNIB et de passeport : elles doivent être conservées dans un emplacement sécurisé.

L'import vérifie le format, la version, la date, la structure complète du snapshot et l'identifiant de l'hôtel actif. Les anciens fichiers sans identité d'hôtel sont refusés : leur provenance ne peut pas être vérifiée et les accepter permettrait de mélanger les données de deux établissements.

Avant un import, l'application conserve le snapshot courant dans le stockage local et télécharge également une copie JSON préalable. Un import est bloqué tant qu'une synchronisation ou une récupération locale est en attente.

## Sauvegardes serveur

La migration `supabase/migrations/20261210001500_secure_hotel_backup_restore.sql` ajoute trois RPC :

- `list_hotel_backups(p_hotel)` : liste les sauvegardes sans exposer leur contenu.
- `preview_hotel_backup(p_hotel, p_backup_id)` : vérifie l'empreinte et retourne les volumes par collection.
- `restore_hotel_backup(p_hotel, p_backup_id)` : crée une sauvegarde `pre_restore`, vérifie l'intégrité et l'appartenance de chaque ligne à l'hôtel, puis restaure les tables dans l'ordre des dépendances.

La restauration est exécutée dans une transaction. En cas d'erreur pendant le remplacement, le sous-bloc est annulé et la sauvegarde préalable reste disponible. Les curseurs de lecture des messages sont remis à zéro, car l'historique restauré peut être plus ancien que celui consulté avant la restauration. L'accès est contrôlé par `private.check_backup_access`; les fonctions sont réservées aux utilisateurs authentifiés autorisés de l'hôtel.

## Vérifications SQL en lecture seule — 10 décembre 2026

Le schéma réel du projet Supabase a été comparé à la migration sans exécuter de DDL ni modifier de données :

- Les tables et colonnes ciblées existent, y compris `private.hotel_financial_operations`.
- Les clés étrangères entre les collections restaurées ont été recensées ; l'ordre de suppression/insertion correspond aux relations observées.
- Les 35 sauvegardes existantes ont une empreinte valide et un snapshot non nul.
- Les snapshots inspectés ne présentent pas de références orphelines entre réservations, chambres, clients et factures ; les références de profils d'auteurs de messages et d'utilisateurs clients existent.
- Les chambres associées à un séjour `checkin` sont temporairement mises à jour deux fois par les déclencheurs de ménage ; la migration compense les deux incréments automatiques de `version` pour conserver la version sauvegardée après restauration.
- La table `hotel_messages` utilise une séquence identity partagée. Comme la restauration réinsère les identifiants historiques explicitement, la migration avance maintenant cette séquence au-delà du plus grand identifiant encore présent, tous hôtels confondus, afin d'éviter un conflit au prochain message.
- Les 7 sauvegardes de l'Hôtel Soonré ne contiennent aucune réservation en statut `checkin`.
- **Cas check-in traité dans la migration de la branche :** les sauvegardes des hôtels de test Baobab, Karité et Savane contiennent chacune une réservation en statut `checkin`, avec une chambre dont l'état ménage n'est pas `propre`. Le déclencheur `guard_booking_housekeeping` interdit la suppression directe d'un séjour en cours et exige une chambre propre lors de la réinsertion. La migration a été corrigée pour passer temporairement ces séjours à `terminee` dans la sous-transaction de restauration, préparer uniquement les chambres concernées en état libre/propre, réinsérer les réservations, puis rétablir le statut et l'état ménage sauvegardés. Si une étape échoue, le sous-bloc est annulé intégralement. Cette correction est vérifiée statiquement uniquement ; elle doit encore être exécutée sur une base isolée avant tout déploiement.

Ces contrôles sont des inspections de schéma et de données en lecture seule, pas une exécution de la migration ni un test de restauration. Aucun test SQL runtime n'a été effectué.

## Test PostgreSQL isolé dans GitHub Actions

Le workflow démarre maintenant un PostgreSQL 17 éphémère, sans connexion à Supabase et sans secret de production. Il construit un schéma synthétique dans `tests/sql-fixtures/backup-restore-schema.sql`, applique la migration de restauration de la branche, puis exécute `tests/sql-fixtures/backup-restore.integration.sql`.

Les scénarios exercés sont :

- liste et aperçu d'une sauvegarde ;
- restauration de données fictives ;
- restauration d'un séjour historique `checkin` avec chambre sale, en vérifiant le statut, l'état ménage et la valeur `version` ;
- conservation des messages d'un autre hôtel ;
- remise à zéro du curseur de lecture des messages ;
- avancement de la séquence identity des messages ;
- échec forcé pendant l'insertion, vérification du rollback et conservation de la sauvegarde `pre_restore`.

**Limite importante :** ce fixture reproduit uniquement les tables, types et déclencheurs nécessaires à ces scénarios. Il n'est pas un clone du schéma complet de Supabase, ni des politiques RLS, de toutes les contraintes, fonctions ou déclencheurs de production. Un succès GitHub valide le comportement SQL dans ce modèle synthétique, pas la compatibilité complète avec la base réelle. Aucun accès réseau à Supabase n'est configuré dans ce workflow.

## État du déploiement

Cette migration est **uniquement préparée dans la branche de test**. Elle n'a pas été appliquée au projet Supabase de production. Tant qu'elle n'est pas installée, le catalogue des sauvegardes serveur affiche un message d'indisponibilité et aucune restauration serveur ne peut être lancée depuis l'interface.

Les tests GitHub Actions vérifient le format JSON, les garde-fous de l'interface et les invariants statiques. Le 10 décembre 2026, le workflow PostgreSQL isolé a également appliqué la migration et exécuté avec succès les scénarios d'intégration synthétiques (run PR #22 : https://github.com/DaMoha126/Hotel-SOONRE/actions/runs/48487399528). Cette réussite valide les chemins testés dans le fixture, mais ne remplace pas une validation contre le schéma complet de Supabase ni des tests authentifiés/RLS sur une base de préproduction. Ne pas appliquer en production avant ces validations complémentaires et l'accord explicite du propriétaire du projet.


## Fidélité du fixture PostgreSQL — comparaison au schéma Supabase (10 décembre 2026)

Le fixture a été enrichi à partir des métadonnées PostgreSQL lues en lecture seule sur le projet Supabase. Il reproduit maintenant, pour les 16 tables métier utilisées par la restauration :

- l'ordre réel des colonnes, leurs types PostgreSQL, les colonnes obligatoires et les valeurs par défaut ;
- les colonnes personnelles du client (piece, num_piece) sans utiliser de vraies valeurs ;
- la structure complète de hotel_messages, notamment son identité GENERATED ALWAYS, ses colonnes auteur/client et sa contrainte unique par hôtel/client ;
- les clés primaires, les clés étrangères inter-tables, les contraintes CHECK métier et la contrainte d'exclusion GiST des réservations ;
- les tables de référence minimales hotels, profiles et auth.users, ainsi que les extensions PostgreSQL requises par les contraintes reproduites.

Les données du fixture sont entièrement fictives. Aucun enregistrement de client, réservation, message ou document financier de production n'a été copié.

### Limites qui restent

Ce fixture n'est toujours pas un clone complet de Supabase :

- les politiques RLS et le contexte réel auth.uid() ne sont pas reproduits ; la fonction private.check_backup_access est remplacée par un contrôle synthétique d'hôtel autorisé ;
- les fonctions et déclencheurs de production ne sont pas tous copiés. Les déclencheurs de version de chambre, de départ et de garde ménage/check-in sont des substituts ciblés pour les scénarios de restauration ;
- les déclencheurs d'audit, de protection financière, d'autorisation de caisse et de liaison inter-hôtels restent non simulés ;
- les permissions réelles des rôles Supabase, les Edge Functions et le flux authentifié ne sont pas testés.

Le succès du workflow vérifiera donc une migration exécutée sur des tables beaucoup plus proches du schéma réel, avec les contraintes relationnelles et les scénarios sensibles de restauration. Il ne constituera toujours pas une preuve de compatibilité complète avec la production. Aucune migration ni écriture n'a été exécutée sur Supabase.


### Références vers les comptes non sauvegardés

La comparaison du schéma a également mis en évidence deux clés étrangères sortant du snapshot métier : clients.auth_user_id vers auth.users et hotel_messages.auteur_id vers profiles. Les comptes et profils ne font volontairement pas partie des sauvegardes. La restauration neutralise donc ces deux références lorsqu'un compte ou profil lié a été supprimé depuis la sauvegarde : le client et l'historique du message sont conservés, mais le lien vers le compte absent devient NULL. Le fixture vérifie maintenant ces deux cas après suppression fictive des comptes liés. Cela évite qu'une sauvegarde historique devienne irrécupérable simplement parce qu'un compte a été supprimé entre-temps.


## Déclencheurs d'audit et contrôle inter-hôtels

L'inspection en lecture seule du schéma Supabase a confirmé que les tables métier restaurées déclenchent un journal d'audit `public.audit_events` via `private.record_change()`. La restauration conserve ces déclencheurs : les suppressions et réinsertions sont journalisées, et si la restauration échoue, les événements écrits dans la sous-transaction sont annulés avec les changements métier. Les événements d'audit ne sont pas remplacés par la sauvegarde ancienne : l'historique des opérations de restauration reste append-only.

Le fixture reproduit maintenant la table d'audit, la fonction de journalisation et les déclencheurs présents sur les tables concernées. Les tests vérifient que la restauration écrit des événements INSERT/DELETE, qu'un échec n'en laisse aucun partiel, et qu'une réservation ne peut pas référencer une chambre appartenant à un autre hôtel même si la clé étrangère simple existe.

Les déclencheurs de protection financière sur les factures et commandes valident aussi que les métadonnées restent des objets JSON. Les règles qui dépendent du rôle `authenticated` ne sont pas simulées comme une vraie session Supabase : la restauration est exécutée dans un contexte synthétique privilégié, comme le chemin SECURITY DEFINER en production. Les tests n'attestent donc pas les permissions des rôles réels.

Attention : les événements d'audit enregistrent les lignes avant/après en JSON, comme le déclencheur de production. Les champs personnels du client peuvent donc aussi être présents dans le journal d'audit ; celui-ci reste protégé par sa politique de lecture réservée à la direction.


### Matrice d'autorisation simulée

Le fixture reprend maintenant la logique de `private.check_backup_access` : identité présente, rôle autorisé (Super Administrateur, Directeur Général ou Gérant), hôtel courant correspondant, ou privilège super-administrateur, et existence de l'hôtel. Les tests couvrent un gérant limité à son hôtel, le refus du rôle Accueil/Réception, le refus d'une requête sans identité, et l'accès inter-hôtels du super-administrateur. Les fonctions d'identité (`auth.uid()`, `private.mon_role()`, `private.mon_hotel_id()` et `private.is_super_admin()`) lisent des paramètres de session de test ; ce n'est pas une authentification JWT Supabase réelle et cela ne remplace pas un test avec de vrais comptes en préproduction.
