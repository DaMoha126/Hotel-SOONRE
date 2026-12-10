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

## État du déploiement

Cette migration est **uniquement préparée dans la branche de test**. Elle n'a pas été appliquée au projet Supabase de production. Tant qu'elle n'est pas installée, le catalogue des sauvegardes serveur affiche un message d'indisponibilité et aucune restauration serveur ne peut être lancée depuis l'interface.

Les tests GitHub Actions vérifient le format JSON, les garde-fous de l'interface et des invariants statiques de la migration, y compris le scénario de check-in. Ils ne remplacent pas une exécution de cette migration et un test de restauration sur une base isolée. Ne pas appliquer en production avant une validation SQL runtime complète et l'accord explicite du propriétaire du projet.
