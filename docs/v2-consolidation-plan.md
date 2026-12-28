# Hotel Soonré — plan de consolidation V2

## Statut

- Branche de travail : `goal/hotel-soonre-v2-hardening`
- Branche de référence : `main`
- Audit initial : lecture seule
- Production : aucune modification autorisée ou effectuée
- Base Supabase de production : aucune migration, écriture ou modification de configuration effectuée

## Objectif

Consolider l'application existante sans régression et préparer les évolutions prioritaires identifiées lors de l'audit.

## Constat vérifié

1. Le dépôt contient déjà les modules opérationnels de réservation, chambres, clients, facturation, caisse, dépenses, restauration, stocks, personnel, paie, comptabilité, rapports, messagerie, ménage, sécurité des comptes et fiabilité.
2. La caisse possède une ouverture, une fermeture, un comptage et un rapport de session. Il ne faut donc pas remplacer cette fonction : il faut étudier l'ajout d'une clôture journalière hôtelière consolidée.
3. Les rôles sont actuellement codés en dur dans les profils et dans plusieurs politiques RLS. L'interface de rôles personnalisables ne peut pas être considérée comme complète sans autorisation serveur fondée sur des permissions.
4. Le dépôt ne révèle pas de parcours public complet de réservation en ligne. La réservation publique doit être ajoutée comme un parcours séparé et sécurisé, relié aux disponibilités internes.
5. Des sauvegardes quotidiennes existent. Les métadonnées observées ne montrent aucune restauration testée ; il faut valider une restauration sur une copie isolée, sans toucher à la production.
6. Les contrôles Supabase ont signalé des optimisations d'index et des avertissements de politiques à examiner individuellement. Aucun avertissement ne doit être corrigé à l'aveugle.
7. Le site Render est en ligne. Aucun déploiement de production ne fait partie de cette branche.

## Lots de travail

### Lot 0 — Protection et référence
- Conserver `main` inchangée.
- Travailler exclusivement sur cette branche.
- Exécuter et documenter les tests existants avant les modifications fonctionnelles.
- Ne jamais utiliser les données réelles de production pour les tests destructifs.

### Lot 1 — Rôles et permissions
- Définir un modèle de rôles par hôtel, permissions atomiques et affectations utilisateur.
- Réserver la création/modification des rôles au Super Administrateur.
- Faire appliquer les permissions côté serveur via RLS et fonctions SQL minimales, avec privilèges strictement limités.
- Ne pas faire confiance aux métadonnées modifiables par l'utilisateur dans le JWT.
- Prévoir une transition des rôles existants et un plan de retour arrière.
- Tester l'isolation inter-hôtels, les accès refusés, les escalades de privilèges et la révocation.

### Lot 2 — Sauvegardes et reprise
- Identifier la procédure réelle de restauration.
- Restaurer une sauvegarde sur un environnement isolé.
- Vérifier intégrité, relations, pièces jointes et données restaurées.
- Documenter RPO/RTO et la procédure de reprise.
- Ne pas restaurer ni écraser la production.

### Lot 3 — Réservation publique et espace client
- Définir un parcours public distinct de l'administration.
- Exposer uniquement les informations publiques nécessaires sur chambres, tarifs et disponibilités.
- Recalculer et verrouiller les disponibilités côté serveur pour empêcher les doubles réservations concurrentes.
- Prévoir confirmation, annulation, règles de modification, protection anti-abus et journalisation.
- Ne jamais exposer de clés Supabase privilégiées dans le navigateur.

### Lot 4 — Clôture journalière (Night Audit)
- Conserver la clôture de caisse existante.
- Ajouter une synthèse journalière des nuitées, arrivées/départs, factures, paiements, recettes, dépenses et écarts.
- Détecter les opérations manquantes ou incohérentes.
- Produire un rapport daté, traçable et non destructif.
- Définir explicitement les règles de fuseau horaire et de changement de journée.

### Lot 5 — Hygiène et performance
- Examiner chaque avertissement Supabase et chaque index manquant.
- N'ajouter que les index justifiés par des requêtes réelles.
- Vérifier les politiques RLS redondantes sans élargir les accès.
- Renforcer l'authentification et documenter les effets sur les comptes existants.

## Critères de validation

- Tous les tests existants passent avant et après les changements.
- Tests de permissions positifs et négatifs pour chaque rôle.
- Tests d'isolation inter-hôtels.
- Tests de concurrence sur la réservation.
- Tests de clôture avec espèces, mobile money, carte, remboursements, impayés et écarts.
- Restauration validée sur environnement isolé.
- Aucune clé secrète dans le code client ou les journaux.
- Aucune migration exécutée sur la production dans le cadre de cette branche.
- Aucun déploiement de production sans validation explicite après revue.

## Limites d'autorisation

Cette branche autorise le travail de développement et les tests isolés. Elle n'autorise pas :
- les modifications de la base Supabase de production ;
- les changements de comptes ou de mots de passe réels ;
- les suppressions ou restaurations de données réelles ;
- le déploiement ou la fusion dans `main` ;
- l'activation de paiements ou de réservations publiques en production.

Toute migration doit être testée sur un projet Supabase de test avant d'être proposée. Toute mise en production fera l'objet d'une revue finale distincte.
