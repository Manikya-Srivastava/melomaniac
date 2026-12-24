# Melomaniac

A song-guessing game for the browser. Five songs per run, 15 seconds of audio each, one box to type the song, the artist, or both.

Plain HTML, CSS and JavaScript. No build step, no framework, no server of your own.

## Run it

Open `index.html` in a browser, or serve the folder:

    python3 -m http.server 8000

then visit http://localhost:8000. Song previews and artwork load from the iTunes Search API, so the game needs an internet connection.


## Things to know

- **Previews:** Apple limits the search API to roughly 20 calls a minute per visitor. A run makes about 5 calls, so normal play is fine.
- **Lyrics mode:** lyrics are searched live on LRCLIB by title and artist, and the version closest in length to the preview's full track is used (karaoke, cover and instrumental entries are skipped). Nothing is stored in this project. Check their terms and the licensing for your use before launching publicly. If no lyrics are found, or the service can't be reached, the game plays the audio instead and says which of the two happened. If lyrics never show up on your hosted site, open the browser console: a failed lookup logs "Melomaniac: lyrics lookup failed" with the reason (a CORS error there would mean the lookup needs a small proxy).
- **Autoplay:** browsers block sound until a tap, so the first song starts when the player presses play.
- **Fonts:** Doto, Unbounded and Albert Sans are bundled in `fonts/` (all open licence), so there is no external font request.
- **Dev panel:** the "Dev" button on the home screen shows who made it; edit the `dlg-dev` dialog in `index.html` to change the details.
- **Saved data:** stats and settings are stored in each visitor's own browser under the keys `echorun.*` (the project's earlier name), so they stay on that device.
