<picture>
  <source media="(max-width: 640px)" srcset="docs/demo/cover.mobile.fr.png">
  <img src="docs/demo/cover.fr.png" width="100%" alt="Relais. Pilotez les terminaux du PC depuis votre téléphone.">
</picture>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="docs/setup.fr.md#accès-privé-via-tailscale">Connecter un téléphone</a> ·
  <a href="SECURITY.md">Sécurité</a> ·
  <a href="README.md">English</a>
</p>

**Relais réunit Codex, Claude Code, Antigravity, OpenCode et DeepSeek Harness (DSH) dans une seule fenêtre.** Cherchez dans les cinq historiques et reprenez chaque échange là où vous l’aviez laissé.

**Vous pouvez vous éloigner du PC sans activer les validations automatiques.** Si un agent demande une autorisation, ouvrez le fil sur votre téléphone et décidez depuis cet écran. Le terminal continue de tourner sur votre PC Linux.

Relais réutilise vos connexions locales et retrouve les discussions commencées avant son installation. Vous pouvez commencer sans compte Relais, sans synchronisation hébergée et sans nouvelle clé d’API.

## Autoriser une commande depuis son téléphone

Dans le navigateur du téléphone, ouvrez **Terminaux actifs** et repérez le fil marqué **À répondre**. Ici, DeepSeek Harness demande à lancer `npm run test:checkout`. La discussion, la commande et les boutons tiennent sur une seule colonne. Lisez la commande puis touchez **Refuser** ou **Autoriser une fois**.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/phone-approve.fr.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/flow-still.fr.png">
  <source media="(max-width: 640px)" srcset="docs/demo/phone.fr.gif">
  <img src="docs/demo/flow.fr.gif" alt="Le téléphone affiche quatre sessions. Depuis le fil du paiement, on autorise les tests sur Linux. La demande envoyée du téléphone et la réponse apparaissent aussi sur le PC.">
</picture>

*Démo de 16 secondes avec des agents simulés et des données fictives. [Téléphone](docs/demo/phone.fr.gif) · [Les deux écrans](docs/demo/flow.fr.gif) · [Image fixe](docs/demo/phone-approve.fr.png)*

Les tests passent. Vous demandez un essai en mode paysage depuis votre téléphone et la réponse apparaît dans le même fil sur les deux écrans.

Avec [l’accès privé](docs/setup.fr.md#accès-privé-via-tailscale), vous pouvez aussi lancer une session, passer d’un fil à l’autre ou arrêter un terminal depuis le téléphone. Il faut Tailscale, une clé d’accès sur l’appareil associé et un PC éveillé.

Relais laisse ses modes de validation automatique et de droits étendus désactivés par défaut. Si vous les activez, ils restent réservés au PC. Les autorisations propres à vos outils continuent de s’appliquer.

## Demander un second avis à partir d’un message

Vous souhaitez un autre avis sur la première correction ? Touchez **Fork** à côté de cette réponse, avant les résultats des tests. Gardez le même modèle ou choisissez-en un autre, y compris dans un autre outil. Relisez le brouillon, retirez les passages confidentiels et ajoutez votre question. Le brouillon s’arrête au message choisi. Le fil d’origine reste ouvert.

Pour les [longues discussions](docs/setup.fr.md#résumer-le-début-dun-long-fil), Relais peut reprendre un résumé déjà enregistré et les messages suivants. Si le texte reste trop long, il prépare des extraits en local. Vous pouvez aussi relire le début du fil et l’envoyer à DeepSeek Flash pour obtenir un résumé payant. L’envoi du brouillon au nouvel agent se fait séparément.

## Sur le PC

- **Changer de vue.** Copiez du texte ou du code dans le fil et collez des captures. Ouvrez le terminal pour les raccourcis comme `Maj + flèche gauche` dans Codex
- **Fermer un onglet.** Cliquez sur la croix ou appuyez sur la molette. Gardez le terminal ouvert ou fermez les deux. Relais peut mémoriser votre choix
- **Suivre les usages.** Consultez les quotas disponibles, les jetons de DSH et les estimations d’OpenCode. Vous pouvez aussi afficher le [solde DeepSeek et les coûts Baseten](docs/setup.fr.md#usages-et-coûts)

## Installation

Il faut une session graphique Linux classique, Git, Node.js 22.13 ou supérieur et npm. Installez au moins un des cinq outils en ligne de commande et connectez-vous à celui-ci avant de commencer.

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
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
| Vos fournisseurs | Chaque outil transmet les messages et pièces jointes selon ses propres réglages. La consultation des usages peut interroger les fournisseurs. Le résumé facultatif d’un long fil envoie le texte relu à DeepSeek après votre confirmation |
| L’équipe de Relais | Nous n’hébergeons aucune session. L’application ne nous transmet ni conversation ni identifiant ni donnée de télémétrie |

Relais écoute sur `127.0.0.1`. Si vos clés existent uniquement dans des variables du terminal, une connexion locale compatible peut être nécessaire. Le solde DeepSeek et la facturation Baseten utilisent chacun un exécutable privé facultatif. [Détails](docs/setup.fr.md)

Par défaut, seul le navigateur local peut se connecter. Vous pouvez retirer un téléphone ou un portable associé depuis le PC sans arrêter les terminaux.

**Un navigateur déverrouillé donne accès aux terminaux.** Un appareil associé peut lire les historiques et piloter les sessions en droits habituels. Gardez Relais hors du réseau public. Consultez les [précautions de sécurité](SECURITY.md).

## Captures

[Autorisation sur le téléphone](docs/demo/phone-approve.fr.png) · [Aperçu du résumé](docs/demo/summary.fr.png) · [Exemple de solde DeepSeek](docs/demo/deepseek.fr.png)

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
