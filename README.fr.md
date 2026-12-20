<p align="center">
  <img src="docs/demo/cover.fr.png" alt="Relais. Fermez l’onglet. Gardez le terminal. Quatre outils, un seul historique local." width="100%">
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="docs/setup.fr.md">Configuration</a> ·
  <a href="SECURITY.md">Sécurité</a> ·
  <a href="README.md">English</a>
</p>

**Relais réunit Codex, Claude Code, Antigravity et OpenCode dans une seule fenêtre du navigateur, sous Linux.** Retrouvez un échange, reprenez le fil et passez du texte au terminal en un clic.

Vous gardez les outils que vous utilisez déjà. Relais tourne sur votre machine, sans compte supplémentaire, sans serveur distant à installer et sans extension de navigateur.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/inbox.png">
  <img src="docs/demo/flow.gif" width="100%" alt="Ouverture d’un fil, passage au terminal, préparation d’un relais et fermeture de l’onglet avec trois terminaux toujours actifs.">
</picture>

*Démo de 14 secondes sur l’interface anglaise. Les outils, les échanges et les données de compte sont simulés. [Voir les captures](#captures)*

## Au quotidien

- **Retrouver un échange.** Tapez le nom du projet dans `Ctrl+K`. L’icône du fil indique avec quel outil vous aviez commencé
- **Lire et répondre.** Sélectionnez une phrase, copiez un bloc de code ou collez une capture. Si une question exige le clavier du terminal, ouvrez-le directement, y compris pour `Maj + flèche gauche` dans Codex
- **Faire de la place.** Un clic sur la molette ferme l’onglet. Le terminal reste accessible dans le volet gauche. Son arrêt demande une confirmation distincte
- **Passer le relais.** Préparez un brouillon à partir des derniers échanges. Relisez-le avant de l’envoyer à un autre outil. Le fil d’origine reste disponible
- **Suivre les usages.** Consultez à la demande les quotas disponibles, les estimations locales d’OpenCode et, en option, les coûts du compte Baseten

## Installation

Il faut une session graphique Linux classique, Git, Node.js 22.13 ou supérieur et npm. Installez au moins un des quatre outils en ligne de commande et connectez-vous à celui-ci avant de commencer.

```sh
git clone https://github.com/DimitriBouriez/relais.git
cd relais
npm ci
npm start
```

Votre navigateur s’ouvre et s’appaire localement. **Laissez le serveur tourner.** Relancez `npm start` depuis le même dossier pour rouvrir ou déverrouiller Relais. Vous pouvez fermer le navigateur. Les terminaux restent actifs jusqu’à leur arrêt ou à celui du serveur.

L’interface suit la langue du navigateur, français ou anglais. Le [guide de configuration](docs/setup.fr.md) détaille les prérequis, les historiques, les droits et les options.

## Où vont les données ?

Relais écoute sur `127.0.0.1` et relit les historiques des outils compatibles. Il enregistre à part les épingles, les titres personnalisés et les liens entre les fils. Il n’y a pas de synchronisation hébergée par Relais. Les outils conservent leurs comptes, leurs connexions réseau et leurs permissions. La consultation des usages peut interroger les fournisseurs.

**Un navigateur déverrouillé donne accès aux terminaux.** Travaillez dans des dossiers de confiance et gardez le service en local. Consultez les [précautions de sécurité](SECURITY.md).

## Captures

| [Historique commun](docs/demo/inbox.png) | [Fil HTML](docs/demo/chat.png) |
| --- | --- |
| [![Historique](docs/demo/inbox.png)](docs/demo/inbox.png) | [![Échanges et code](docs/demo/chat.png)](docs/demo/chat.png) |
| [Terminal interactif](docs/demo/terminal.png) | [Passage de relais](docs/demo/handoff.png) |
| [![Terminal](docs/demo/terminal.png)](docs/demo/terminal.png) | [![Brouillon modifiable](docs/demo/handoff.png)](docs/demo/handoff.png) |
| [Usages](docs/demo/usage.png) | [Thème sombre](docs/demo/dark.png) |
| [![Usages fictifs](docs/demo/usage.png)](docs/demo/usage.png) | [![Thème sombre](docs/demo/dark.png)](docs/demo/dark.png) |

## Limites

Relais est un jeune projet pour les postes Linux. Il reprend les fils enregistrés compatibles et retrouve les terminaux qu’il a lancés. Il ne prend pas le contrôle d’un terminal déjà ouvert ailleurs. Les formats d’historique évoluent. Certains messages peuvent arriver en décalé dans le fil ou n’apparaître que dans le terminal. Le bouton **Terminal** donne accès à l’écran interactif complet.

[Contribuer](CONTRIBUTING.md) · [Licence MIT](LICENSE)

Relais est un projet indépendant. Les noms des outils identifient les intégrations. Les marques appartiennent à leurs propriétaires respectifs.
