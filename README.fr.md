<picture>
  <source media="(max-width: 640px)" srcset="docs/demo/cover.mobile.fr.png">
  <img src="docs/demo/cover.fr.png" width="100%" alt="Relais. Vos agents tournent sous Linux. Répondez depuis votre téléphone.">
</picture>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="docs/setup.fr.md#accès-privé-via-tailscale">Connecter un téléphone</a> ·
  <a href="#stockage-local">Confidentialité</a> ·
  <a href="README.md">English</a>
</p>

**Reprenez une conversation de la semaine dernière, même si vous installez Relais aujourd’hui.**

Une seule recherche dans votre navigateur couvre les historiques de Codex, Claude Code, Antigravity, OpenCode et DeepSeek Harness (DSH). Relais tourne sur votre PC Linux et réutilise vos connexions et réglages. Un seul outil suffit pour commencer, sans compte Relais ni nouvelle clé d’API.

Vous avez oublié avec quel outil vous aviez travaillé sur les filtres d’une boutique ? [Cherchez `filtres de recherche`](docs/demo/history-search.fr.png), ouvrez le fil Codex et cliquez sur **Reprendre**. Demandez à Codex de garder les filtres à la prochaine visite. Vous pouvez fermer le navigateur pendant qu’il travaille.

## Répondre depuis son téléphone

Laissez Relais en marche et le PC allumé, sans mise en veille. [L’accès privé](docs/setup.fr.md#accès-privé-via-tailscale) est facultatif. Il nécessite Tailscale Serve sur le port HTTPS 443 et une clé d’accès. Vous pouvez répondre sans activer les validations automatiques.

La cloche liste les questions en attente. Activez les [notifications](docs/setup.fr.md#notifications) sur le téléphone pour être prévenu même après avoir fermé la page.

Quand une réponse cite une image ou une vidéo du projet, touchez son nom pour [l’ouvrir dans le fil](docs/setup.fr.md#images-et-vidéos). Depuis votre téléphone ou votre portable, vous pouvez agrandir une capture ou aller directement aux dernières secondes d’une vidéo.

**DSH** affiche les boutons d’autorisation dans le fil. Avec **Codex et les trois autres outils**, utilisez les touches à l’écran pour répondre dans le terminal interactif.

### Codex demande où conserver les filtres

Sur le téléphone, ouvrez **Terminaux actifs** et choisissez le fil marqué **À répondre**. Dans cet exemple, touchez **Maj + ←** pour voir la question, **↓** pour sélectionner le navigateur et **Entrée** pour confirmer. La réponse apparaît sur les deux écrans.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/codex-keys.fr.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/codex-still.fr.png">
  <source media="(max-width: 640px)" srcset="docs/demo/codex-phone.fr.gif">
  <img src="docs/demo/codex.fr.gif" alt="Le même fil Codex sur Linux et sur téléphone. Les touches à l’écran permettent de conserver les filtres dans ce navigateur uniquement.">
</picture>

*16 secondes avec un agent simulé et des données fictives. [Téléphone](docs/demo/codex-phone.fr.gif) · [Les deux écrans](docs/demo/codex.fr.gif) · [Image fixe](docs/demo/codex-keys.fr.png)*

<details>
<summary><strong>DeepSeek Harness demande à lancer les tests du paiement</strong> (démo de 16 secondes)</summary>

Lisez la commande `npm run test:checkout` et touchez **Refuser** ou **Autoriser une fois**. Ces boutons sont propres à DSH. Ici, les tests passent et vous demandez un essai en mode paysage depuis votre téléphone.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/phone-approve.fr.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/flow-still.fr.png">
  <source media="(max-width: 640px)" srcset="docs/demo/phone.fr.gif">
  <img src="docs/demo/flow.fr.gif" alt="Le téléphone affiche quatre sessions. Depuis le fil du paiement, on autorise les tests sur Linux. La demande envoyée du téléphone et la réponse apparaissent aussi sur le PC.">
</picture>

*Agent simulé et données fictives. [Téléphone](docs/demo/phone.fr.gif) · [Les deux écrans](docs/demo/flow.fr.gif) · [Image fixe](docs/demo/phone-approve.fr.png)*

</details>

## Demander un second avis

Pour demander un second avis, cliquez sur **Nouveau fil** à côté de la réponse qui vous intéresse. Choisissez le même modèle ou un autre outil. Relais indique quels messages il reprend et s’arrête à la réponse choisie. Relisez le texte et ajoutez votre question avant l’envoi. Le fil d’origine reste ouvert.

Le guide explique [comment créer un fork](docs/setup.fr.md#créer-un-fork-à-partir-dun-message) et [comment raccourcir les longues discussions](docs/setup.fr.md#résumer-le-début-dun-long-fil), y compris avec le résumé payant facultatif.

## Stockage local

Relais écoute sur `127.0.0.1` par défaut. Seul un navigateur associé sur le PC peut se connecter tant que vous n’activez pas l’accès privé. N’exposez jamais le port local sur Internet.

| Destination | Ce qui s’y passe |
| --- | --- |
| Votre ordinateur | Relais relit les historiques des outils. Les épingles, titres personnalisés, liens entre les fils, journaux de fonctionnement et fichiers temporaires restent en local. Le navigateur conserve ses préférences et son appairage |
| Vos fournisseurs | Chaque outil transmet les messages et pièces jointes selon ses propres réglages. La consultation des usages peut interroger les fournisseurs. Le résumé facultatif d’un long fil envoie le texte relu à DeepSeek après votre confirmation |
| Notifications facultatives | Le service du navigateur relaie une alerte chiffrée, sans titre de fil ni message. Il voit la destination et l’heure de l’envoi |
| L’équipe de Relais | Nous n’hébergeons aucune session. L’application ne nous transmet ni conversation ni identifiant ni donnée de télémétrie |

**Un navigateur déverrouillé donne accès aux terminaux.** Un téléphone associé peut lire les historiques et piloter les sessions en droits habituels. Vous pouvez lui retirer l’accès depuis le PC sans arrêter ces sessions.

Les droits étendus sont désactivés par défaut. Vous pouvez [autoriser un appareil précis](docs/setup.fr.md#droits-par-appareil) à piloter les terminaux déjà ouverts dans ce mode. Depuis cet appareil, lancer un terminal en droits étendus ou passer à ce mode exige une nouvelle confirmation par clé d’accès. Les réglages propres à chaque outil peuvent déjà autoriser des commandes et des modifications de fichiers.

Relais n’a pas fait l’objet d’un audit de sécurité indépendant. Consultez les [précautions de sécurité](SECURITY.md) avant d’associer un appareil.

## Installation

Il faut une session graphique Linux classique, Git, Node.js 22.13 ou supérieur et npm. Installez au moins un outil en ligne de commande et connectez-vous à celui-ci. Si vos clés existent uniquement dans des variables du terminal ou si `node-pty` doit être compilé, consultez le [guide de configuration](docs/setup.fr.md#premier-lancement).

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Votre navigateur s’ouvre et s’appaire localement. **Laissez le serveur tourner.** Son arrêt ferme les terminaux qu’il héberge. Relancez `npm start` depuis le même dossier pour rouvrir ou déverrouiller Relais. L’interface suit la langue du navigateur, français ou anglais.

## Sur le PC

- **En direct.** Suivez le travail en cours et collez une capture pour la vérifier avant l’envoi. Si le texte défile trop vite, choisissez **… > Figer le texte** pour le copier à votre rythme
- **Relire les messages.** Retrouvez les échanges enregistrés, copiez un bloc de code puis cliquez sur **Retour au direct** pour reprendre la main
- **[Passer le relais](docs/setup.fr.md#passer-le-relais).** Continuez dans un autre outil à partir des derniers échanges ou de l’historique complet s’il tient dans le brouillon
- **Onglets.** Cliquez sur la croix ou appuyez sur la molette. Gardez le terminal ouvert ou fermez les deux. Relais peut mémoriser votre choix
- **Usages.** Consultez les quotas et le nombre de jetons utilisés. Le [guide des usages](docs/setup.fr.md#usages-et-coûts) détaille les estimations, le solde DeepSeek et les coûts Baseten

## Captures

[Autorisation sur le téléphone](docs/demo/phone-approve.fr.png) · [Aperçu du résumé](docs/demo/summary.fr.png) · [Exemple de solde DeepSeek](docs/demo/deepseek.fr.png)

| [Historique commun](docs/demo/inbox.png) | [Messages enregistrés](docs/demo/chat.png) |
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
