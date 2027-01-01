# Utiliser Relais sous Linux

[Présentation](../README.fr.md) · [English](setup.md) · [Sécurité](../SECURITY.md)

## Premier lancement

Utilisez une session graphique Linux sans privilèges administrateur. Prévoyez Git, Node.js 22.13 ou supérieur avec SQLite intégré, npm, un navigateur récent et `gio` ou `xdg-open`. Si le module de terminal doit être compilé, il peut aussi falloir Python 3, make, un compilateur C++ et les en-têtes de votre version de Node.

Ouvrez d’abord l’outil de votre choix dans un dossier de confiance pour vérifier votre connexion. Relais cherche `codex`, `claude`, `agy`, `opencode` et `dsh` dans le `PATH`. Un seul suffit. Relais ne transmet qu’une sélection de variables d’environnement aux outils. Si votre connexion dépend uniquement d’une clé exportée dans le terminal, utilisez le stockage d’identifiants prévu par l’outil.

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Laissez la première commande de démarrage tourner. Un second lancement avec les mêmes réglages ouvre le service existant. Si le navigateur est verrouillé, relancez `npm start`. Gardez l’onglet du fil ouvert pour le retrouver.

Par défaut, la session locale expire après 12 heures. Sur un PC personnel, lancez le service avec `RELAIS_KEEP_LOCAL_SESSION=1 npm start` pour rester connecté. Toute personne qui utilise ce profil de navigateur peut alors piloter vos terminaux. Le cadenas et le redémarrage du service mettent fin à la session.

- `npm start -- --server-only` lance le serveur au premier plan sans ouvrir le navigateur
- `npm start -- --open` ouvre un serveur déjà lancé
- `Ctrl+C` dans le terminal du serveur arrête Relais et tous les terminaux qu’il héberge

## Accès privé via Tailscale

Cette option est facultative. Gardez le port local sur la boucle locale et le poste Linux éveillé avec Relais en marche. Connectez les deux appareils au même compte personnel Tailscale, sans étiquette de machine. Prévoyez MagicDNS, les [certificats HTTPS](https://tailscale.com/docs/how-to/set-up-https-certificates), une version de Tailscale compatible avec les sockets Unix et un navigateur récent compatible avec les clés d’accès. Activez le verrouillage de l’écran. Le nom DNS du PC peut apparaître dans les registres publics de certificats.

1. Vérifiez `tailscale serve status`. Réservez le port HTTPS 443 à Relais. Si un autre service l’utilise déjà, arrêtez la procédure pour préserver ce service. Limitez l’accès à vos appareils dans les [règles du réseau](https://tailscale.com/docs/features/access-control/grants)
2. Terminez les tâches en cours avant d’arrêter une instance existante. Démarrez Relais avec `RELAIS_TAILSCALE=1 npm start`. Cette option ajoute un socket privé et laisse la configuration réseau intacte
3. Dans un second terminal du même compte, utilisez le même répertoire d’exécution que Relais. Lancez les commandes suivantes. Utilisez uniquement [Serve](https://tailscale.com/docs/reference/tailscale-cli/serve). N’activez jamais Funnel et ne redirigez jamais le port local

```sh
runtime="${RELAIS_RUNTIME_DIR:-${XDG_RUNTIME_DIR:-$HOME/.cache}/relais-web}"
test -S "$runtime/private.sock" && tailscale serve --bg --https=443 "unix:$runtime/private.sock"
tailscale serve status
```

4. Ouvrez **Accès à distance** dans le volet gauche du PC. Choisissez l’appareil en ligne et cliquez sur **Associer**. Sur celui-ci, scannez le QR code ou ouvrez l’adresse privée et saisissez les huit chiffres affichés sur le PC. Gardez la fenêtre ouverte. L’invitation expire au bout de trois minutes
5. Créez une clé d’accès puis choisissez **Déverrouiller** et confirmez votre identité. Ajoutez l’adresse privée aux favoris sans le code d’association. Chaque nouvelle session exige une clé et dure une heure au maximum. Après un redémarrage, rouvrez l’adresse privée

N’associez que des appareils auxquels vous confieriez vos historiques, les médias cités dans les fils et vos terminaux. Un outil en mode habituel peut agir avec les droits de votre compte. Consultez les [précautions de sécurité](../SECURITY.md#optional-private-access).

Pour retirer un appareil, même hors ligne, ouvrez **Accès à distance** sur le PC. Pour désactiver l’accès privé, retirez les appareils, vérifiez que la route Serve appartient toujours à Relais et lancez `tailscale serve --https=443 off`. Enregistrez votre travail puis relancez Relais sans l’option. La route Serve en arrière-plan persiste après redémarrage jusqu’à sa suppression.

### Sur le téléphone

Ouvrez l’adresse privée dans le navigateur du téléphone. Vous pouvez ajouter l’adresse de base à l’écran d’accueil, sans le code d’association ni le lien d’un fil particulier. Le raccourci ouvre Relais. Votre clé d’accès reste nécessaire à l’expiration de la session.

Ouvrez le volet latéral puis **Terminaux actifs**. Choisissez un fil marqué **À répondre**. Pour les sessions en terminal, Relais estime cet état à partir du texte affiché. En cas de doute, vérifiez l’écran en direct.

- **Codex.** Si le terminal indique une question en attente avec `Maj + ←`, touchez ce raccourci sur le téléphone. Utilisez les flèches pour sélectionner une réponse, vérifiez votre choix et touchez **Entrée**. [Voir l’exemple Codex](demo/codex-phone.fr.gif)
- **DeepSeek Harness.** Lisez la commande dans le fil. Choisissez **Refuser** ou **Autoriser une fois** selon les options proposées. Si Relais ne peut pas afficher la demande complète, seul le refus est possible. [Voir l’exemple DSH](demo/phone.fr.gif)
- **Autres outils.** Suivez les indications du terminal interactif. Les touches sont au bas de l’écran

Pour copier un passage, touchez l’icône du curseur de texte à droite du réglage de taille. Faites un appui long sur un mot et ajustez les poignées. Touchez **Copier** puis la flèche de retour au direct. Dans l’activité DSH, faites directement un appui long sur le texte.

Le travail s’exécute sur le PC et les deux navigateurs affichent les messages enregistrés. Les brouillons restent dans le navigateur où vous les avez saisis. Vous pouvez retirer l’accès à un appareil depuis le PC sans arrêter les terminaux.

### Droits par appareil

Chaque nouvel appareil commence en droits habituels. Si vous avez activé `RELAIS_ALLOW_EXTENDED=1` sur le PC, ouvrez **Accès à distance** sur ce dernier. À côté de l’appareil, choisissez **Droits habituels** puis **Autoriser les droits étendus**. Enregistrez les brouillons avant de modifier ce réglage. Le changement déconnecte l’appareil et efface les brouillons non envoyés.

Après déverrouillage, l’appareil peut piloter les terminaux déjà ouverts en droits étendus sans confirmation à chaque message. Ces terminaux peuvent agir hors du projet sans demander. Pour ouvrir ou reprendre un terminal dans ce mode ou y basculer en cours de conversation, confirmez avec votre clé d’accès. Pour retirer cette autorisation, cliquez sur **Droits étendus** à côté de l’appareil sur le PC puis revenez aux droits habituels. Les terminaux restent ouverts.

### Images et vidéos

Utilisez **Copier le chemin** à droite du nom du fichier pour copier son chemin complet sans l'ouvrir. Sur téléphone, le presse-papiers reçoit le chemin du fichier sur le PC.

Touchez un média dans un message enregistré. Touchez l’image pour l’agrandir, utilisez les commandes vidéo pour avancer ou passez d’un fichier à l’autre avec les flèches du même message. Le navigateur demande le fichier à votre PC à l’ouverture. La lecture dépend des codecs du navigateur.

Relais reconnaît les chemins absolus, ceux qui commencent par `~/` et les liens locaux `file:///` vers les fichiers PNG, JPEG, GIF, WebP, AVIF, MP4, M4V, MOV et WebM. Par défaut, le fichier doit se trouver dans le dossier de travail du fil, sous votre dossier personnel. Le dossier personnel lui-même est exclu. Si vous définissez `RELAIS_PROJECTS_DIR`, seuls les fichiers de cette arborescence sont accessibles, y compris depuis un fil démarré dans votre dossier personnel. Les chemins cachés et les liens symboliques sont exclus.

### Notifications

En bas du volet gauche, ouvrez **Réglages**. Sur le PC, cochez **Son si réponse attendue** pour entendre un signal quand un terminal attend votre réponse. Un travail terminé reste silencieux. Gardez un onglet Relais ouvert et cliquez dans la page après l’avoir chargée pour autoriser le son.

**Réglages > Notifications** liste les questions en attente. Choisissez **Activer** pour recevoir aussi les alertes du navigateur. Sur le PC, gardez un onglet ouvert.

Sur le téléphone associé, activez les notifications dans ce même menu et autorisez le navigateur à les afficher. Rouvrez **Notifications** et touchez **Tester**. Les alertes peuvent arriver page fermée si Relais tourne sur le PC. Leur livraison dépend du navigateur et des réglages du téléphone. Si l’abonnement expire, choisissez à nouveau **Activer**.

Touchez une alerte pour retrouver la question si elle est encore en attente. Tailscale et le déverrouillage habituel restent nécessaires. Pour une session réservée au PC, "Réponse attendue sur le PC" ne donne aucun accès au terminal. Verrouiller Relais laisse les alertes actives. Pour les arrêter, choisissez **Désactiver** dans **Notifications** ou révoquez l’appareil depuis le PC.

## Travailler avec les fils

`Alt+N` crée une discussion. `Ctrl+K` permet d’en retrouver une autre. Le dossier de travail doit être dans votre répertoire personnel. Les modèles et niveaux d’effort varient selon l’outil, sa version et le fournisseur. Les valeurs par défaut viennent du fil ou de l’outil. Pour une session en cours, Relais peut ouvrir le sélecteur du terminal.

Si CC vous redemande de faire confiance à votre dossier personnel à chaque lancement, choisissez un dossier de projet en créant une discussion. Relais le proposera pour les nouveaux fils CC qui démarreraient dans votre dossier personnel. Les anciens fils gardent leur dossier. Vous restez libre de confirmer la confiance.

Faites glisser un onglet de conversation vers la gauche ou la droite. Au clavier, rejoignez l’onglet avec `Tab` puis appuyez sur `Alt+Maj+←` ou `Alt+Maj+→`. **Historique** reste en tête. Le navigateur mémorise cet ordre. Le volet et **Terminaux actifs** le reprennent, avec les terminaux sans onglet en fin de liste.

La croix ou le clic molette sur un onglet Relais ferme aussi le terminal associé. Au repos, un fil enregistré se ferme en un clic. Les messages enregistrés restent dans l’historique. Fermer un onglet du navigateur ou quitter le navigateur laisse les terminaux ouverts.

Relais demande confirmation si le fil n’est pas encore enregistré ou si le terminal semble occupé, attend une réponse, contient un brouillon ou s’affiche en direct ailleurs. Échap annule la fermeture. La détection reste approximative. Pensez à sauvegarder vos brouillons avant de recharger ou de verrouiller la page.

Vous pouvez reprendre un fil enregistré si l’outil le permet. Fermez tout autre terminal qui l’utilise avant de le reprendre.

### Terminal et copie

Un fil actif s’ouvre en direct. L’icône **Relire les messages** affiche les échanges enregistrés. Pour reprendre la main, cliquez sur **Retour au direct**. Un fil fermé s’ouvre directement sur ses messages.

Vous pouvez coller une capture en direct. Cliquez sur sa miniature pour l’agrandir ou sur la croix pour la retirer avant envoi. Si l’outil accepte les images, vous pouvez joindre jusqu’à quatre fichiers PNG, JPEG ou WebP dans la limite de 16 Mio au total. Après l’envoi en direct, l’aperçu reste visible dans cet onglet jusqu’à ce que vous le masquiez, ajoutiez une autre image, quittiez le fil ou rechargiez la page.

Sur le PC, les commandes du fil sont à droite des onglets. Si la place manque, le menu **…** reprend les commandes masquées. Utilisez le clavier pour piloter le terminal. Sur écran tactile, les touches spéciales restent en bas de l’écran.

Le terminal affiche le texte envoyé par l’outil. Quand Relais reconnaît une phrase dans les réponses enregistrées, il reprend la police et le gras du fil. Le code, les liens et les lignes incertaines gardent leur alignement.

- Avec la molette ou le doigt, remontez jusqu’en haut du terminal. Après une pause, remontez encore pour relire les échanges au même endroit si Relais reconnaît un message à l’écran
- Si l’outil gère lui-même le défilement ou si le texte ne correspond à aucun message unique, utilisez **Relire les messages**. Si un autre écran a la main, cliquez sur **Retour au direct** pour la reprendre ici
- Sélectionnez du texte à la souris puis faites un clic droit sur la sélection et choisissez **Copier**. Vous pouvez aussi utiliser le bouton **Copier** ou `Ctrl+C` (`Cmd+C` sur Mac). Sans sélection, `Ctrl+C` reste la commande d’interruption du terminal
- Le surlignage suit le texte. La copie retire la marge commune, les espaces en fin de ligne et les lignes vides aux deux extrémités. Elle garde les colonnes, les paragraphes et les retraits du code
- Cliquez ou appuyez sur un lien souligné pour ouvrir une page web, un PDF, une image ou une vidéo dans un nouvel onglet. Les archives ZIP se téléchargent directement
- Par défaut, l’aperçu HTML bloque les scripts. Pour ouvrir une présentation interactive sur le PC, activez `RELAIS_OPEN_LOCAL_HTML=1` et cliquez sur son lien dans le terminal. Ouvrez uniquement des fichiers de confiance. Les appareils distants gardent l’aperçu statique
- Un clic droit sur un lien copie l’adresse web ou le chemin complet sur le PC. Une sélection de texte reste prioritaire. Les chemins relatifs partent du dossier de lancement du terminal. Les fichiers restent soumis aux [limites de la visionneuse](#images-et-vidéos)
- Si le texte défile, choisissez **… > Figer le texte** ou touchez **Sélectionner** sur téléphone. Le programme continue de tourner. Sélectionnez un passage pour afficher **Copier**. **Retour au direct** ou `Échap` efface cette copie temporaire du navigateur
- Ajustez la taille du texte avec **-** et **+**. Cliquez sur le nombre pour revenir à la taille par défaut. Ce réglage reste dans ce navigateur
- DSH affiche son activité en grand dès la première sortie. La saisie et les demandes d’autorisation restent disponibles

### Détails de la conversation

Ouvrez **… > Détails de la conversation**. Vous pouvez copier l’ID utilisé par l’outil et actualiser les compteurs. Relais lit les relevés locaux du fil à la demande. Les colonnes comparent le cumul au dernier appel enregistré. Un message peut déclencher plusieurs appels.

Les jetons lus et écrits en cache sont inclus dans l’entrée. Le taux de cache indique la part de l’entrée relue depuis le cache. La sortie inclut le raisonnement. La fenêtre de contexte indique la capacité du modèle, indépendamment du cumul du fil. Les compteurs varient selon l’outil. Le coût affiché par OpenCode est une estimation locale.

### Passer le relais

Choisissez **Passer le relais** et l’outil de destination. Relais propose jusqu’à dix messages récents dans la limite de 28 000 caractères. Pour remonter plus loin, ouvrez le menu sous le dernier échange enregistré. Vous verrez si tout le fil tient dans le brouillon ou si Relais propose un résumé enregistré ou des extraits.

Cliquez sur **Voir et modifier le texte** pour retirer les données sensibles. Vérifiez le dossier dans **Nom et dossier** puis cliquez sur **Préparer le fil**. Les pièces jointes, les étapes intermédiaires et les droits du fil d’origine restent dans ce fil. Le [résumé facultatif](#résumer-le-début-dun-long-fil) demande une confirmation distincte.

### Créer un fork à partir d’un message

Cliquez sur **Nouveau fil** à côté d’un message enregistré. L’extrait en haut indique le dernier message repris, inclus dans la copie. Les échanges suivants restent dans l’original. Choisissez le modèle et l’outil de destination. Le terminal d’origine et son brouillon restent ouverts.

- Sur une réponse terminée de Codex, **Copier le fil avec Codex** utilise [la copie native de Codex](https://developers.openai.com/codex/app-server/#fork-a-thread) jusqu’à cette réponse. Codex garde aussi le contexte que Relais ne peut pas lire sous forme de texte. Utilisez Codex CLI 0.179.0 ou une version ultérieure. Décochez cette option pour préparer un brouillon texte
- Pour une copie texte, Relais compte les messages repris, y compris ceux des pages précédentes. Les pièces jointes sont exclues. Pour un long fil, Relais privilégie le dernier résumé enregistré avant le message choisi et sa suite. Si le texte reste trop long, il indique le nombre de messages entiers, d’extraits et de messages écartés. **Voir et modifier le texte** permet de vérifier le contenu exact avant de changer de fournisseur

Cliquez sur **Préparer le fil**. L’historique texte apparaît au-dessus de votre question. Le crayon permet de le modifier et la croix de le retirer. Relais le joint une seule fois, à l’envoi de votre première demande. Le modèle choisi peut avoir une limite de contexte plus basse.

Les deux fils travaillent sur les mêmes fichiers. Pour une copie texte, vous pouvez choisir un autre dossier dans **Nom et dossier**. Aucune branche Git n’est créée.

### Résumer le début d’un long fil

Quand le contexte dépasse environ 106 000 caractères, Relais privilégie le dernier résumé enregistré et les messages suivants si l’ensemble tient dans le brouillon. Si les extraits restent nécessaires, **Résumer le début** propose une autre option. Activez-la avec `RELAIS_DEEPSEEK_SUMMARIES=1` et le programme privé `RELAIS_DEEPSEEK_HELPER` décrit plus bas.

1. Relais relit les messages d’origine jusqu’au point choisi et garde environ 80 000 caractères récents dans le brouillon, en privilégiant les messages entiers. Si le message choisi dépasse à lui seul cette taille, son début apparaît dans l’aperçu à résumer
2. Relisez l’aperçu modifiable. Certains formats de secrets sont masqués. Retirez les autres données sensibles. **Retour** conserve les extraits locaux sans frais
3. **Envoyer à DeepSeek** utilise vos crédits. Relais envoie le texte de l’aperçu par blocs de 120 000 caractères maximum à [DeepSeek Flash](https://api-docs.deepseek.com/quick_start/pricing/) avec [l’effort Low](https://api-docs.deepseek.com/guides/thinking_mode/). Chaque bloc après le premier inclut aussi le résumé précédent. Vous pouvez arrêter le traitement. Un bloc déjà envoyé peut être facturé
4. Le résumé final et les messages récents forment un brouillon modifiable. Vérifiez-le avant l’envoi au modèle de destination. Celui-ci peut être différent

Dans cet [exemple fictif](demo/summary.fr.png), la discussion compte 454 messages. Confirmer le résumé envoie à DeepSeek le texte relu des 209 premiers messages. Les 245 derniers restent entiers dans le brouillon. C’est seulement à l’envoi de ce brouillon que l’agent choisi reçoit le résumé et les 245 messages récents avec vos modifications.

La répartition dépend de la longueur du texte. Le calcul réserve de la place pour les noms des intervenants. La relecture est limitée à environ 8 millions de caractères. Les appels ne relancent aucun terminal. Relais ne sauvegarde pas le texte envoyé ni le résumé dans ses journaux.

## Changer les droits en cours de discussion

Cliquez sur **Relire les messages** puis sur le bouclier sous la zone de saisie. Survolez le bouton pour lire une explication ou ouvrez le sélecteur pour comparer les modes sur téléphone. Le choix reste en attente jusqu’à votre confirmation. Attendez la fin du travail et répondez aux questions dans le fil avant de continuer.

- **DSH** applique le mode au prochain message sans redémarrage si son profil prend en charge le changement. Le fil conserve ce réglage
- **Les quatre autres outils** reprennent le même fil enregistré dans un nouveau terminal après confirmation. Relais conserve le dossier, le profil, les options de lancement et le brouillon de Relais. Une saisie non envoyée dans le terminal sera perdue
- Le bouton indique le mode demandé au lancement pour ces quatre outils. La version, le compte, les règles du projet et les changements effectués directement dans le terminal peuvent modifier les droits effectifs. Vérifiez le terminal avant de continuer

**Profil habituel** réutilise les réglages de l’outil. Ils peuvent déjà autoriser certaines actions. L’examen automatique dans Codex peut valider une demande à votre place. Avec OpenCode, **Accord automatique** accepte toute demande sans interdiction explicite. Les droits étendus peuvent supprimer les confirmations et l’isolation.

## DeepSeek Harness

Installez [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) séparément et connectez-vous avec son gestionnaire d’identifiants. Relais reconnaît l’exécutable npm de `@deepseek-ai/dsh`. D’autres programmes portent aussi le nom `dsh`. Pour utiliser un lanceur personnalisé de confiance, indiquez son chemin absolu dans `RELAIS_DSH_BIN`. Utilisez une version de Node.js prise en charge par DSH. La lecture des journaux v4 compressés exige [la prise en charge native de Zstandard](https://nodejs.org/api/zlib.html#zlibzstddecompresssyncbuffer-options) dans Relais (à partir de Node.js 22.15 sur la branche 22.x).

Sélectionnez **DSH** dans **Nouvelle discussion** ou reprenez un fil enregistré dans son dossier d’origine. Relais démarre un [processus ACP](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/acp/acp/README.md) local par fil actif. DSH peut initialiser son profil ACP au premier lancement. Aucun serveur web DSH supplémentaire n’est nécessaire.

- Choisissez le modèle et l’effort à la création du fil. Les niveaux dépendent du modèle. Si le catalogue de votre profil est indisponible, réglez-les après l’ouverture. Une reprise conserve les réglages enregistrés par DSH
- **Activité DSH** affiche les réponses et le nom des outils utilisés pendant la session. **Interrompre** arrête la demande en cours et laisse la conversation ouverte
- Dans **Droits au lancement**, Relais propose par défaut **Écriture dans le dossier de travail**. Choisissez **Lecture seule** pour une relecture. Quand DSH demande une autorisation, vérifiez l’action puis choisissez **Refuser** ou **Autoriser une fois**
- Si vous avez activé `RELAIS_ALLOW_EXTENDED=1`, **Autorisations étendues** permet à DSH d’agir hors du dossier de travail avec les droits de votre compte. DSH applique son [mode danger-full-access](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/interaction/permission-presets/README.md) et refuse les actions qui exigent encore une confirmation
- Pour modifier les droits, ouvrez **Droits du fil** sous la zone de saisie. Relais demande de confirmer à nouveau les droits étendus à la reprise
- Collez des images si la session annonce cette capacité. Le modèle sélectionné doit aussi les accepter
- **Usages** additionne les jetons déclarés par les journaux locaux des sessions principales pour le mois UTC en cours. Les journaux manquants sont exclus. Le total peut différer de votre facture

Relais demande à DSH de désactiver [l’envoi supplémentaire du journal de session](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-log-deepseek/README.md) pour ce processus. DSH transmet toujours les messages, le contexte et les pièces jointes au fournisseur. Une reprise avec l’envoi des journaux activé peut transmettre des événements antérieurs. Vérifiez vos réglages DSH avant de reprendre un fil hors de Relais.

## Stockage local

| Données | Emplacement par défaut |
| --- | --- |
| Codex | `$CODEX_HOME` ou `$HOME/.codex` avec les journaux de session |
| Claude Code | `$CLAUDE_CONFIG_DIR` ou `$HOME/.claude` avec les échanges des projets |
| Antigravity | `$HOME/.gemini/antigravity-cli` avec les résumés et transcriptions compatibles |
| OpenCode | `opencode/opencode.db` sous `$XDG_DATA_HOME` ou `$HOME/.local/share` |
| DeepSeek Harness | Journaux v4 dans `$DSH_HOME/sessions` ou `$HOME/.dsh/sessions` |
| Épingles, titres personnalisés, liens entre les fils et dernier projet CC | `choix.json` sous `$XDG_STATE_HOME/relais-web` ou `$HOME/.local/state/relais-web` |
| Journaux de fonctionnement | Fichiers quotidiens dans le dossier `logs` du répertoire d’état |
| Socket du lanceur, liens temporaires et pièces jointes | `$XDG_RUNTIME_DIR/relais-web` ou `$HOME/.cache/relais-web` |
| Préférences visuelles, identifiants des onglets et appairage | Stockage local du navigateur et cookie de session |

Le serveur reconstruit un index en mémoire et lit les messages par pages. Aucun historique n’est importé dans Git. Les outils continuent d’écrire dans leurs fichiers. La lecture dépend des formats disponibles, notamment des tables v2 pour OpenCode.

## Options

Définissez ces variables dans votre environnement ou un service utilisateur privé, en dehors du dépôt. Indiquez des chemins absolus. Vérifiez les terminaux en cours avant de redémarrer. Relais ne lit pas de fichier `.env` dans le projet.

| Variable | Effet |
| --- | --- |
| `RELAIS_PORT` | Port local, `47891` par défaut. L’écoute reste sur la boucle locale |
| `RELAIS_KEEP_LOCAL_SESSION` | La valeur `1` renouvelle la session du navigateur local déjà associé. Elle expire après un an sans utilisation. Les sessions à distance restent limitées à une heure |
| `RELAIS_TAILSCALE` | La valeur `1` active le socket privé pour Serve. Les appareils associés sont enregistrés dans `devices.json` dans le dossier privé des préférences |
| `RELAIS_STATE_DIR` | Dossier privé des préférences et journaux, propriétaire du compte courant et mode `0700` |
| `RELAIS_RUNTIME_DIR` | Dossier privé du socket et des fichiers temporaires, également en mode `0700` |
| `RELAIS_PROJECTS_DIR` | Proposer les dossiers jusqu’à deux niveaux sous une racine de projets et limiter les aperçus et les liens de fichiers du terminal à cette arborescence |
| `RELAIS_OPEN_LOCAL_HTML` | La valeur `1` ouvre les fichiers HTML du terminal dans le navigateur par défaut du PC. Les scripts du fichier peuvent alors s’exécuter et accéder au réseau. Désactivé par défaut |
| `RELAIS_DESKTOP_DIR` | Lire les raccourcis reconnus d’un dossier de bureau. L’indexeur ne lance jamais leurs commandes |
| `RELAIS_AGY_LABEL` | Libellé du profil Antigravity principal |
| `RELAIS_AGY_SECOND_HOME` et `RELAIS_AGY_SECOND_BIN` | Répertoire personnel distinct et exécutable de confiance du second profil Antigravity. Les deux sont nécessaires |
| `RELAIS_AGY_SECOND_LABEL` | Libellé du second profil |
| `RELAIS_AGY_SECOND_IMAGES` | Dossier existant accessible au second profil pour les pièces jointes |
| `DSH_HOME` | Dossier de données utilisé pour l’historique et le processus DSH |
| `RELAIS_DSH_BIN` | Lanceur facultatif de confiance pour DeepSeek Harness avec prise en charge d’ACP |
| `RELAIS_USAGE_DIR` | Dossier déjà approuvé dans Claude Code pour les usages. Par défaut, `$HOME/Documents` |
| `RELAIS_BILLING_HELPER` | Exécutable privé pour la facturation Baseten facultative |
| `RELAIS_DEEPSEEK_HELPER` | Exécutable privé pour consulter le solde DeepSeek, facultatif |
| `RELAIS_DEEPSEEK_SUMMARIES` | Mettre à `1` pour proposer le résumé payant des longs fils avec la même clé, désactivé par défaut |
| `RELAIS_ALLOW_EXTENDED` | La valeur `1` ajoute les droits étendus au lancement et déverrouille les modes d’approbation automatique et les droits étendus dans le fil. Laissez cette variable absente pour conserver les protections par défaut de Relais |
| `RELAIS_PREFER_XHIGH` | Avec `1`, les nouveaux fils proposent l’effort **Très élevé** si disponible puis, à défaut, le premier niveau compatible parmi `high`, `medium` et `low`. Les reprises conservent leurs réglages |
| `RELAIS_PREFER_EXTENDED` | Avec `1` et `RELAIS_ALLOW_EXTENDED=1`, les nouveaux fils proposent les droits étendus sur le PC et les appareils déjà autorisés à les utiliser. Vérifiez le mode avant le lancement. À distance, la confirmation par clé d’accès reste obligatoire. La préférence ne change ni les reprises ni les droits des appareils |

Pour proposer des dossiers de travail, indiquez la racine au lancement.

```sh
RELAIS_PROJECTS_DIR="$HOME/projects" npm start
```

## Usages et coûts

Ouvrir **Usages** peut lancer des commandes locales qui interrogent les fournisseurs. Les résultats sont gardés brièvement en mémoire et peuvent être incomplets. Pour Claude Code, Relais ouvre un terminal temporaire avec `/usage` dans un dossier déjà approuvé. Une trace locale peut rester. Relais ne valide aucune demande de confiance à votre place. Les coûts OpenCode sont des estimations locales calculées à partir des usages enregistrés, avec des dates en UTC.

Le total du compte Baseten est facultatif. Utilisez un exécutable privé en mode `0700` dont vous êtes propriétaire. Sans argument, il récupère la clé dans votre stockage sécurisé et écrit uniquement sa valeur sur la sortie standard. Indiquez son chemin absolu dans `RELAIS_BILLING_HELPER`. Aucune clé ne doit figurer dans le projet, les arguments ou les journaux. Avec OpenCode installé, le serveur local peut demander directement à Baseten les totaux du mois. Ils peuvent différer des estimations et de la facture finale.

Avec DSH installé, **Usages** compte les jetons des journaux locaux. Pour voir aussi les crédits DeepSeek restants, indiquez dans `RELAIS_DEEPSEEK_HELPER` le chemin absolu d’un exécutable privé distinct (mode `0700`). Sans argument, il récupère dans votre coffre la clé API du compte utilisé par DSH et écrit uniquement sa valeur sur la sortie standard. Le serveur local interroge l’[API de solde DeepSeek](https://api-docs.deepseek.com/api/get-user-balance/) à l’ouverture ou à l’actualisation du panneau. Il peut réutiliser un relevé de moins d’une minute. Le solde couvre tout le compte. Le navigateur reçoit les montants et la disponibilité sans la clé.

Dans cet [exemple de solde fictif](demo/deepseek.fr.png), les 10.00$ de crédits achetés et les 2.50$ de crédits offerts donnent 12.50$ disponibles. Le décompte local des jetons couvre l’activité de DSH sur ce PC. Consulter le solde n’active pas les résumés payants.

## Dépannage et mises à jour

- **Navigateur verrouillé**. Relancez Relais avec le même compte, le même répertoire d’exécution et le même profil de navigateur. Un favori ne suffit pas à déverrouiller l’accès
- **Outil indisponible**. Vérifiez le `PATH` du lanceur. Un lancement depuis une session graphique peut utiliser un environnement différent de votre terminal
- **Message absent**. Actualisez l’historique puis ouvrez le terminal. Certains outils décalent leurs écritures ou enregistrent seulement la réponse finale
- **Compilation impossible**. Vérifiez `node --version` et les outils de compilation de votre distribution avant de relancer `npm ci`
- **Mise à jour**. Terminez les tâches, arrêtez le serveur, relisez les modifications puis utilisez `git pull --ff-only`, `npm ci` et `npm start`. Laissez toujours les réglages et données personnelles hors du dépôt
