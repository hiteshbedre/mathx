export const RANKS = [
  { name: "Cadet", score: 0 },
  { name: "Pilot", score: 40 },
  { name: "Star Pilot", score: 100 },
  { name: "Commander", score: 180 },
  { name: "Galaxy Ace", score: 300 },
  { name: "Neon Legend", score: 450 }
];

export const MISSIONS = [
  { id: "clear5", text: "Clear 5 ships", target: 5, metric: "clears" },
  { id: "streak3", text: "Build a 3 streak", target: 3, metric: "streak" },
  { id: "combo2", text: "Clear 2 at once", target: 2, metric: "combo" },
  { id: "save1", text: "Save one giant ship", target: 1, metric: "saves" },
  { id: "score40", text: "Reach 40 points", target: 40, metric: "score" }
];

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function randomInt(min, max, random = Math.random) {
  return Math.floor(random() * (max - min + 1)) + min;
}

export function getViewportProfile(width) {
  if (width < 560) {
    return { overload: 8, minShip: 76, maxShip: 140 };
  }

  if (width < 920) {
    return { overload: 10, minShip: 84, maxShip: 156 };
  }

  return { overload: 12, minShip: 92, maxShip: 174 };
}

export function getScoreMathTier(score) {
  return Math.floor(score / 50);
}

export function getDifficulty(clears, streak = 0, elapsedSeconds = 0, score = 0) {
  const clearTier = Math.floor(clears / 8);
  const streakPressure = Math.floor(streak / 10);
  const timePressure = Math.floor(elapsedSeconds / 25);
  const pressureTier = clearTier + streakPressure + timePressure;
  const mathTier = getScoreMathTier(score);
  const sumMin = mathTier < 3 ? 2 + mathTier : 7 + mathTier;
  const sumMax = clamp(10 + mathTier * 8, 10, 100);

  return {
    tier: pressureTier,
    mathTier,
    timePressure,
    spawnMs: clamp(2200 - pressureTier * 120, 650, 2200),
    speed: 24 + pressureTier * 4.2,
    growthPerSecond: 5.8 + pressureTier * 0.6,
    targetActive: clamp(3 + Math.floor(pressureTier / 2), 3, 11),
    sumMin,
    sumMax
  };
}

export function generateAdditionProblem(difficulty, activeAnswers = [], random = Math.random) {
  const shouldShare = activeAnswers.length > 0 && random() < 0.26;
  const targetSum = shouldShare
    ? activeAnswers[randomInt(0, activeAnswers.length - 1, random)]
    : randomInt(difficulty.sumMin, difficulty.sumMax, random);
  const first = randomInt(1, Math.max(1, targetSum - 1), random);
  const second = targetSum - first;

  return {
    text: `${first} + ${second}`,
    answer: targetSum
  };
}

export function getShipSize(difficulty, profile, random = Math.random) {
  const difficultyShrink = difficulty.tier * 3.5;
  const jitter = randomInt(-8, 10, random);
  return clamp(profile.maxShip - difficultyShrink + jitter, profile.minShip, profile.maxShip);
}

export function applyAnswer(state, answer) {
  const matches = state.ships.filter((ship) => ship.state === "active" && ship.answer === answer);
  const attempts = state.attempts + 1;

  if (matches.length === 0) {
    return {
      ...state,
      attempts,
      streak: 0,
      lastCombo: 0,
      ships: state.ships.map((ship) =>
        ship.state === "active" ? { ...ship, size: ship.size + 8, bumped: true } : ship
      )
    };
  }

  const matchIds = new Set(matches.map((ship) => ship.id));
  const largestRatio = Math.max(...matches.map((ship) => ship.size / ship.dangerSize));
  const closeSave = largestRatio >= 0.72;
  const nextStreak = state.streak + 1;

  return {
    ...state,
    attempts,
    score: state.score + matches.length * 4,
    streak: nextStreak,
    bestStreak: Math.max(state.bestStreak, nextStreak),
    clears: state.clears + matches.length,
    saves: state.saves + (closeSave ? 1 : 0),
    lastCombo: matches.length,
    ships: state.ships.map((ship) =>
      matchIds.has(ship.id) ? { ...ship, state: "clearing", clearedAt: state.now } : ship
    )
  };
}

export function getRank(score) {
  return RANKS.reduce((current, rank) => (score >= rank.score ? rank : current), RANKS[0]).name;
}

export function getRankProgress(score) {
  const currentIndex = RANKS.findIndex((rank, index) => {
    const next = RANKS[index + 1];
    return !next || score < next.score;
  });
  const current = RANKS[Math.max(0, currentIndex)];
  const next = RANKS[currentIndex + 1];

  if (!next) return 100;

  return Math.round(((score - current.score) / (next.score - current.score)) * 100);
}

export function getAccuracy(clears, attempts) {
  if (attempts === 0) return 100;
  return Math.round((clears / attempts) * 100);
}

export function getMissionProgress(mission, state) {
  if (mission.metric === "clears") return state.clears;
  if (mission.metric === "streak") return state.streak;
  if (mission.metric === "combo") return state.lastCombo;
  if (mission.metric === "saves") return state.saves;
  if (mission.metric === "score") return state.score;
  return 0;
}

export function chooseMission(completedCount) {
  return MISSIONS[completedCount % MISSIONS.length];
}

export function getFeedback({ matches, closeSave = false, missionComplete = false }) {
  if (missionComplete) return "Mission complete";
  if (closeSave && matches > 1) return "Combo rescue";
  if (closeSave) return "Whoa, close save";
  if (matches >= 3) return "Mega clear";
  if (matches === 2) return "Combo clear";
  if (matches === 1) return "Clean hit";
  return "Try another number";
}
