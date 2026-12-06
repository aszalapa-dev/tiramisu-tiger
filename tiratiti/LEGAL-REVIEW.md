# Site vitrine Tiratiti — suivi juridique, mis à jour le 26 novembre 2026

## État

Protections techniques et pages d’information ajoutées. L’identité de l’exploitant, son adresse professionnelle et son contact sont désormais renseignés. La qualité d’assujetti à la TVA est confirmée dans la BCE. Les points opérationnels ci-dessous et la publication de la bonne version restent à vérifier. Ne pas présenter cette livraison comme une certification de conformité générale.

## Informations confirmées le 26 novembre 2026

- Exploitant : Timoty Lazzari, indépendant en personne physique ; nom commercial TIRATITI. Nom, numéro BCE et forme confirmés par les captures et le message de l’utilisateur.
- Adresse professionnelle : Rue de Bruxelles 13, 4130 Esneux, Belgique. L’utilisateur confirme qu’il s’agit bien de l’adresse de la pizzeria, en réponse à la demande portant sur cette adresse.
- BCE : 1035.923.871 ; TVA : BE 1035.923.871. Lecture du registre officiel le 26 novembre 2026 : entité active, personne physique, qualité « Assujettie à la TVA » depuis le 1 avril 2026 ; situation de la base au 25 novembre 2026. Aucun régime TVA particulier ni taux n’est déduit de cette qualité.
- Source BCE : https://kbopub.economie.fgov.be/kbopub/toonondernemingps.html?ondernemingsnummer=1035923871&lang=fr
- E-mail confirmé : info@tiratiti.be. Remplacement de l’ancien contact dans les liens, le formulaire revendeur et les pages légales. Cela ne vérifie pas la délivrabilité de la boîte.
- Le même exploitant est identifié comme responsable du traitement dans confidentialite.html. Le texte public provisoire « en cours de confirmation » et le repère LEGAL-IDENTITY-PENDING ont été retirés.

## Points restant à confirmer ou à appliquer

- Les MX publics indiquent Apple iCloud pour la réception du domaine. Confirmer les redirections éventuelles de info@tiratiti.be, les personnes ayant accès aux messages et les conditions de traitement/transfert applicables. La catégorie « prestataire de messagerie » reste indiquée dans la politique.
- Appliquer la règle proposée de suppression des demandes sans suite après 12 mois suivant le dernier échange, ou corriger le texte avant de l’adopter. Le site statique ne peut pas supprimer les messages dans la boîte mail. Les durées des dossiers contractuels et comptables doivent correspondre aux obligations réellement applicables.
- Vérifier dans le compte Netlify le dépôt, la branche et le dossier effectivement publiés, les journaux activés et leur rétention, ainsi que les accords de sous-traitance / garanties de transfert applicables. Le tableau de bord n’a pas été audité. Les textes ne donnent pas de durée fictive pour ces journaux.
- Pour l’activité alimentaire, confirmer les autorisations et les mentions d’autorité de contrôle requises (AFSCA) avant de déclarer les mentions complètes. Aucun numéro d’agrément n’a été inventé.
- Un téléphone n’a pas été fourni. Le site reste une présentation et une prise de contact, sans conclusion de contrat à distance ni vente en ligne. Réévaluer les mentions si ce périmètre change.

## Périmètre et observations

- Site de présentation sans compte, vente, paiement ni commande en ligne. Conditions d'utilisation simples intégrées dans les mentions ; pas de fausses CGV de vente à distance ni de lien vers l'ancienne plateforme européenne RLL fermée.
- Formulaire revendeur : préparation d'un mailto dans le navigateur. Pas de POST, service de formulaire, journalisation des champs ou enregistrement de leur contenu dans le stockage local. Les champs sont désactivés tant que le gestionnaire JavaScript qui annule l'envoi HTML n'est pas prêt ; cela évite un envoi GET involontaire dans l'URL. Le visiteur décide lui-même d'envoyer le mail depuis sa messagerie.
- Adresses cartographiques : les quatre magasins Carrefour signalés par Tiratiti le 6 décembre 2026 sont affichés, avec les adresses et positions publiées par Carrefour Belgique.
- Aucun outil d'audience ou publicitaire trouvé dans les ressources effectivement publiées. Les anciens fichiers de QA et scene.js (CDN Three.js) ne sont pas dans la chaîne de chargement du site actuel. L'animation et les photos restent locales.
- Google Fonts retiré des deux pages ; Inter Tight et Barlow Condensed servis localement, sous licence SIL OFL. Conserver les licences et vérifier que les droits sur les photos, logos et modèles fournis sont détenus par l'exploitant ; ce changement ne constitue pas un audit de droits d'auteur.

## Consentement, version 2026-11-14.1

- Stockage local `tiratiti.privacy.v1`, décision explicite, version, date et expiration à 180 jours. Aucun identifiant visiteur ajouté pour enregistrer cette décision. Un stockage invalide, expiré ou d'une autre version ne vaut pas accord.
- Bannière avec refus, acceptation et personnalisation au même niveau. Aucune case Mapbox cochée par défaut, aucune acceptation par défilement, aucun mur de cookies. Préférences rouvrables dans tous les pieds de page, dialogue accessible au clavier.
- Sans accord : aucune feuille de style, script, donnée de carte ou préconnexion Mapbox. Service bloqué aussi si privacy.js est absent ou échoue. Après accord : chargement à proximité de la carte, conservant la temporisation de défilement sur mobile.
- Mapbox GL JS 3.32.0 : `performanceMetricsCollection:false`, `collectResourceTiming:false`. Les opérations de comptage/facturation du service ne sont pas contournées. Aucun appel à la géolocalisation et permission géolocalisation désactivée par en-tête.
- Inspection du SDK officiel : clés `mapbox.eventData:…`, `.uuid:…`, `.uuidTimestamp:…`. UUID renouvelé après environ 24 heures lors de son utilisation (`Date.now()-864e5`). Le stockage local n'a pas de TTL natif. Nettoyage ciblé au refus et au prochain passage après expiration ; aucun effacement global des autres données de site.
- Retrait après démarrage du SDK : suppression des clés ciblées puis rechargement de page avec refus enregistré, afin de décharger aussi le logiciel tiers. Vérification supplémentaire avant initialisation pour un retrait survenant pendant le téléchargement. Synchronisation des préférences entre onglets.
- Ne pas prétendre effacer les données déjà reçues par Mapbox ni les stockages d'autres origines ; la politique explique cette limite.
- Conserver cette version des textes et du mécanisme dans Git pour documenter la configuration de consentement. Tout nouveau traceur/service impose une révision de l'inventaire et, si nécessaire, de la version pour redemander l'accord. Aucun backend de journalisation nominative du consentement n'a été ajouté.

## Vérifications

- 173 tests passent, dont refus initial, préférences expirées/invalides, refus en cours de téléchargement, révocation, synchronisation entre onglets, stockage bloqué et sécurité du formulaire.
- Build : 856 fichiers, 110,20 Mo (environ 0,25 Mo ajouté, essentiellement les polices locales).
- Aperçu navigateur : aucun script/stylesheet tiers ni canevas de carte avant accord ; carte prête après accord ; zéro élément tiers/canevas après retrait et rechargement. Aucun message d'erreur observé pendant ce parcours.
- Affichage mobile vérifié à 390 px : pages sans débordement horizontal, dialogue de préférences défilable, formulaire préparant le message localement sans navigation ni envoi.
- Les en-têtes de sécurité sont configurés dans les deux vercel.json. Leur présence sur le domaine publié reste à vérifier après déploiement ; le serveur local ne les simule pas.

## Sources officielles consultées

- SPF Économie, informations obligatoires y compris pour un site sans vente : https://news.economie.fgov.be/203681-informations-obligatoires-sur-le-site-web-de-votre-entreprise/
- SPF Économie, obligations d'information : https://economie.fgov.be/fr/themes/entreprises/guidance/pratiques-commerciales/obligations-dinformation-dans/questions-frequemment-posees
- APD, cookies et autres traceurs : https://www.autoriteprotectiondonnees.be/cookies-et-autres-traceurs
- APD, checklist : https://www.autoriteprotectiondonnees.be/publications/checklist-cookies.pdf
- RGPD, notamment articles 6, 12–22, 28 et chapitre V : https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32016R0679
- APD, plainte : https://www.autoriteprotectiondonnees.be/citoyen/agir/introduire-une-plainte
- Mapbox : https://www.mapbox.com/legal/privacy ; https://www.mapbox.com/legal/dpa ; https://docs.mapbox.com/mapbox-gl-js/api/map/
- SDK inspecté : https://api.mapbox.com/mapbox-gl-js/v3.32.0/mapbox-gl.js
- Vercel : https://vercel.com/legal/privacy-notice ; https://vercel.com/legal/dpa

Document interne non inclus dans public-files.json et non copié vers dist.

## Mise à jour du 26 novembre 2026 — hébergement confirmé

- Le propriétaire précise que le domaine a été acheté chez Hostinger et relié à Netlify, avec déploiement depuis GitHub. Aucun changement de fournisseur ni de formule n’a été effectué.
- Vérification publique : www.tiratiti.be a pour CNAME tiratiti.netlify.app ; la réponse HTTPS porte Server: Netlify et un identifiant de requête Netlify. Netlify remplace donc Vercel dans les pages préparées.
- Source des coordonnées : https://www.netlify.com/privacy/ (mise à jour du 4 novembre 2026). DPA : https://www.netlify.com/pdf/netlify-dpa.pdf (13 novembre 2026).
- Les journaux et conditions réellement appliqués doivent désormais être vérifiés dans le compte Netlify, et non Vercel. Aucun accès au tableau de bord Netlify n’a été obtenu.
- La version publique porte le titre « Tiratiti | Tiramisu italien fait maison – Site officiel ». Elle ne charge pas privacy.js et la route /mentions-legales.html répond 404. Ne pas assimiler un push de ce dépôt à une mise en ligne vérifiée sur ce domaine. Le dépôt, la branche et le dossier de publication reliés dans Netlify restent à identifier.
- La configuration des en-têtes Vercel reste sans effet chez Netlify. Transposer ces en-têtes au bon dossier publié une fois le pipeline identifié.
- Les MX publics du domaine sont mx01.mail.icloud.com et mx02.mail.icloud.com : ils indiquent une réception via Apple iCloud. Cela n’identifie pas à lui seul les redirections éventuelles, les clients utilisés ni la rétention de info@tiratiti.be ; ces éléments restent à confirmer.

## Validation des coordonnées du 26 novembre 2026

- Les 12 contrôles de confidentialité existants passent.
- Build réussi : 856 fichiers, 110,20 Mo. Les 19 fichiers HTML/JS publiables ne contiennent plus l’ancienne adresse de contact ni le bloc provisoire d’identification.
- Aucun changement de service facultatif ni de finalité : la version du choix de cookies reste 2026-11-14.1.

## Proposition de carte simplifiée — 29 novembre 2026

- Première visite sans choix valide : fenêtre native de consentement dès le chargement de la page, avec « Afficher la carte » et « Continuer sans la carte », de présentation identique. Plus de case Mapbox à chercher.
- « Plus tard » et Échap ferment la fenêtre sans consentement ni stockage de décision ; une bannière permet de choisir ensuite. Les pages légales restent lisibles sans fenêtre automatique.
- Les décisions précédentes restent valables, y compris les refus : pas de remise à zéro ni de demande répétée pour pousser à l’acceptation. Version de consentement conservée, puisque les services et les finalités restent identiques ; présentation versionnée par ce commit.
- Le fournisseur, les identifiants locaux, l’adresse IP, les finalités techniques, les transferts possibles et le retrait sont expliqués avant le choix. Les détails restent accessibles sans acceptation.
- Le chargement différé de Mapbox reste bloqué jusqu’à un accord explicite. Aucun nouveau fichier média ni service ajouté.
- Référence revue : https://www.autoriteprotectiondonnees.be/publications/checklist-cookies.pdf
- Validation : 24 tests ciblés réussis (choix et chargement cartographique), build de 615 fichiers / 97,80 Mo. Aperçu vérifié à 390 px : deux boutons de 54 px, aucun débordement horizontal. Aucun script/style Mapbox avant accord ; carte affichée après accord ; aucun script/style/canevas Mapbox après retrait et rechargement. Refus conservé après rechargement.
