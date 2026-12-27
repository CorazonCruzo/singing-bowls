# Singing Bowls

**[Play online](https://singing-bowls.chestnykh.net/)** · [Русская версия](README.ru.md)

A browser instrument for one, two or three singing bowls. Strike the rim, draw a circle to sustain a note, then lay a hand on the bowl to quiet it. The reflections on the water move with the sound.

**[Download the standalone instrument](dist/singing-bowls.html)** using GitHub’s **Download raw file** button. Open the saved HTML file in a modern browser. If you have the repository, you can also open [index.html](index.html) directly. Both work offline, including over `file://`. There is no installation, account, microphone or permission prompt.

![A bronze singing bowl on a wooden terrace overlooking Phewa Lake](docs/himalaya.webp)

[Hear a 17-second example with the original v1 voice](dist/gestures.wav) · [Watch a silent 22-second tour](docs/glance.mp4) · [See the phone view](docs/himalaya-mobile.webp)

## Try it

1. Tap near the rim. Listen to the note fade. Strike again while the first note is still ringing.
2. Hold the rim for half a second, then let go. For a wider swing, pull the mallet outwards and bring it back. You can also take hold of the wooden handle.
3. Draw small circles around the centre. The mallet follows the rim. After the first click, try scrolling over the bowl with a trackpad or mouse wheel.
4. Open **Water**, empty the bowl and play again. Refill it and compare the overtones. Switch between suede, wood and felt under **Mallet**.
5. Choose **Bowls → Three → Horizon**. The frequencies are 144, 216 and 288 Hz. Set the viewing angle to **Overhead** to see three engraved designs on the bottoms of the bowls, a lotus, an endless knot, and a crescent with stars.

Headphones help with the lowest notes. To stop all the bowls, press **Silence** or the space bar.

## Ways to play

| Mode | What happens |
| --- | --- |
| **Play** | Tune the bowls yourself or pick one of ten harmonies. Tap the note under a bowl to try a pitch, enter a frequency from 60 to 1100 Hz or start sustained singing. The ≈ sign marks a pitch between notes. |
| **Together** | Play a phrase and wait two seconds. The bowls answer a little more slowly. Join in at any time. Press ∞ to let them develop your last three phrases. |
| **Listen** | Choose one of six sessions, try a 30-second preview or set a duration. The bowls play on their own. You can pause and resume with the space bar. |
| **Presence** | In Play, open Menu → Presence. For ten minutes you choose when to strike. The light fades with the sound and returns with the next stroke. |

On a narrow screen the mode buttons move into **Menu**. **Tune by ear** lets you compare five pairs of sounds and keep the settings you prefer. [Resonance](dist/echo.html) is a separate listening experiment with an echo and two variations on the same phrase.

### Hands, keys and viewpoint

- Hold the centre of a sounding bowl for up to a second and a half to damp it. Release early to leave some resonance.
- Press **1–3** to strike, hold **Shift** for a soft stroke or hold a number key to make a bowl sing. With a keyboard you can also focus a bowl with **Tab** and strike with **Enter**.
- The first view is seated at **21°** above the rim plane. The mountain button opens **Setting**. The viewing angle runs from 16° to 86° in half-degree steps. Changing it centres the bowls and resets zoom. Earlier saved angles, including 20° and 30°, are preserved.
- Drag the background in 3D to look around. Hold **Shift** to start a drag over a bowl. Use the arrow keys to turn, **+** and **−** to zoom and **Home** to return to the instrument.
- On a trackpad, slide two fingers vertically over the background to change the viewing angle or horizontally to turn. Pinch anywhere on the scene to zoom. On a touchscreen, start the pinch on the background.
- With a mouse, drag vertically with the right button or use **Shift + wheel** to change the angle. Zoom with the wheel over the background or **Ctrl/Cmd + wheel** anywhere on the scene. Scrolling over a bowl still makes it sing.
- In **Listen**, open **Menu → Setting** to turn on **Gentle camera sway** for listening sessions.
- Choose [Phewa Lake](docs/day.webp), [Annapurna](docs/annapurna.webp) or darkness. Automatic lighting follows the device clock without using your location.

## Languages

English · Русский · Español · Deutsch · Français · Português · 日本語 · 中文 · Ελληνικά

Choose **Menu → Language** in the instrument or **? → Language** in Resonance. Switching languages leaves the performance running. Both pages check `?lang=` first, then your explicit choice in `bowls2.lang`, then the browser’s preferred languages. Regional tags such as `pt-BR`, `zh-TW` and `es-MX` use their base language. English is the fallback. For example, open `singing-bowls.html?lang=fr` for French.

Note names, octave marks, decimal separators and recording times follow the selected language. German uses H for B natural. Russian, Spanish, French, Portuguese and Greek use solfège. Saved names stay as written. A postcard keeps the language used when it was exported.

## Record, keep and share

Press **Record** before playing and the square to finish. Play and Together capture up to three minutes, 600 strikes or 10,999 events, whichever comes first. In Listen and Presence the bookmark saves up to the first 30 minutes. Recordings store the gestures and the sound settings at each event. Volume changes, tuning previews and the sound of pouring are omitted.

- **Menu → Saved** holds recordings and bowl sets in this browser. IndexedDB stores individual entries, with localStorage as a fallback. Old recordings without a model identifier still play with the original voice.
- **Export archive** backs up recordings, sets, sound preferences and session ratings in a JSON file. **Import archive** merges the contents. Export before moving the HTML file, clearing browser data or leaving a private session.
- **Share** creates a small standalone HTML postcard with a player or a stereo WAV file (32 kHz, 16 bit). On HTTP or HTTPS, short recordings can also travel in the URL fragment. A link needs access to the same site. A postcard works by itself.

## How it works

Web Audio synthesizes the sound in the browser. Each strike has its own decay. The first five pairs of resonance frequencies for each bowl come from published measurements. The higher pairs of the second voice are extrapolated. Levels, damping, the response to water and the feel of the mallet are design choices. Session descriptions express musical intentions. They make no claims about health effects.

WebGL 2 renders the terrace, bowls and water. Slow waves and the faster ripples near the rim are modelled separately. The shortest wavelengths are enlarged threefold for visibility. If WebGL 2 is unavailable, a Canvas 2D view uses prepared images with simpler water and a stationary landscape. Web Audio is required for sound. Background playback depends on the browser and operating system. Lock-screen behaviour on iPhone has not been verified.

See [the sound model](MUSIC.md) and [the rendering notes](art.md) in Russian. The [blind voice comparison](checks/compare-v1-v2.html) runs locally.

## Build and test

The checked-in pages are ready to use. To rebuild them, run these commands from the repository root with Python 3. The build uses the standard library and the assets already in the repository.

```sh
python3 build.py
python3 lab/build.py
```

The first command updates `assets/palette.js` and `dist/singing-bowls.html`. The second builds `dist/echo.html` from the shared scene and the lab controls. For an optional local preview, `python3 preview.py` serves `dist/` on port 5297.

The tests use Node.js 22 or newer. The final command also needs Chromium and the `timeout` utility. It runs headless with audio muted. No package installation is required.

```sh
node checks/score.test.cjs
node checks/scene.test.cjs
node checks/handle.test.cjs
node checks/v1-audio.test.cjs
node checks/slice0.test.cjs
node checks/slice1.test.cjs
node checks/slice2.test.cjs
node checks/slice3.test.cjs
node checks/slice4.test.cjs
node checks/cymatics.test.cjs
node checks/i18n.test.cjs
timeout 240 node checks/browser.test.cjs
```

The suite checks gesture recognition, camera projection, water physics, audio scheduling, the frozen v1 call log, storage, sharing and all nine locales. [The audio test](checks/audio.html) also compares the analytical model to the rendered sound and checks the seams of blockwise WAV exports.

The heading font is a 23,280-byte subset of Noto Serif. Regenerating it requires the original font and `woff2_compress`. Japanese and Chinese use local system fonts. The compact Three.js geometry bundle is already in `vendor/`.

```sh
python3 vendor/noto-serif.py /usr/share/fonts/noto/NotoSerif-Regular.ttf
```

The standalone pages keep their images inline. In a Chromium measurement on 2026-12-23, lazy decoding saved 20–60 ms of a 730 ms start with fourfold CPU throttling. Both editions keep a single loading path.

## License

Copyright © 2026 Anastasiia Chestnykh. This is a **source-available, noncommercial** project. Two licenses cover different parts of the repository.

- **Original source code** is under the [PolyForm Noncommercial License 1.0.0](LICENSE). See its permitted purposes and distribution requirements.
- **Visual assets, panoramas and media** in `assets/` and `docs/` are under [CC BY-NC-SA 4.0 International](LICENSE-ASSETS). Give credit, link the license, identify changes and share adaptations under the applicable ShareAlike terms. Use is noncommercial.

Commercial use of the project requires separate permission from the rights holder. The bundled third-party components keep their own licenses. Three.js geometry is under [MIT](vendor/three.LICENSE) and Noto Serif under [SIL Open Font License 1.1](vendor/noto-serif.LICENSE).
