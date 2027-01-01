# Hotel Soonré — sauvegarde de référence du 1er janvier 2027

## Code actif
- Dépôt : `DaMoha126/Hotel-SOONRE`
- Branche active au moment de la sauvegarde : `main`
- Commit déployé : `63036d71ef8d495ad5692a801b82f642722870c6`
- Branche de sauvegarde : `backup/production-2027-01-01`

## Hébergement actif
- Fournisseur : Render Static Site
- Service : `hotel-soonre`
- Service ID : `srv-dcnc5huc6qcc73cuc5bg`
- URL : https://hotel-soonre.onrender.com
- Déploiement actif : `dep-dcnc5i6c6qcc73cuc61g`
- Commit du déploiement : `63036d71ef8d495ad5692a801b82f642722870c6`
- Déploiement automatique : activé sur `main`

## Sauvegardes de données métier
Projet Supabase : `gjgknrkwvjmkemcetngc`

- Snapshot global des tables `public` et métadonnées de structure : `410391ef-a9ba-427f-b52e-16530d3feb27`
- Belle-ville (`15f2137d-abed-4aed-a5df-d357c1b0b7b2`) : `b1888d84-4033-46fb-8b1f-c921fabd535a`
- Hôtel Soonré (`a1293542-fb0d-472f-aced-d687b7884ad8`) : `f46253ae-9a4b-4dd0-afbf-9d4a7dedcdef`
- TEST — Hôtel Baobab (`e6e6103c-5904-40b9-a563-65a8cd04da3b`) : `e1db0e31-17df-49a6-a992-1246e1c3cd7d`
- TEST — Hôtel Karité (`8f521d6c-d046-4eef-b698-8792ce5b161b`) : `07710346-42a5-4014-9258-e81ab6deb979`
- TEST — Hôtel Savane (`f2302de4-db71-4e30-b01e-b31c6df6b947`) : `a38809c4-422d-432f-8a21-8f37aa672704`

## Limites connues
Ces snapshots conservent les données métier des hôtels et les lignes des tables publiques. Le snapshot global inclut aussi les métadonnées de colonnes, contraintes, politiques RLS, index et fonctions publiques. Ils ne constituent pas un export complet de `auth.users`, des objets Storage ni des paramètres internes de l'instance Supabase. Aucune modification destructive ou de compte Auth n'est autorisée sur la seule base de ces snapshots.