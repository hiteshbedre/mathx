# MathX

MathX is a fast neon addition game where spacecraft carry math problems across the screen. Enter the answer to clear every matching ship before the sky gets too crowded.

The game adapts while you play: quick correct answers raise the pace, slow clears keep the ramp gentle, and repeated misses give the player more breathing room.

Play it here: https://hiteshbedre.github.io/mathx/

## Gameplay

- Solve simple addition problems shown on moving ships.
- One answer clears all active ships with that matching result.
- Correct clears raise the pace, increase active ship pressure, and unlock harder sums when the player is ready.
- Wrong answers do not subtract points, but active ships grow bigger.
- The adaptive difficulty system watches correct hits, misses, and reaction time so both young kids and adults can stay challenged.
- The run ends when ships overload the screen or a ship grows too large.

## Controls

- Desktop: use the keyboard number keys, `Enter` to submit, `Backspace` to edit, and `P` to pause.
- Mobile: use the on-screen 3x4 keypad.
- Sound can be toggled from the in-game control panel.
- Voice input is experimental and hidden from the normal V1 flow. It can be tested with `?voiceDebug=1`.

## V1 Features

- Responsive arcade layout for desktop and mobile.
- Score, streak, rank, hit rate, and mission progress.
- Adaptive difficulty based on score, streak, clears, time, reaction speed, correct hits, and misses.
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

Run age-profile playtest agents:

```bash
npm run playtest
```

The playtest simulates 7, 10, and 15 year old player profiles with different reaction speeds, answer accuracy, number comfort, and pressure sensitivity.

## Tech

- HTML, CSS, and vanilla JavaScript.
- Static deployment on GitHub Pages.
- Node's built-in test runner for game logic tests.

## Project Status

MathX is in V1. The goal is to keep the game simple, polished, and fun before adding heavier product features.
