<picture>
  <source media="(max-width: 640px)" srcset="docs/demo/cover.mobile.fr.png">
  <img src="docs/demo/cover.fr.png" width="100%" alt="Relais. Vos agents de code dans un seul onglet.">
</picture>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#répondre-depuis-son-téléphone">Téléphone</a> ·
  <a href="#stockage-local">Confidentialité</a> ·
  <a href="https://github.com/DimitriBouriez/Relais/releases">Versions</a> ·
  <a href="README.md">English</a>
</p>

**Installez Relais aujourd’hui et reprenez une discussion de la semaine dernière.**

Relais lit les [historiques que vos outils enregistrent déjà](docs/setup.fr.md#stockage-local) sur votre PC Linux. Une seule recherche couvre Codex, CC, Antigravity, OpenCode et DeepSeek Harness (DSH). Un seul outil installé suffit. Vous gardez vos connexions, vos abonnements et vos réglages. Aucun compte Relais à créer, aucun historique à importer.

Avec quel outil aviez-vous travaillé sur les filtres de la boutique ? [Cherchez `filtres`](docs/demo/history-search.fr.png), ouvrez le fil et cliquez sur **Reprendre**. Si le terminal vous pose une question pendant votre absence, vous pouvez répondre avec votre téléphone associé.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/codex-keys.fr.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/codex-still.fr.png">
  <source media="(max-width: 640px)" srcset="docs/demo/codex-phone.fr.gif">
  <img src="docs/demo/codex.fr.gif" width="100%" alt="Le PC Linux signale une question de Codex. Sur le téléphone, choisissez où enregistrer les filtres et validez avec Entrée. Les tests se terminent sur le PC.">
</picture>

*Agent simulé et données fictives. [PC et téléphone, 23 s](docs/demo/codex.fr.gif) · [Téléphone seul, 11 s](docs/demo/codex-phone.fr.gif) · [Image fixe](docs/demo/codex-still.fr.png)*

## Installation

Prévoyez un **PC sous Linux** avec un environnement graphique, Git, Node.js 22.13 ou supérieur et npm. Connectez-vous d’abord à au moins un des outils dans un terminal.

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Le navigateur s’ouvre et s’associe au serveur local. Laissez le serveur tourner. Pour rouvrir ou déverrouiller Relais, relancez `npm start` dans le même dossier. Le [guide d’installation](docs/setup.fr.md#premier-lancement) détaille les outils de compilation, les identifiants du terminal et l’option pour rester connecté sur un PC de confiance.

## Utiliser un fil

- **Retrouver un échange.** Cherchez dans [l’historique commun](docs/demo/inbox.fr.png) par titre, extrait, dossier, outil, modèle ou identifiant. Épinglez les fils auxquels vous revenez souvent
- **Suivre le travail.** Un fil actif s’ouvre dans le [terminal en direct](docs/demo/terminal.fr.png). Cliquez sur **Relire les messages** pour parcourir les [échanges enregistrés](docs/demo/chat.fr.png) puis sur **Retour au direct**. Le terminal continue de tourner pendant la lecture
- **Copier et coller.** Copiez une sélection sans la marge de gauche, ouvrez un lien vers un fichier ou [vérifiez une capture collée](docs/demo/dark.fr.png). Si le texte défile trop vite, figez-le le temps de faire votre sélection
- **Demander un second avis.** [Passer le relais](docs/demo/handoff.fr.png) prépare un brouillon pour un autre outil. Pour [repartir d’un message précis](docs/setup.fr.md#créer-un-fork-à-partir-dun-message), cliquez sur **Nouveau fil** à côté de ce message. Relisez le texte avant l’envoi. Les deux fils peuvent modifier les mêmes fichiers
- **Suivre la consommation.** Consultez les [quotas et les coûts disponibles](docs/demo/usage.fr.png) ou les [détails de la conversation](docs/setup.fr.md#détails-de-la-conversation) pour retrouver son identifiant et ses compteurs de jetons

**Fermer un onglet dans Relais arrête son terminal.** Fermer le navigateur laisse le travail en cours. Arrêter le serveur Relais ferme tous les terminaux qu’il héberge.

## Répondre depuis son téléphone

Gardez le PC Linux allumé et hors veille. [Associez un téléphone ou un portable](docs/setup.fr.md#accès-privé-via-tailscale) avec Tailscale Serve et une clé d’accès. Les [notifications facultatives](docs/setup.fr.md#notifications) peuvent arriver sur le téléphone même si la page est fermée.

Ouvrez **Terminaux actifs** et choisissez le fil marqué **À répondre**. Sur un écran tactile, les flèches et les touches spéciales apparaissent sous le terminal. Dans [l’exemple Codex](docs/demo/codex-keys.fr.png), touchez **Maj + ←** pour lire la question, **↓** pour sélectionner le navigateur puis **Entrée** pour valider.

<details>
<summary><strong>Voir une demande d’autorisation de DeepSeek Harness</strong> (14 secondes)</summary>

DSH affiche son activité et ses demandes d’autorisation directement dans le fil. Vérifiez la commande avant de choisir **Refuser** ou **Autoriser une fois**. Ici, on lance les tests depuis le téléphone puis on demande un test en mode paysage.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/phone-approve.fr.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/flow-still.fr.png">
  <source media="(max-width: 640px)" srcset="docs/demo/phone.fr.gif">
  <img src="docs/demo/flow.fr.gif" width="100%" alt="DSH propose la commande npm run test:checkout. Une autorisation ponctuelle et une nouvelle demande partent du téléphone. Le résultat apparaît sur les deux écrans.">
</picture>

*Agent simulé et données fictives. [PC et téléphone](docs/demo/flow.fr.gif) · [Téléphone seul](docs/demo/phone.fr.gif) · [Image fixe](docs/demo/phone-approve.fr.png)*

</details>

## Stockage local

Relais écoute par défaut sur `127.0.0.1` et construit un index en mémoire. Les épingles, les titres personnalisés, les journaux de fonctionnement et les fichiers temporaires restent sur le PC. Le projet n’héberge aucun service de synchronisation et ne collecte aucune télémétrie.

Vos outils continuent d’envoyer vos demandes et vos pièces jointes à leurs fournisseurs. La consultation des usages peut aussi les contacter. Les [résumés payants facultatifs](docs/setup.fr.md#résumer-le-début-dun-long-fil) transmettent le texte relu à DeepSeek après confirmation. Les alertes passent par le service de notifications du navigateur sans titre ni contenu de conversation.

**Un navigateur déverrouillé donne accès aux terminaux.** Un appareil associé peut lire les historiques et piloter les fils en droits habituels. Les [droits étendus](docs/setup.fr.md#droits-par-appareil) sont désactivés par défaut. Gardez le port local privé. Relais n’a pas fait l’objet d’un audit de sécurité indépendant. Consultez le [modèle de sécurité](SECURITY.md) avant d’associer un appareil.

## Quels fils peut-on reprendre ?

Relais retrouve les terminaux qu’il a lancés et reprend les fils enregistrés si l’outil installé le permet. Fermez d’abord tout autre terminal qui utilise le même fil. Relais ne peut pas prendre la main sur un terminal quelconque. Les historiques peuvent omettre certaines sorties du direct. [DSH](docs/setup.fr.md#deepseek-harness) utilise sa propre connexion ACP pour afficher son activité.

Le serveur nécessite actuellement Linux. Un navigateur sous macOS, sous Windows ou sur un téléphone peut piloter ce PC via l’accès privé. L’interface existe en français et en anglais.

[Installation et mises à jour](docs/setup.fr.md) · [Contribuer](CONTRIBUTING.md) · [Licence MIT](LICENSE)

Relais est un projet indépendant. Les noms des outils indiquent les intégrations disponibles. Les marques appartiennent à leurs propriétaires respectifs.
