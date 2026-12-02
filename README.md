# Lightshow Choreographer

Choreograph beat-by-beat stage lighting for a virtual concert, preview it live on a 3D stage, and render the show to an MP4 video.

This repository builds the **Windows desktop app**. Installed copies update themselves from this repository's **Releases**.

## Install (Windows)

1. Open the **Releases** page of this repository and download `Lightshow-Choreographer-Setup-<version>.exe` from the newest release.
2. Run it. Windows may show a blue **"Windows protected your PC"** screen because the installer is not code-signed. Choose **More info**, then **Run anyway**.
3. Pick an install folder (or keep the default) and finish. A Start menu entry and a desktop shortcut are created.

The app checks for updates when it starts and every few hours. When a new version has downloaded it asks whether to restart and install it. You can also use **Help → Check for updates**.

If an automatic update ever fails, the app tells you and offers the installer to download. **Help → Show the update log** opens a log of exactly what the updater did, and **Help → Download the latest installer** opens the newest release. Installing a newer installer over the top keeps your saved shows.

## Spotify song search

1. Go to <https://developer.spotify.com/dashboard> and create an app.
2. Add this **Redirect URI**: `http://127.0.0.1:38475/`
3. Copy the app's **Client ID**, open **♫ Choose a song** in Lightshow Choreographer, paste it in, and press **Connect**.

Spotify no longer gives tempo data to new apps, so after picking a song, load the audio file (**♪ Audio file**) and the app will detect the tempo and first beat itself.

## Publishing a new version

You only do this when the app itself changes.

1. Edit `app/index.html` (the whole app is that one file) and raise `"version"` in `package.json`, for example `1.0.0` → `1.0.1`.
2. Commit the changes to the `main` branch.
3. The **Build and release** action (Actions tab) notices the new version, builds the installer and publishes it as release `v1.0.1`, usually within about five minutes. Installed copies pick it up the next time they check.

If you change the app but forget to raise the version, nothing is published, so nobody receives the change. You can also publish by hand: **Releases → Draft a new release**, create a tag that matches the version (for example `v1.0.1`) and publish; the action attaches the installer.

Do not edit a release's files by hand, and do not delete `latest.yml` from a release: the updater reads it.

## Developing

```bash
npm install
npm start          # run the app
npm run dist       # build the installer into dist/ (on Windows)
```

## Notes

- The app runs from a small web server bound to `127.0.0.1` only (port 38475, or the next free one). Saved shows are kept in the app's own storage; use **Export** in the top bar to keep a copy.
- Rendering videos with sound uses the Fraunhofer FDK AAC encoder (see `app/index.html` for the notice). It is free to use under its licence but grants no patent rights, which matters if you distribute the app commercially.
- Updates need this repository to stay **public**, because the app downloads releases without signing in.
