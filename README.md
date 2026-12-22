# Melomaniac

A song-guessing game for the browser. Five songs per run, 15 seconds of audio each, one box to type the song, the artist, or both.

Plain HTML, CSS and JavaScript. No build step, no framework, no server of your own.

## Run it

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000

then visit http://localhost:8000. Song previews and artwork load from the iTunes Search API, so the game needs an internet connection.

## Put it online

### Free link that ends in .io: GitHub Pages

1. On github.com, create a new public repository called `melomaniac`.
2. Upload everything in this folder to it (drag the files into the repository page, or use git). `index.html` must sit at the top level, next to `css`, `js` and `fonts`.
3. Open the repository's Settings, then Pages. Under "Build and deployment" choose "Deploy from a branch", pick `main` and `/ (root)`, and save.
4. After a minute or two the site is live at `https://<your-github-username>.github.io/melomaniac/`, lowercase, for example `https://manikya-srivastava.github.io/melomaniac/`. Anyone can open it.

`.nojekyll` is included so GitHub serves the files as they are, and every path is relative so the site works from that subfolder.

For a shorter link with no `/melomaniac` on the end, name the repository `<your-github-username>.github.io` instead. That one repository is your account's main site, so only do this if nothing else uses it.

### Your own melomaniac.io

1. Check that `melomaniac.io` is free and buy it from a registrar (about 20 to 35 USD for the first year and about 50 to 75 USD a year after that).
2. In the repository, Settings, Pages, "Custom domain": enter `melomaniac.io` and save. Do this before changing DNS.
3. At the registrar, add four A records for the bare domain (`@`), pointing to `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and `185.199.111.153`, and a CNAME record for `www` pointing to `<your-github-username>.github.io`.
4. Wait for DNS to update (minutes to a few hours), then tick "Enforce HTTPS" on the Pages settings page.

Optional: verify the domain in your GitHub account settings first (Pages, then Add a domain), which stops anyone else from claiming it on GitHub.

## How a run works

- 5 songs. Songs 1 to 3 come from the main pool, songs 4 and 5 from the deep-cut pool.
- Each song plays for 15 seconds. You can type while it plays; after it ends you get 15 more seconds.
- One input, song and artist in any order. Typos, accents, "&" vs "and", and short forms (for example "kdot") are matched.
- A wrong guess says "No beats" and you can keep guessing until 30 seconds. Right parts are kept (find the song, then the artist is still open). The answer is revealed at 30 seconds, or straight away if you find both, or if you press Skip. Anything still typed in the box at 30 seconds counts as a last guess.
- Main pool: song 50, artist 25, both 100.
- Deep-cut pool: the same, plus 10 for either one and 50 extra for both (60 / 35 / 150).
- Maximum is 600. Ranks run from "Background noise" to "Perfect pitch".
- The play/mute button switches to lyrics mode: the audio is replaced by floating lyric lines (title hidden), and scoring is the same.
- Runs, scores and settings are kept in the browser's `localStorage`.

## Where things live

| File | What it holds |
| --- | --- |
| `index.html` | All screens and dialogs |
| `css/styles.css` | Styling, colour tokens, fonts (Doto, Unbounded, Albert Sans, all in `fonts/`) |
| `js/songs.js` | The song catalog, genres and artist short forms |
| `js/matcher.js` | Scoring, answer matching, suggestions, ranks (all the rules constants) |

Suggestions while typing show song titles only (never the artist, and any `(feat. …)` or `(… Remix)` tag that names an artist is trimmed), so the list can't give the answer away. Songs that share a title appear once. Artist names still show as artist rows.
| `js/music.js` | iTunes preview lookup and lyrics lookup |
| `js/app.js` | Screens, game flow, equalizer animation, stats chart |
| `tests/matcher.test.js` | Unit tests: `node tests/matcher.test.js` |

## Editing the catalog

Each row in `js/songs.js` is `[title, "Artist|Second artist", "genres", "m" or "d", "alternate titles"]`. `m` is the main pool, `d` the deep-cut pool. Add rows, then run `node tests/matcher.test.js`.

The `m` / `d` split is a judgement call, not stream data. To drive it from real numbers, export streams for your list and set the tier from your own thresholds (2M+ main, 1M to 2M deep).

## Tuning the rules

Constants are at the top of `js/matcher.js`: clip length, answer time, songs per run, deep rounds, point values, deep bonuses.

For testing, add `?speed=4` to the URL to run the game clock four times faster.

## Things to know

- **Previews:** Apple limits the search API to roughly 20 calls a minute per visitor. A run makes about 5 calls, so normal play is fine.
- **Lyrics mode:** lyrics are searched live on LRCLIB by title and artist, and the version closest in length to the preview's full track is used (karaoke, cover and instrumental entries are skipped). Nothing is stored in this project. Check their terms and the licensing for your use before launching publicly. If no lyrics are found, or the service can't be reached, the game plays the audio instead and says which of the two happened. If lyrics never show up on your hosted site, open the browser console: a failed lookup logs "Melomaniac: lyrics lookup failed" with the reason (a CORS error there would mean the lookup needs a small proxy).
- **Autoplay:** browsers block sound until a tap, so the first song starts when the player presses play.
- **Fonts:** Doto, Unbounded and Albert Sans are bundled in `fonts/` (all open licence), so there is no external font request.
- **Dev panel:** the "Dev" button on the home screen shows who made it; edit the `dlg-dev` dialog in `index.html` to change the details.
- **Saved data:** stats and settings are stored in each visitor's own browser under the keys `echorun.*` (the project's earlier name), so they stay on that device.
