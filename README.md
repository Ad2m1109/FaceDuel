# Face Sword Fight

A two-player real-life sword duel game controlled by head movement through the phone's front camera.

Two players stand side-by-side in profile in front of a landscape-oriented phone. The camera tracks their head movements and translates them into sword thrusts. Land a hit to deal damage. First to reduce the opponent to 0 HP wins.

## How to Play

### Setup

1. Place your phone **horizontally (landscape)** on a stable surface
2. Two players stand **side-by-side in front of the camera, facing each other in profile**
3. Player 1 is on the **left**, Player 2 is on the **right** (from the screen's perspective)

```
         LANDSCAPE PHONE CAMERA

    P1  →   ⚔️        ⚔️   ←  P2
    Player 1                  Player 2
```

### Controls

| Action | Movement |
|--------|----------|
| **Attack (thrust)** | Move your head **forward** toward your opponent |
| **Aim up/down** | Move your head **up or down** |

- Forward movement must be deliberate to trigger an attack (prevents accidental hits)
- Each attack has a brief cooldown (~550ms) to prevent spam
- The sword animates with a thrust motion when attacking

### Rules

- Each player starts with **3 HP**
- A successful sword thrust deals **1 damage**
- When HP reaches **0**, the other player wins
- Hit **PLAY AGAIN** to restart

## Project Structure

```
noises/
├── index.html          # Main HTML entry point
├── css/
│   └── style.css       # All styles (layout, screens, UI, animations)
├── js/
│   └── game.js         # Game logic (detection, combat, rendering)
└── README.md
```

## Tech Stack

- **HTML5** - Page structure
- **CSS3** - Styling, animations, responsive layout
- **JavaScript (ES Modules)** - Game logic
- **MediaPipe Face Landmarker** - Real-time face detection via CDN
- **HTML Canvas** - Character and sword rendering
- **Web Audio API** - Hit sound effects (synthesized, no files)
- **Browser Camera API** (`getUserMedia`) - Front camera access

No build tools, no frameworks, no backend, no dependencies to install.

## Running locally

The game requires an HTTP server (not `file://`) because it uses ES module imports and camera access.

### Option 1: Python

```bash
cd noises
python3 -m http.server 8000
```

Open `http://localhost:8000` on a phone with a front camera.

### Option 2: Node.js

```bash
npx serve .
```

### Option 3: VS Code

Install the **Live Server** extension, then right-click `index.html` > "Open with Live Server".

## Browser Requirements

- Modern mobile browser (Chrome, Safari, Firefox)
- Front-facing camera
- HTTPS or localhost (camera requires secure context)

## Privacy

- All camera processing happens **entirely on-device** in the browser
- No data is uploaded, stored, or transmitted
- No facial recognition is used - only face position and movement are tracked
- Camera feed stays in the browser and never leaves the device

## Game Architecture

### Detection Phase

1. MediaPipe Face Landmarker detects up to 2 faces per frame
2. Faces are sorted by horizontal position and assigned to Player 1 (left) and Player 2 (right)
3. A 800ms grace period prevents game interruption if tracking is briefly lost

### Combat Phase

1. Head displacement from the neutral position (captured at countdown start) is tracked
2. Forward movement exceeding a threshold triggers a sword thrust animation
3. The thrust extends the sword toward the opponent over 180ms then retracts
4. Hit detection checks if the sword tip reaches the opponent's body area
5. Vertical head movement controls sword angle for aiming

### Rendering

- Camera feed is displayed as the background (mirrored for natural feel)
- Characters are drawn as simple profile stick figures with colored bodies
- Swords are drawn as blade polygons with guard details
- Hit sparks and flash effects provide visual feedback
- HP bars are displayed both in the UI overlay and above each character
