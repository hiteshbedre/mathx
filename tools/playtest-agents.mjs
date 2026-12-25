import {
  applyAnswer,
  createPerformanceProfile,
  generateAdditionProblem,
  getDifficulty,
  getShipSize,
  getViewportProfile,
  updatePerformanceProfile
} from "../src/gameLogic.js";

const GAME_OVER_RATIO = 0.85;
const CLEAR_ANIMATION_MS = 520;
const STEP_MS = 100;
const RUNS_PER_AGENT = 24;
const RUN_DURATION_MS = 90_000;

const AGENTS = [
  {
    name: "Age 7",
    viewportWidth: 390,
    viewportHeight: 690,
    reactionMs: 4700,
    reactionJitter: 1800,
    accuracy: 0.74,
    maxComfortAnswer: 14,
    pressureSensitivity: 0.12,
    numberPenalty: 0.1,
    targetAccuracy: 0.68
  },
  {
    name: "Age 10",
    viewportWidth: 430,
    viewportHeight: 760,
    reactionMs: 3300,
    reactionJitter: 1300,
    accuracy: 0.85,
    maxComfortAnswer: 36,
    pressureSensitivity: 0.08,
    numberPenalty: 0.06,
    targetAccuracy: 0.78
  },
  {
    name: "Age 15",
    viewportWidth: 920,
    viewportHeight: 680,
    reactionMs: 2100,
    reactionJitter: 850,
    accuracy: 0.93,
    maxComfortAnswer: 80,
    pressureSensitivity: 0.045,
    numberPenalty: 0.03,
    targetAccuracy: 0.86
  }
];

function mulberry32(seed) {
  return function random() {
    seed += 0x6d2b79f5;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function randomBetween(random, min, max) {
  return min + random() * (max - min);
}

function median(values) {
  const sorted = [...values].sort((first, second) => first - second);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function average(values) {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function percentile(values, target) {
  const sorted = [...values].sort((first, second) => first - second);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((target / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function createState() {
  return {
    now: 0,
    startTime: 0,
    score: 0,
    streak: 0,
    bestStreak: 0,
    clears: 0,
    attempts: 0,
    correctAttempts: 0,
    saves: 0,
    lastCombo: 0,
    lastSpawn: -Infinity,
    performance: createPerformanceProfile(),
    ships: []
  };
}

function getActiveShips(state) {
  return state.ships.filter((ship) => ship.state === "active");
}

function getElapsedSeconds(state) {
  return Math.max(0, (state.now - state.startTime) / 1000);
}

function getAverageReactionMs(state, matches) {
  if (matches.length === 0) return null;
  return average(matches.map((ship) => state.now - ship.spawnedAt));
}

function spawnShip({ state, agent, shipId, random }) {
  const profile = getViewportProfile(agent.viewportWidth);
  const difficulty = getDifficulty(
    state.clears,
    state.streak,
    getElapsedSeconds(state),
    state.score,
    state.performance
  );
  const activeAnswers = getActiveShips(state).map((ship) => ship.answer);
  const problem = generateAdditionProblem(difficulty, activeAnswers, random);
  const size = getShipSize(difficulty, profile, random);

  state.ships.push({
    id: shipId,
    ...problem,
    state: "active",
    size,
    dangerSize: agent.viewportWidth * GAME_OVER_RATIO,
    spawnedAt: state.now,
    clearedAt: 0
  });
  state.lastSpawn = state.now;
}

function updateShips({ state, difficulty }) {
  const growth = difficulty.growthPerSecond * (STEP_MS / 1000);

  state.ships = state.ships
    .map((ship) => {
      if (ship.state === "clearing") {
        return state.now - ship.clearedAt > CLEAR_ANIMATION_MS ? { ...ship, state: "removed" } : ship;
      }

      return { ...ship, size: ship.size + growth };
    })
    .filter((ship) => ship.state !== "removed");
}

function chooseTarget(state) {
  return getActiveShips(state).reduce((largest, ship) => {
    if (!largest) return ship;
    return ship.size / ship.dangerSize > largest.size / largest.dangerSize ? ship : largest;
  }, null);
}

function scheduleDecision({ state, agent, random }) {
  const target = chooseTarget(state);
  if (!target) return null;

  const activeCount = getActiveShips(state).length;
  const answerPressure = Math.max(0, target.answer - agent.maxComfortAnswer);
  const pressureDelay = Math.max(0, activeCount - 3) * agent.reactionMs * 0.16;
  const numberDelay = answerPressure * 28;
  const jitter = randomBetween(random, -agent.reactionJitter, agent.reactionJitter);
  const delay = Math.max(650, agent.reactionMs + pressureDelay + numberDelay + jitter);

  return {
    dueAt: state.now + delay,
    targetId: target.id
  };
}

function getSubmittedAnswer({ state, agent, decision, random }) {
  const activeShips = getActiveShips(state);
  const target = activeShips.find((ship) => ship.id === decision.targetId) ?? chooseTarget(state);
  if (!target) return null;

  const answerPressure = Math.max(0, target.answer - agent.maxComfortAnswer);
  const activePressure = Math.max(0, activeShips.length - 3);
  const missChance =
    1 -
    agent.accuracy +
    activePressure * agent.pressureSensitivity +
    answerPressure * agent.numberPenalty * 0.05;

  if (random() > missChance) return target.answer;

  const nearby = target.answer + (random() > 0.5 ? 1 : -1) * Math.ceil(randomBetween(random, 1, 3));
  return Math.max(0, nearby);
}

function submitAnswer({ state, answer }) {
  const activeShips = getActiveShips(state);
  const matches = activeShips.filter((ship) => ship.answer === answer);
  const reactionMs = getAverageReactionMs(state, matches);

  state.performance = updatePerformanceProfile(state.performance, {
    matches: matches.length,
    reactionMs,
    activeCount: activeShips.length
  });

  const beforeScore = state.score;
  const nextState = applyAnswer(state, answer);
  Object.assign(state, nextState);

  return {
    correct: matches.length > 0,
    reactionMs,
    scoreDelta: state.score - beforeScore,
    activeCount: activeShips.length
  };
}

function runSingleSimulation(agent, runIndex) {
  const random = mulberry32(20_240 + runIndex * 97 + agent.name.charCodeAt(agent.name.length - 1));
  const state = createState();
  const profile = getViewportProfile(agent.viewportWidth);
  let shipId = 1;
  let decision = null;
  let reason = "time";
  const reactions = [];
  const activeCounts = [];
  const maxAnswers = [];
  let correctAttempts = 0;
  let wrongAttempts = 0;

  while (state.now <= RUN_DURATION_MS) {
    const difficulty = getDifficulty(
      state.clears,
      state.streak,
      getElapsedSeconds(state),
      state.score,
      state.performance
    );
    const activeShips = getActiveShips(state);

    if (
      state.now - state.lastSpawn > difficulty.spawnMs &&
      activeShips.length < Math.min(profile.overload - 1, difficulty.targetActive)
    ) {
      spawnShip({ state, agent, shipId, random });
      shipId += 1;
    }

    updateShips({ state, difficulty });
    activeCounts.push(getActiveShips(state).length);
    maxAnswers.push(...getActiveShips(state).map((ship) => ship.answer));

    if (getActiveShips(state).length >= profile.overload) {
      reason = "overload";
      break;
    }

    if (getActiveShips(state).some((ship) => ship.size >= ship.dangerSize)) {
      reason = "giant";
      break;
    }

    if (!decision) {
      decision = scheduleDecision({ state, agent, random });
    }

    if (decision && state.now >= decision.dueAt) {
      const answer = getSubmittedAnswer({ state, agent, decision, random });
      if (answer !== null) {
        const result = submitAnswer({ state, answer });
        if (result.correct) {
          correctAttempts += 1;
        } else {
          wrongAttempts += 1;
        }
        if (result.reactionMs !== null) reactions.push(result.reactionMs);
      }
      decision = null;
    }

    state.now += STEP_MS;
  }

  return {
    agent: agent.name,
    score: state.score,
    clears: state.clears,
    attempts: state.attempts,
    correctAttempts,
    wrongAttempts,
    hitRate: state.attempts > 0 ? correctAttempts / state.attempts : 1,
    clearsPerAttempt: state.attempts > 0 ? state.clears / state.attempts : 0,
    bestStreak: state.bestStreak,
    secondsSurvived: state.now / 1000,
    reason,
    averageClearAgeMs: average(reactions),
    maxActive: Math.max(0, ...activeCounts),
    p90Answer: percentile(maxAnswers, 90),
    finalSkill: state.performance.skill
  };
}

function summarizeAgent(agent) {
  const runs = Array.from({ length: RUNS_PER_AGENT }, (_, index) => runSingleSimulation(agent, index));
  const gameOvers = runs.filter((run) => run.reason !== "time");
  const averageHitRate = average(runs.map((run) => run.hitRate));
  const averageSurvival = average(runs.map((run) => run.secondsSurvived));
  const verdict =
    averageHitRate < agent.targetAccuracy
      ? "too hard"
      : gameOvers.length / runs.length > 0.5 && averageSurvival < 70
        ? "too much pressure"
        : "healthy";

  return {
    agent: agent.name,
    verdict,
    medianScore: Math.round(median(runs.map((run) => run.score))),
    medianClears: Math.round(median(runs.map((run) => run.clears))),
    hitRate: `${Math.round(averageHitRate * 100)}%`,
    clearsPerAttempt: Number(average(runs.map((run) => run.clearsPerAttempt)).toFixed(2)),
    gameOverRate: `${Math.round((gameOvers.length / runs.length) * 100)}%`,
    averageSurvival: `${Math.round(averageSurvival)}s`,
    averageClearAge: `${Math.round(average(runs.map((run) => run.averageClearAgeMs)))}ms`,
    maxActiveP90: Math.round(percentile(runs.map((run) => run.maxActive), 90)),
    answerP90: Math.round(percentile(runs.map((run) => run.p90Answer), 90)),
    finalSkill: Number(average(runs.map((run) => run.finalSkill)).toFixed(2))
  };
}

const summaries = AGENTS.map(summarizeAgent);

console.log(`MathX playtest agents: ${RUNS_PER_AGENT} runs each, ${RUN_DURATION_MS / 1000}s max per run`);
console.table(summaries);

for (const summary of summaries) {
  const note =
    summary.verdict === "healthy"
      ? "Keep this profile in the current difficulty band."
      : summary.verdict === "too hard"
        ? "Ease math complexity or slow pressure for this profile."
        : "Reduce active ship pressure or growth before this profile gets overwhelmed.";
  console.log(`${summary.agent}: ${summary.verdict}. ${note}`);
}
