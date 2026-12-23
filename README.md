# MathX

MathX is a fast neon addition game where spacecraft carry math problems across the screen. Enter the answer to clear every matching ship before the sky gets too crowded.

Play it here: https://hiteshbedre.github.io/mathx/

## Gameplay

- Solve simple addition problems shown on moving ships.
- One answer clears all active ships with that matching result.
- Correct clears raise the pace, increase active ship pressure, and unlock harder sums.
- Wrong answers do not subtract points, but active ships grow bigger.
- The run ends when ships overload the screen or a ship grows too large.

## Controls

- Desktop: use the keyboard number keys, `Enter` to submit, `Backspace` to edit, and `P` to pause.
- Mobile: use the on-screen 3x4 keypad.
- Sound can be toggled from the in-game control panel.

## V1 Features

- Responsive arcade layout for desktop and mobile.
- Score, streak, rank, accuracy, and mission progress.
- Difficulty scaling based on score, streak, clears, and time.
- Mobile-first play controls with a phone-style keypad.
- Desktop-focused controls without an on-screen keypad.
- Local best score saved in the browser.
- Web Audio sound effects with no external assets.

## Local Development

```bash
npm run dev
```

Open `http://localhost:5173/`.

Run tests:

```bash
npm test
```

## Tech

- HTML, CSS, and vanilla JavaScript.
- Static deployment on GitHub Pages.
- Node's built-in test runner for game logic tests.

## Project Status

MathX is in V1. The goal is to keep the game simple, polished, and fun before adding heavier product features.
