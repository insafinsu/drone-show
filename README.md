# 🚁 Drone Show Portrait

Turn one photo into a **night-time drone light show**: thousands of glowing drones lift off from behind a city skyline, swirl into a turning globe, then fly into your face. Your hair sways, your eyes blink, your name is written in drones, and fireworks with real-sounding firecrackers burst all around.

Made with an AI coding tool and one prompt. No coding needed, and **your photo never leaves your computer**.

Follow [@aiwithaarzoo](https://www.instagram.com/aiwithaarzoo/) on Instagram for more AI builds like this.

---

## 1. What you need

- A photo of yourself (head and shoulders works best)
- An AI coding tool (Claude Code, Google Antigravity, OpenAI Codex or Cursor)
- A web browser (Chrome, Edge, Firefox or Safari)

## 2. Make it in 6 steps

1. **Make an empty folder** (for example `my-drone-show`) and save your photo in it, for example as `me.jpg`.
2. **Open that folder in your AI coding tool.**
3. **Copy the prompt** from [`DRONE_SHOW_PROMPT.md`](DRONE_SHOW_PROMPT.md) (the box inside it). Change `YOUR NAME` on the first lines to the name you want written in drones, or leave it empty.
4. **Paste it and send.** The tool writes the website and checks it against its own list before it says it's done.
5. **Start the local server** in the project folder:

   ```powershell
   py -m http.server 8000
   ```

   Open `http://localhost:8000` in your browser. Keep the terminal open while the show is running. The server serves
   the bundled local models to the browser; it does not receive or store your selected photo.
6. **Choose a photo** to open the crop and portrait editor. Review the drone preview, then start the show.
7. **Click the 🔊 button** for the firecracker sound. Browsers need one click before they play sound.

> 🔒 Your photo is baked into a local file on your computer. Nothing is uploaded. Don't want it public? Keep the photo and `photo.js` out of any repo you share (add them to `.gitignore`).

## 3. The controls

| Button | Key | What happens |
|---|---|---|
| 🖼 Photo | `U` | Choose a different photo (or drop one on the page) |
| **T** Name | `N` | Change the name written in drones |
| ↻ Replay | `R` | Start the show again from lift-off |
| ⬇ Save | `S` | Save the complete drone view as a PNG, whenever you press it |
| 🔊 Sound | `M` | Firecracker sound on or off |
| Tap the sky | | Jump straight to the face reveal |

## Photo editor and local AI

The editor can crop, zoom, reposition, rotate and adjust brightness and contrast before creating the drone portrait.
It detects faces locally, lets you tap a face in group photos, and uses the bundled MediaPipe Face Landmarker and
Image Segmenter models for facial features and person masks. If local AI is unavailable, the built-in face and
background-removal routines are used instead. Choose a density target from 2,400 to 10,000 points. Mobile source
images are capped at 840 px, and playback adaptively reduces rendered points when frame times fall behind.

The MediaPipe runtime and model files are in [`vendor/mediapipe`](vendor/mediapipe); the runtime license, notices,
and official model source URLs are included there. No package install, API key, photo upload, or external model
download is needed at run time. The bundled model assets make the project larger than a basic static website.

## 4. Ask for changes in plain words

| Say this | What happens |
|---|---|
| "Change the name to HAPPY BIRTHDAY PRIYA" | New drone lettering under the portrait |
| "Make the fireworks only gold" | Every burst turns gold |
| "Use more drones" | A denser, more detailed portrait |
| "Use a different photo" | The show is rebuilt from the new photo |

## 5. Tips for the best result

- **Framing:** one person, head and shoulders, face roughly in the upper middle.
- **Lighting:** an evenly lit face with clear contrast against the hair.
- **Background:** any background works (white, coloured, dark or busy). A plain one gives the cleanest silhouette.
- **Group or full-body photos:** crop to one person first.
- **Share it:** record your screen while the show plays, or press Save for a PNG.
