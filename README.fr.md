<p align="center">
  <img src="docs/demo/cover.fr.png" alt="Relais. Fermez l’onglet. Gardez le terminal. Cinq outils, un seul historique local." width="100%">
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="docs/setup.fr.md">Configuration</a> ·
  <a href="SECURITY.md">Sécurité</a> ·
  <a href="README.md">English</a>
</p>

**Relais réunit Codex, Claude Code, Antigravity, OpenCode et DeepSeek Harness (DSH) dans une seule fenêtre.** Cherchez dans les cinq historiques et reprenez chaque échange là où vous l’aviez laissé.

**Gardez votre configuration.** Vous êtes déjà connecté dans le terminal ? Relais utilise le même outil sur votre ordinateur. Avec une connexion locale compatible, vous pouvez discuter sans changer de fournisseur, modifier les réglages de l’agent ou ajouter une clé d’API.

**Pas de compte Relais, de synchronisation hébergée ou de télémétrie.** Vos conversations ne sont jamais envoyées à l’équipe de Relais. Vos agents continuent de communiquer avec leurs fournisseurs habituels. [Où vont les données ?](#stockage-local)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/inbox.png">
  <img src="docs/demo/flow.gif" width="100%" alt="Ouverture d’un fil, passage au terminal, préparation d’un relais et fermeture de l’onglet avec trois terminaux toujours actifs.">
</picture>

*Démo de 14 secondes sur l’interface anglaise. Les outils, les échanges et les données de compte sont simulés. [Voir les captures](#captures)*

## Au quotidien

- **Retrouver un échange.** Tapez le nom du projet dans `Ctrl+K`. L’icône du fil indique avec quel outil vous aviez commencé
- **Lire et répondre.** Sélectionnez une phrase, copiez un bloc de code ou collez une capture. Ouvrez le terminal pour les raccourcis comme `Maj + flèche gauche` dans Codex. Répondez aux demandes d’autorisation de DSH directement dans le fil
- **Faire de la place.** Cliquez sur la croix ou sur la molette pour fermer un onglet. Gardez son terminal ouvert ou fermez les deux. Relais peut mémoriser votre choix
- **Passer le relais.** Préparez un brouillon à partir des derniers échanges. Relisez-le avant de l’envoyer à un autre outil. Le fil d’origine reste disponible
- **Suivre les usages.** Consultez à la demande les quotas disponibles, les jetons du mois pour DSH, les estimations d’OpenCode et, si vous avez activé cette option, les coûts du compte Baseten

## Installation

Il faut une session graphique Linux classique, Git, Node.js 22.13 ou supérieur et npm. Installez au moins un des cinq outils en ligne de commande et connectez-vous à celui-ci avant de commencer.

```sh
git clone https://github.com/DimitriBouriez/relais.git
cd relais
npm ci
npm start
```

Votre navigateur s’ouvre et s’appaire localement. **Laissez le serveur tourner.** Relancez `npm start` depuis le même dossier pour rouvrir ou déverrouiller Relais. Vous pouvez fermer le navigateur. Les terminaux restent actifs jusqu’à leur arrêt ou à celui du serveur.

L’interface suit la langue du navigateur, français ou anglais. Le [guide de configuration](docs/setup.fr.md) détaille les prérequis, les historiques, les droits et les options.

## Stockage local

| Destination | Ce qui s’y passe |
| --- | --- |
| Votre ordinateur | Relais relit les historiques des outils. Les épingles, titres personnalisés, liens entre les fils, journaux de fonctionnement et fichiers temporaires restent en local. Le navigateur conserve ses préférences et son appairage |
| Vos fournisseurs | Chaque outil transmet les messages et pièces jointes selon ses propres réglages. La consultation des usages peut interroger les fournisseurs. Relisez le contexte avant de l’envoyer à un autre outil |
| L’équipe de Relais | Nous n’hébergeons aucune session. L’application ne nous envoie ni conversations, ni identifiants, ni relevés d’usage |

Relais écoute sur `127.0.0.1`. Si vos clés existent uniquement dans des variables du terminal, une connexion locale compatible peut être nécessaire. La facturation facultative du compte Baseten demande une configuration privée distincte. [Détails](docs/setup.fr.md)

**Reprenez un fil sur votre téléphone.** Par défaut, seul le navigateur local peut se connecter. Avec [l’accès privé via Tailscale](docs/setup.fr.md#accès-privé-via-tailscale), associez un téléphone ou un portable depuis le poste Linux et déverrouillez Relais avec une clé d’accès. Le PC doit rester éveillé. Vous pouvez retirer un appareil sans arrêter vos terminaux.

**Un navigateur déverrouillé donne accès aux terminaux.** Un appareil associé peut lire les historiques et piloter les sessions en droits habituels. Gardez Relais hors du réseau public. Consultez les [précautions de sécurité](SECURITY.md).

## Captures

| [Historique commun](docs/demo/inbox.png) | [Fil HTML](docs/demo/chat.png) |
| --- | --- |
| [![Historique](docs/demo/inbox.png)](docs/demo/inbox.png) | [![Échanges et code](docs/demo/chat.png)](docs/demo/chat.png) |
| [Terminal interactif](docs/demo/terminal.png) | [Passage de relais](docs/demo/handoff.png) |
| [![Terminal](docs/demo/terminal.png)](docs/demo/terminal.png) | [![Brouillon modifiable](docs/demo/handoff.png)](docs/demo/handoff.png) |
| [Usages](docs/demo/usage.png) | [Thème sombre](docs/demo/dark.png) |
| [![Usages fictifs](docs/demo/usage.png)](docs/demo/usage.png) | [![Thème sombre](docs/demo/dark.png)](docs/demo/dark.png) |

## Peut-on utiliser Relais sur macOS ou Windows ?

La version actuelle fonctionne sur les postes Linux. L’interface web et la [bibliothèque de terminal](https://github.com/microsoft/node-pty) sont portables. Il reste à adapter et tester le lanceur, les contrôles d’accès locaux et la détection des sessions déjà ouvertes sur macOS et Windows.

## Quels fils peut-on reprendre ?

Relais reprend les fils enregistrés compatibles et retrouve les terminaux qu’il a lancés. Il ne prend pas le contrôle d’un terminal déjà ouvert ailleurs. Les formats d’historique évoluent. Certains messages peuvent arriver en décalé dans le fil ou n’apparaître que dans le terminal. Le bouton **Terminal** donne accès à l’écran interactif. Avec [DeepSeek Harness](docs/setup.fr.md#deepseek-harness), la connexion ACP permet de suivre le travail, de répondre aux demandes d’autorisation et de choisir le modèle dans le fil.

[Contribuer](CONTRIBUTING.md) · [Licence MIT](LICENSE)

Relais est un projet indépendant. Les noms des outils identifient les intégrations. Les marques appartiennent à leurs propriétaires respectifs.
