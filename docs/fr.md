# UPnP Presence

Savoir si les appareils UPnP de votre réseau sont allumés : TV, console de jeux, NAS, box multimédia,
ampli, enceinte, imprimante. Gladys demande régulièrement au réseau quels appareils UPnP sont là (une
recherche SSDP) ; un appareil qui répond est allumé, un appareil qui ne répond plus passe à éteint après
un délai. Aucun réglage par appareil, aucune adresse IP à saisir : un appareil est reconnu par son
identifiant UPnP, même quand son adresse change.

Rien d'autre n'est envoyé à vos appareils que cette recherche et la lecture de leur description (nom et
modèle) : aucune commande, aucun réveil. Un appareil en veille profonde cesse simplement de répondre et
passe à éteint.

Testée sur de vrais appareils UPnP (leurs annonces et leurs descriptions), pas encore avec toutes les
marques de TV ou de consoles : retours bienvenus sur le forum de la communauté.

## Ce que vous obtenez

- **Un appareil Gladys par appareil UPnP ajouté**, avec trois fonctionnalités :
  - **Allumé** (détecteur de présence) : allumé / éteint, gardé dans l'historique, utilisable dans les
    conditions de scène ;
  - **Adresse IP** (texte) : l'adresse de la dernière réponse, elle suit les changements DHCP ;
  - **Dernière réponse** (texte) : date et heure locales de la dernière réponse (mise à jour toutes les
    10 minutes tant que l'appareil est allumé, à la minute près quand il s'éteint).
- **Deux déclencheurs de scène** : « Un appareil UPnP s'allume » et « Un appareil UPnP s'éteint ».
- **Une action de scène** « Vérifier un appareil UPnP maintenant », pour agir sur un état frais.
- **Un widget de tableau de bord** « Appareils UPnP » qui liste les appareils allumés.

## Prérequis

- Gladys **5.2.0 ou plus** (le cœur fait la recherche réseau pour l'intégration : celle-ci tourne dans
  un conteneur isolé qui n'atteint pas le multicast SSDP par lui-même).
- Des appareils sur le **même réseau** (même sous-réseau, même VLAN) que la machine de Gladys : le SSDP ne
  traverse pas les routeurs.
- Le pare-feu de la machine de Gladys doit **laisser entrer les réponses SSDP** (UDP, envoyées par les
  appareils vers le port d'où est partie la recherche). Avec `ufw`, par exemple :
  `sudo ufw allow from 192.168.1.0/24 proto udp` (adaptez le réseau). Sans cela, la recherche ne trouve
  rien.
- Des appareils qui parlent UPnP : la plupart des TV connectées (Samsung, LG, Sony, Philips, Android TV),
  consoles de jeux, NAS (Synology, QNAP), box et routeurs, Sonos, amplis Denon/HEOS, Yamaha MusicCast,
  imprimantes réseau, serveurs multimédias (Plex, Jellyfin, Kodi, minidlna).

## Configuration

### Réglages

- **Intervalle de recherche** : fréquence à laquelle Gladys interroge le réseau (de 30 secondes à
  5 minutes, 1 minute par défaut).
- **Éteint après** : durée sans réponse avant qu'un appareil passe à éteint. **Automatique** (par
  défaut) suit la durée de validité que l'appareil annonce dans ses réponses (`CACHE-CONTROL max-age`),
  bornée entre 3 recherches (une seule réponse perdue n'éteint jamais un appareil) et 10 minutes (TV et
  box annoncent 30 minutes, trop lent pour savoir qu'on les a éteintes). Ou un délai fixe de 2, 5, 10 ou
  30 minutes ; un délai fixe ne descend jamais sous deux recherches.
- **Langue des noms et des messages** : langue des noms de fonctionnalités des appareils ajoutés
  désormais (Gladys les garde une fois l'appareil ajouté) et des messages des actions. Français par
  défaut.

### Ajouter un appareil

1. Allumez l'appareil.
2. Ouvrez l'onglet **Découverte** de l'intégration : chaque appareil UPnP qui a répondu y figure, avec
   le nom et le modèle qu'il annonce. Rafraîchissez l'onglet pour relancer une recherche.
3. Ajoutez les appareils à suivre, et renommez-les si vous le souhaitez.

L'action **Rechercher sur le réseau maintenant** de l'écran de configuration liste les appareils qui
répondent, et met à jour l'onglet Découverte.

Un appareil qui offre plusieurs services réseau (un ampli avec un lecteur et un serveur multimédia) est
un seul appareil : l'intégration suit l'_appareil racine_ UPnP.

## Appareils

| Fonctionnalité   | Type                  | Valeurs                |
| ---------------- | --------------------- | ---------------------- |
| Allumé           | Détecteur de présence | 1 = allumé, 0 = éteint |
| Adresse IP       | Texte                 | ex. `192.168.1.20`     |
| Dernière réponse | Texte                 | ex. `2026-12-02 21:47` |

Les états sont envoyés par l'intégration elle-même, à l'intervalle de recherche (les appareils sont
publiés sans interrogation par Gladys). Seuls les changements partent, plus une répétition toutes les
12 heures pour qu'un appareil allumé depuis des jours garde une valeur récente. Juste après un
redémarrage de l'intégration, un appareil qui ne répond pas ne passe à éteint qu'après un délai entier.

## Widget de tableau de bord

**Appareils UPnP** : une ligne par appareil, « Allumé · adresse IP » en vert ou « Éteint · vu date » en
rouge, avec le nom donné dans Gladys. Réglages : les appareils affichés (tous par défaut, 10 au plus) et
l'affichage de l'adresse et de la dernière réponse.

## Déclencheurs de scène

- **Un appareil UPnP s'allume** : un appareil suivi répond de nouveau après avoir été éteint.
- **Un appareil UPnP s'éteint** : un appareil ne répond plus depuis le délai « Éteint après ».

Les deux peuvent se limiter à un appareil. Variables : nom de l'appareil, adresse IP, et les minutes
passées dans l'état précédent (vide juste après un redémarrage). Aucun événement n'est envoyé quand
l'état était inconnu (première recherche après un redémarrage).

## Action de scène

**Vérifier un appareil UPnP maintenant** lance aussitôt une recherche (ou reprend une recherche des
10 dernières secondes) et renvoie, pour un « Continuer seulement si » suivant :

- **Allumé** (1 = oui, 0 = non) : l'état après cette recherche ;
- **A répondu à cette recherche** (1 / 0) : l'appareil a répondu à l'instant (« Allumé » suit le délai « Éteint après » : un appareil qui vient de manquer une recherche compte encore comme allumé) ;
- **Adresse IP** et **Secondes depuis la dernière réponse**.

L'action échoue (en rouge) pour un appareil qui n'est pas un appareil UPnP de l'intégration, et quand
Gladys ne peut pas faire la recherche.

## Exemples de scènes

- Quand la TV s'allume après 18 h, baisser les lumières du salon.
- Quand la console s'éteint, couper sa prise connectée 10 minutes plus tard.
- Avant d'envoyer une notification à la TV, vérifier qu'elle est allumée avec « Vérifier un appareil
  UPnP maintenant ».

## Dépannage

- **L'onglet Découverte reste vide / « Aucun appareil UPnP n'a répondu »** : le pare-feu de la machine de
  Gladys bloque les réponses SSDP (voir Prérequis), ou les appareils sont sur un autre sous-réseau ou
  VLAN. Vérifiez depuis la machine avec `gssdp-discover` ou un outil UPnP.
- **« Gladys ne peut pas rechercher les appareils UPnP »** : Gladys est antérieur à la 5.2.0 ; mettez-le
  à jour.
- **Un appareil clignote éteint / allumé** : il manque des recherches (Wi-Fi chargé, économie d'énergie).
  Choisissez un délai « Éteint après » plus long.
- **Un appareil reste allumé en veille** : beaucoup de TV et de box gardent leur réseau en veille et
  continuent de répondre ; rien ne permet de les distinguer. Préférez une prise connectée qui mesure la
  puissance, ou l'intégration propre à l'appareil.
- **Un appareil reste éteint alors qu'il est allumé** : il ne répond pas aux recherches SSDP (certains
  ne font que s'annoncer) ou son option UPnP / DLNA / « partage d'écran » est désactivée dans ses
  réglages.

## Limites

- Présence veut dire « répond aux recherches UPnP » : un appareil peut être allumé sans UPnP (option
  désactivée) ou répondre en veille.
- Les annonces `ssdp:alive` et `ssdp:byebye` n'atteignent jamais le conteneur isolé : l'extinction se
  voit aux recherches suivantes sans réponse, pas instantanément.
- IPv4 seulement. Ne pilote pas la box UPnP IGD (redirections de ports, trafic) : voir l'intégration
  UPnP IGD.

Sans lien avec l'Open Connectivity Foundation (UPnP Forum) ni avec aucune marque d'appareil.
