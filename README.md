# Snooker for two

Two-player six-red snooker in 3D. Play from two phones with a match code, or pass one phone. It is a plain web app: no build step, no server of your own.

## Set up

### 1. Create the free database (Firebase)

1. Go to https://console.firebase.google.com and create a project, for example `snooker`. You can turn Google Analytics off. Stay on the free Spark plan.
2. In the menu, open **Realtime Database** (not Firestore) and choose **Create database**.
3. Pick **Singapore** as the location (the closest to Pakistan), then **Start in locked mode**.
4. Open the **Rules** tab, replace everything with the contents of `database.rules.json`, and choose **Publish**.
5. Open the **Data** tab and copy the address at the top. It looks like `https://your-project-default-rtdb.asia-southeast1.firebasedatabase.app`.
6. Paste it between the quotes in `config.js`.

### 2. Put it on GitHub Pages

1. Create a **public** repository, for example `snooker`.
2. Choose **Add file > Upload files** and drag in everything **inside** this folder, including the `icons` and `lib` folders. `index.html` must be at the top level.
3. Go to **Settings > Pages**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or two the game is at `https://YOUR-NAME.github.io/snooker/`.

## Play

One player taps **Create match** and sends the code or invite link. The other opens the link, or enters the code, and joins. Any number of pairs can play at once, each with its own code. The match waits if someone leaves.

## Files

| File | What it does |
| --- | --- |
| `index.html` | Screens and styling |
| `game.js` | Table, rules, controls and two-phone play |
| `config.js` | Your database address |
| `database.rules.json` | Who may read and write match data |
| `sw.js`, `manifest.webmanifest`, `icons/` | Make it installable |
| `lib/` | three.js r128 (MIT) and the Archivo font (SIL Open Font License) |

If you change anything in `lib/` or `icons/`, raise the number in `CACHE` in `sw.js` so phones fetch the new files.

## Security

- The database address is visible to everyone, which is normal for Firebase web apps. The rules protect the data, not the address.
- There are no accounts. Anyone who has a match code can see that match and could play in it, so share codes only with your opponent. Codes cannot be listed, and there are about a billion possible ones.
- Only names, scores and ball positions are stored. Do not put private information in the name box.
- The rules limit the size of each record and refuse out-of-date writes. They do not stop someone determined from creating many junk matches. On the free plan that could use up the quota, but it cannot create a bill.
- Old matches are not deleted automatically. You can delete the `m` and `l` branches in the **Data** tab whenever you like.

## Pictures and materials

The files in `img/` were made for this game with Blender. They use wood, leather, floor and furniture scans from [Poly Haven](https://polyhaven.com) and [ambientCG](https://ambientcg.com), which are all CC0 (free for any use, no credit needed). If you change a file in `img/`, raise the number in `sw.js`.
