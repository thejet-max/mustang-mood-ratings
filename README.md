# Mustang Mood Ratings

College football power ratings from the Mustang Mood, as an app you can
put on your phone's home screen.

**Open it:** <https://thejet-max.github.io/mustang-mood-ratings/>

## Install it on an iPhone

1. Open the link above in **Safari**.
2. Tap the **Share** button (the square with the arrow pointing up).
3. Tap **Add to Home Screen**, then **Add**.

It opens full screen, works with no signal (it shows the last ratings it
saved, with an **Offline** badge), and offers *New ratings available -
tap to refresh* when a new week is published.

On Android, open the link in Chrome and choose **Install app** from the menu.

## What's in here

| File | What it is |
|---|---|
| `index.html`, `app.css`, `print.css`, `app.js` | the app |
| `playoff.js`, `data/playoff.json` | the Playoff predictor tab and the bracket it reads (edit the JSON when the bracket changes) |
| `data/ratings.json` | this week's ratings, replaced every week |
| `sw.js` | the service worker that makes it work offline |
| `manifest.webmanifest`, `icons/` | what makes it installable |
| `fonts/` | Archivo, Source Sans 3 and IBM Plex Mono, under the SIL Open Font License (licences alongside) |
| `.github/workflows/pages.yml` | publishes the site on every push |

The ratings are produced by a separate model that is not in this
repository; this repo only holds the published numbers.

The app icon is The Mustang Mood podcast's logo. The podcast and this
app are not affiliated with SMU, the NCAA or any conference.

*Content and analysis only — nothing here is betting advice.*
