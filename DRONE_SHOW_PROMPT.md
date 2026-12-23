# Drone show: one prompt for any AI coding tool

Works in Claude Code, Google Antigravity, OpenAI Codex, Cursor, Windsurf, GitHub Copilot or any AI coding agent.

**How to use it**
1. Make a new empty folder and put your photo in it (for example `me.jpg`). A head-and-shoulders photo works best.
2. Open the folder in your AI coding tool.
3. Copy everything inside the box below, change `YOUR NAME` on the first lines (or leave it empty), paste it, and send.
4. When it's done, open `index.html`. Click the speaker icon for the firecracker sound.

---

````text
Build me a "Drone show" website from my photo in this folder.

MY INPUTS
- Photo: the image file in this folder (if there are several, use the one I mention, else the only/first image).
- Name to write in drones under my portrait: YOUR NAME   (if empty, show no name)

WHAT IT IS
A full-screen night scene: thousands of tiny glowing drones rise from behind a city skyline, swirl into a turning
globe, then fly into my face and hold it like real drone-show footage, with my name written in drones underneath and
fireworks (with firecracker sound) bursting around. It must look like REAL drone footage, not a photo or a filter.

HARD RULES
- Plain HTML + CSS + JavaScript only, drawn on one <canvas>. No libraries, no frameworks, no build step, no internet,
  no API calls, no uploads. Everything runs locally; my photo never leaves my computer.
- Files: index.html, style.css, drone-show.js, and photo.js.
- photo.js embeds my photo as a base64 data URL: window.PHOTO_SRC = "data:image/jpeg;base64,...". Generate it with a
  small script (Node or Python), not by hand. Browsers block reading pixels from a local image file, so this embed is
  what makes index.html work by simply double-clicking it. If there's no photo, the page shows a welcome screen
  instead (see UI). Also accept ?photo=<url> and ?name=<text> in the address.
- Keep every number below; they were tuned by testing. Comment the code in plain English.
- Smooth on laptops and phones (aim for 60 fps). Draw at devicePixelRatio (max 2). Rebuild on window resize.

1. THE SCENE
- Sky: vertical gradient #010207 (top) to #0a0b1a (at the skyline), repainted every frame (no trails).
- Skyline along the bottom, pre-rendered once to an offscreen canvas and drawn on top of everything each frame:
  base line at 96.5% of the height ("horizon"). Buildings side by side with widths (18 + rand*55) * clamp(W/1100,
  0.45, 1) px and heights H*(0.03 + rand*rand*(W>H ? 0.10 : 0.07)), colour #030306; 12% get a 2px antenna of height
  2.5% H; windows on a 6x7 px grid, 6% lit as 2x2 px dots in rgba(255, 190-240, 120, 0.25-0.6). Behind the
  buildings a faint city glow: a linear gradient from 80% H to the base, rgba(70,35,90,0) to rgba(90,45,80,0.45).
  Solid black below the base. No people, no river.

2. READING ANY PHOTO (must work for any background, skin tone and exposure)
Work on a small copy of the photo, 360 px wide (keep aspect).
a) Background removal: learn the background's colours from the photo's TOP 3 rows and the outer 3 columns of the
   upper 62% (people usually touch the bottom edge). Run k-means (k=4, 10 iterations) on those samples and drop
   clusters with under 10% of the samples. For each pixel, bgDist = RGB distance to the nearest cluster.
   Tolerance tol = clamp(spread*1.6 + 16, 24, 72) where spread = the 85th percentile of the samples' bgDist.
   Transparent pixels (alpha < 128) are background. Flood-fill from all four borders through pixels with
   bgDist < tol, never entering a protected oval (first pass: centred at 50% x, 42% y, radii 13% W and 18% H;
   final pass: 1.2x the face oval). Keep only the largest connected piece. If less than 5% or more than 92% of the
   photo remains, treat it as "can't separate" and use a soft head-and-shoulders oval around the face instead.
b) Face finding: skin test in YCbCr space (works for light and dark skin):
     Y = .299r+.587g+.114b, Cb = 128-.1687r-.3313g+.5b, Cr = 128+.5r-.4187g-.0813b,
     skin if Y > 30 and 136 < Cr < 178 and 80 < Cb < 132 and r > b.
   Inside the subject, keep only skin pixels brighter than 0.55 x the 90th percentile skin brightness (drops brown
   hair). If the photo has almost no colour (mean max-min channel < 16, i.e. black-and-white), use instead the
   pixels brighter than the 62nd percentile in the upper 70% of the subject. Find connected blobs (min size
   max(30 px, 0.04% of the image)). Score each: sqrt(area) x shape (aspect h/w within 0.7-3 → 1 else 0.35; fill
   ratio >0.4 → 1, >0.25 → 0.6, else 0.3) x 0.12 if it touches the image edge x 0.1 if larger than 25% of the image
   x centrality x closeness to the top of the subject. Take the best blob; size the face from its TOP 45% of rows
   (before it widens into neck, shoulders or a hand): face width = 70th percentile row width, height = 1.32 x width,
   centred on those rows, starting 0.08 x width above the blob top. Face oval = that box, radii x1.06.
c) Small person (face height < 24% and width < 26% of the frame, e.g. full-body or group photo): crop the ORIGINAL
   photo to 3.6 face-widths x 3.3 face-heights around the face (starting 0.75 face-heights above it) and redo (a)
   and (b) once on the crop.
d) Exposure: inside the subject, stretch brightness so the 2nd percentile → 0 and the 98.5th → 1, then apply a
   gamma that puts the face's 60th-percentile brightness at 0.66. Scale each pixel's RGB by newL/oldL (keeps hue).
   This makes dark, bright, low-contrast and black-and-white photos all give a bright, clear face.
e) Skin map: a pixel is skin if its RGB distance to the face's average colour (centre half of the face oval) is
   < 62 and its brightness > 0.6 x the face brightness. FACE_L = max(0.3, face brightness).
f) Bust shape: keep subject pixels with y < AH*0.985 - AH*0.06*dx^2 (dx = (x - faceCentreX)/(AW/2)), so the photo's
   straight bottom becomes a gentle curve with rounded shoulders.

3. LAYOUT
- textH = name ? min(H*0.06, W*0.1) : 0; gap = name ? H*0.02 : 0.
- room = horizon - H*(W>H ? 0.14 : 0.11). scale = min(W*0.9/AW, (room - textH - gap)/AH).
- Laptop (W>H): the portrait hovers just above the skyline (top = spare - H*0.04); phone: upper middle
  (top = spare*0.45), where spare = room - portraitHeight - gap - textH; top >= 2.5% H. Centred horizontally.

4. THE DRONES (the look of real drone footage)
- Spacing sp = max(5, sqrt(skinArea*scale^2 / (2400*0.62*clamp(portraitWidth/900, 0.6, 1)))) px, where skinArea =
  bust pixels that are in the face oval or skin. Colour patch radius rad = max(1, round(sp/scale*0.4)) photo px.
- Place drones in this order, never closer than the given distance to an existing drone (use a spatial hash):
  1) Silhouette: drones spaced evenly (min 0.92*sp) along the REAL edge of the subject against the background (not
     along the bust's bottom curve); take each one's colour from a point 2.2*rad inside the edge (no bright rim).
  2) Skin FILL: a clean, even hex grid (row step sp*0.866, odd rows shifted sp/2), min distance 0.62*sp, only where
     the spot is face or skin (face oval, or more than half of the patch is skin).
  3) Hair and clothes as LINES (never filled): on non-skin bust pixels compute the brightness gradient of a 3x3
     blurred copy; take the strongest 38% (cut at the 62nd percentile), strongest first, and add a drone wherever
     there's none within 0.98*sp. This draws strands like real drone line-art.
- Face clarity: on the face, a spot becomes a GAP (no drone) if more than 30% of its patch is darker than
  FACE_L*0.38, or its brightness is below 80% of the 17x17 local average (use an integral image), except lips
  (hue < 15 or > 335, saturation > 0.3). Also a gap if the face brightness L < FACE_L*0.6. This draws the eyes,
  brows, nostrils and smile.
- Colours (like an ASCII-art portrait, rich and bright), from the patch's average photo colour (r,g,b):
    tint c = (r*1.35+30, g*1.35+20, b*1.35+25); push channels away from their mean by 1.45x (min 0); scale so the
    largest channel = 255.
    Skin/face drones: multiply by v = min(1, 0.5 + 0.7*L^0.9).
    Hair/clothes line drones: c*0.62 + 255*0.3 (lifted toward white so lines read clearly).
- Dot: a solid vector circle (ctx.arc) of radius R = max(1.4, sp*0.2) in its colour, plus a centre circle of radius
  R*0.58 in the colour mixed 70% toward white. No glow, no shadow, no blur, never a scaled image. Normal blending.
- Subtle fade: in the portrait, alpha x (0.12 + 0.88*smoothstep((AH*0.985 - y)/(AH*0.2))), so the bottom dissolves.
- Name: a single-stroke drone font (below), drones evenly spaced along each stroke every 0.78 font units
  (1 unit = textH/6; letters 4x6 units with 1.6 units between; shrink to fit 82% of the width), duplicates closer
  than 0.7 steps removed, colour (255,196,140). Never fill a font and sample it on a grid (looks like an LED sign).
  Glyph polylines in a 4x6 box (y down):
    O_=[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]]  P_=[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]]
    A [[0,6],[2,0],[4,6]] [[.7,4],[3.3,4]] | B [[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]] [[3,3],[4,4],[4,5],[3,6],[0,6]]
    C [[4,1],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5]] | D [[0,0],[0,6],[2.5,6],[4,4.5],[4,1.5],[2.5,0],[0,0]]
    E [[4,0],[0,0],[0,6],[4,6]] [[0,3],[3,3]] | F [[4,0],[0,0],[0,6]] [[0,3],[3,3]]
    G [[4,1],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5],[4,3.5],[2.5,3.5]] | H [[0,0],[0,6]] [[4,0],[4,6]] [[0,3],[4,3]]
    I [[1,0],[3,0]] [[2,0],[2,6]] [[1,6],[3,6]] | J [[4,0],[4,5],[3,6],[1,6],[0,5]]
    K [[0,0],[0,6]] [[4,0],[0,3.5]] [[1.3,2.6],[4,6]] | L [[0,0],[0,6],[4,6]] | M [[0,6],[0,0],[2,3],[4,0],[4,6]]
    N [[0,6],[0,0],[4,6],[4,0]] | O O_ | P P_ | Q O_ [[2.5,4.5],[4,6]] | R P_ [[2,3],[4,6]]
    S [[4,1],[3,0],[1,0],[0,1],[0,2],[1,3],[3,3],[4,4],[4,5],[3,6],[1,6],[0,5]] | T [[0,0],[4,0]] [[2,0],[2,6]]
    U [[0,0],[0,5],[1,6],[3,6],[4,5],[4,0]] | V [[0,0],[2,6],[4,0]] | W [[0,0],[1,6],[2,3],[3,6],[4,0]]
    X [[0,0],[4,6]] [[4,0],[0,6]] | Y [[0,0],[2,3],[4,0]] [[2,3],[2,6]] | Z [[0,0],[4,0],[0,6],[4,6]]
    0 O_ | 1 [[1,1],[2,0],[2,6]] [[1,6],[3,6]] | 2 [[0,1],[1,0],[3,0],[4,1],[4,2],[0,6],[4,6]]
    3 [[0,1],[1,0],[3,0],[4,1],[4,2],[3,3],[1.5,3]] [[3,3],[4,4],[4,5],[3,6],[1,6],[0,5]] | 4 [[3,6],[3,0],[0,4],[4,4]]
    5 [[4,0],[0,0],[0,3],[3,3],[4,4],[4,5],[3,6],[0,6]] | 6 [[4,.5],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5],[4,4],[3,3],[0,3]]
    7 [[0,0],[4,0],[1.5,6]] | 8 [[1,3],[0,2],[0,1],[1,0],[3,0],[4,1],[4,2],[3,3],[1,3],[0,4],[0,5],[1,6],[3,6],[4,5],[4,4],[3,3]]
    9 [[4,3],[1,3],[0,2],[0,1],[1,0],[3,0],[4,1],[4,5],[3,6],[1,6]] | - [[1,3],[3,3]] | ! [[2,0],[2,4.2]] [[2,6],[2,6]]
    . [[2,6],[2,6]] | ♥ [[2,6],[0,3],[0,1],[1,0],[2,1],[3,0],[4,1],[4,3],[2,6]]   (uppercase the name, max 24 chars)

5. THE SHOW (a 27 s loop; every position and brightness must be continuous across phase changes, nothing jumps)
- Each drone has: a launch spot behind the skyline (sorted left to right by its target x, 10 rows: x = 6% W +
  col/cols*88% W, y = 97.5% H + row*0.16% H), a globe point, its portrait target, and a random stagger d in [0, 0.22].
- Globe: a Fibonacci sphere (N points, y from top to bottom). Give each drone the sphere point that sits where it
  sits in the picture: split both sorted-by-y lists into round(sqrt(N)/1.4) bands, sort each band by x, pair them.
  Centre = portrait centre (47% down the portrait+name block), radius = 0.4*min(width, block height). Rotate about
  the vertical axis; perspective 1/(1.6 - z*0.5), x/y scaled 1.25; brightness 0.35 + 0.65*(z+1)/2 (far side dimmer).
  Rotation = 2π*(smootherstep((t-1.5)/6.5) + smootherstep((t-19.6)/6.5)): exactly one turn each time it forms.
- Easing: smootherstep s(x)=x^3(x(6x-15)+10), per drone q = s(clamp(((t-t0)/(t1-t0) - d)/(1 - d))).
- Timeline (t = seconds in the loop):
    0-1.2     lights on at the launch spots (alpha 0.5 * s(clamp((t - d*2.5)/0.5)))
    1.2-4     lift off into the globe
    4-4.8     the globe turns
    4.8-8.3   globe → my face (the portrait is fully formed at 8.3 s)
    8.3-19.3  hold the portrait
    19.3-22.8 portrait → globe
    22.8-26.2 globe → launch spots, lights fade out over 26-27 s
- Alive while holding (no mouse needed): breathing (scale 1 + 0.007*sin(2πt/4.8) about the bottom-centre of the face,
  plus a lift of -0.3% of the portrait height); hair sway for hair drones (non-face, dark): weight = how far down from
  the top of the head (0..1) x smoothstep of distance outside the face oval, dx = w*(3.4*sin(1.1t - y*0.011) +
  sin(2.3t + y*0.03)) + w*side*1.1*sin(0.55t - y*0.0055), dy = w*0.6*sin(1.1t - y*0.011 + 1.3); blinking: find eye
  drones (face, upper 12-50% of the face box, patch has both dark and eye-white pixels); at loop times
  T mod 15.5 = 1.2, 5.1, 5.45 (double blink), 9.6, 13.4, for 0.26 s, fade them to the average skin colour
  (b = sin(π*u)^0.7); dark eye spots get a hidden drone that only lights up as eyelid while blinking.
- Clicking the sky jumps straight to the reveal (t = 4.8). Replay restarts at 0.

6. FIREWORKS (drawn behind the drones, additive blending, never on the face)
- Rockets rise from the skyline to a random spot (x 4-96% W, y 8-80% of the horizon), re-picked up to 30 times to
  avoid a box around the portrait (padding 10% of the short side); flight 0.9-1.5 s with ease-out, drawn as a short
  streak rgba(255,220,180,0.8). Launch every 0.9-2.2 s, every 0.3-0.8 s (sometimes two) while t is 6-20 s.
- Burst: 110-190 sparks, speed min(W,H)*(0.2-0.32); 30% are rings (all the same speed); 18% are gold willows
  (255,200,120), life 2.6-3.6 s, drag 1.6; others life 1.3-2.2 s, drag 1.1, hue from one palette [[0,30],[45,55],
  [120,160],[190,210],[280,320],[330,350]] at hsl(h,100%,64%). Gravity H*0.09 per s². Each spark is a 1.8 px round
  line from its position minus 0.07 s of velocity; alpha (1-life/max)^1.5, crackling (0.6+0.4 sin(40*life)) after
  60% of its life. A soft radial flash (radius 0.32*min(W,H), alpha 0.22 fading over 0.6 s) at each burst.

7. FIRECRACKER SOUND (Web Audio API, synthesized live, no sound files)
- Master gain 0.7 through a compressor (threshold -16, ratio 6); a 2 s white-noise buffer.
- Launch: 55% get a sine whistle sliding from 700-1000 Hz to 1800-2700 Hz over the flight (gain 0.035), plus a
  band-pass noise hiss 2.5→5 kHz (gain 0.05).
- Burst (delayed 0.04-0.22 s, farther = later and quieter): a sine thump 95→38 Hz over 0.45 s; a low-pass noise
  rumble 1200→160 Hz over 1.2-2 s; a 0.12 s high-pass noise crack. Willows (and 35% of others) crackle: 26-56 tiny
  12-32 ms high-pass noise pops spread over 1.1 s, starting 0.8 s (willows 1.4 s) after the burst.
- Pan every sound left/right by its x position. Sound starts OFF (browsers need a click); remember the choice in
  localStorage and resume on the next click if it was on.

8. UI
- A bottom-centre control bar: a glass pill (rgba(10,10,18,0.45), 1px rgba(255,255,255,0.1) border, blur 10px,
  8px padding, 10px gaps) of 42px round buttons (rgba(255,255,255,0.08), hover 0.2) with 21px FILLED WHITE SVG icons
  and NO text: photo, name, replay, save, sound. Tooltips via title + aria-label. The bar fades out 2.8 s after the
  last mouse move/tap and comes back on movement. Keyboard: U photo, N name, R replay, S save, M sound.
  Icons (Material Icons, Apache-2.0, viewBox 0 0 24 24):
    photo   M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z
    name    M2.5 4v3h5v12h3V7h5V4h-13zm19 5h-9v3h3v7h3v-7h3V9z
    replay  M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z
    save    M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z
    sound on  M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z
    sound off M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z
- Photo button / drag-and-drop: load any image via FileReader (data URL) and rebuild the show.
- Name button: a prompt for the name (empty = none), saved in localStorage, rebuilt instantly.
- Save: ALWAYS downloads the complete drone view, whatever moment is on screen: render one frame of the held
  portrait (t = 14 s, eyes open) with the name, a ring of 6 silent, freshly made bursts around the portrait advanced
  ~0.55 s so they're open, and the skyline; save as "<name>-drone-show.png"; then restore the live show exactly.
- Welcome screen (only when there's no photo): centred title "Drone Show Portrait", a line saying it turns a photo
  into a drone light show and the photo stays on the computer, an optional name input, a white "Choose a photo"
  pill button, and "or drop one anywhere on this page". The sky, skyline and fireworks run behind it.
- Page title: "Drone show".

9. CHECK BEFORE YOU FINISH
Open the page (start a local server if your tool needs one), and confirm in the browser or with screenshots:
- the portrait is fully formed at about 8.3 s; the globe turns smoothly; nothing jumps between phases;
- the face is a dense grid of sharp dots with the eyes, brows and smile as gaps; hair is lines of drones; no straight
  line or border along the bottom; my name is in single-stroke drone letters;
- fireworks never cover the face; the sound button toggles sound; Save downloads the full view at any moment;
- it also works with a different photo (try a coloured background, a darker or black-and-white photo);
- no console errors, smooth on a phone-sized window too.
Then tell me how to open it.
````

---

**Tips:** a head-and-shoulders photo, face evenly lit, works best. For group or full-body photos, crop to one person
first. You can change the name any time with the **T** button, or add `?name=YOURNAME` to the page address.
