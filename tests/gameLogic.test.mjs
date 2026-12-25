import test from "node:test";
import assert from "node:assert/strict";
import {
  applyAnswer,
  chooseBestSpokenAnswerCandidate,
  createPerformanceProfile,
  extractSpokenAnswers,
  extractSpokenNumber,
  generateAdditionProblem,
  getDifficulty,
  getHitRate,
  getRank,
  getRankProgress,
  getMatchingSpokenAnswers,
  getScoreMathTier,
  getViewportProfile,
  updatePerformanceProfile
} from "../src/gameLogic.js";

test("generateAdditionProblem returns valid addition within range", () => {
  const difficulty = { sumMin: 8, sumMax: 18 };
  for (let index = 0; index < 50; index += 1) {
    const problem = generateAdditionProblem(difficulty, [], () => 0.42);
    const [first, second] = problem.text.split(" + ").map(Number);

    assert.equal(first + second, problem.answer);
    assert.ok(problem.answer >= difficulty.sumMin);
    assert.ok(problem.answer <= difficulty.sumMax);
    assert.ok(first > 0);
    assert.ok(second > 0);
  }
});

test("generateAdditionProblem can share an active answer", () => {
  const problem = generateAdditionProblem({ sumMin: 2, sumMax: 20 }, [7, 9], () => 0.1);
  assert.equal(problem.answer, 7);
});

test("applyAnswer clears all matching ships and scores per ship", () => {
  const state = {
    now: 1000,
    score: 0,
    streak: 0,
    bestStreak: 0,
    clears: 0,
    attempts: 0,
    correctAttempts: 0,
    saves: 0,
    lastCombo: 0,
    ships: [
      { id: 1, answer: 8, state: "active", size: 90, dangerSize: 200 },
      { id: 2, answer: 8, state: "active", size: 90, dangerSize: 200 },
      { id: 3, answer: 10, state: "active", size: 90, dangerSize: 200 }
    ]
  };

  const next = applyAnswer(state, 8);

  assert.equal(next.score, 8);
  assert.equal(next.clears, 2);
  assert.equal(next.correctAttempts, 1);
  assert.equal(next.streak, 1);
  assert.equal(next.lastCombo, 2);
  assert.equal(next.ships.filter((ship) => ship.state === "clearing").length, 2);
});

test("applyAnswer does not subtract points on a wrong answer", () => {
  const state = {
    now: 1000,
    score: 12,
    streak: 4,
    bestStreak: 4,
    clears: 3,
    attempts: 1,
    correctAttempts: 1,
    saves: 0,
    lastCombo: 1,
    ships: [{ id: 1, answer: 8, state: "active", size: 90, dangerSize: 200 }]
  };

  const next = applyAnswer(state, 9);

  assert.equal(next.score, 12);
  assert.equal(next.correctAttempts, 1);
  assert.equal(next.streak, 0);
  assert.equal(next.ships[0].size, 98);
  assert.equal(next.ships[0].bumped, true);
});

test("close saves grant save count without changing score rules", () => {
  const state = {
    now: 1000,
    score: 0,
    streak: 0,
    bestStreak: 0,
    clears: 0,
    attempts: 0,
    correctAttempts: 0,
    saves: 0,
    lastCombo: 0,
    ships: [{ id: 1, answer: 8, state: "active", size: 150, dangerSize: 200 }]
  };

  const next = applyAnswer(state, 8);

  assert.equal(next.score, 4);
  assert.equal(next.saves, 1);
});

test("difficulty ramps while keeping spawn interval bounded", () => {
  const early = getDifficulty(0, 0);
  const late = getDifficulty(80, 20, 0, 250);

  assert.ok(late.tier > early.tier);
  assert.ok(late.spawnMs < early.spawnMs);
  assert.ok(late.spawnMs >= 650);
  assert.ok(late.sumMax > early.sumMax);
});

test("difficulty raises active ship pressure over time without forcing harder sums", () => {
  const start = getDifficulty(0, 0, 0, 0);
  const later = getDifficulty(0, 0, 125, 0);

  assert.ok(later.targetActive > start.targetActive);
  assert.ok(later.spawnMs < start.spawnMs);
  assert.equal(later.sumMax, start.sumMax);
});

test("score thresholds increase math complexity every 50 points", () => {
  assert.equal(getScoreMathTier(0), 0);
  assert.equal(getScoreMathTier(49), 0);
  assert.equal(getScoreMathTier(50), 1);
  assert.equal(getScoreMathTier(100), 2);
  assert.equal(getScoreMathTier(150), 3);
  assert.equal(getScoreMathTier(200), 4);

  assert.deepEqual(
    [0, 50, 100, 150, 200].map((score) => getDifficulty(0, 0, 0, score).sumMax),
    [10, 18, 26, 34, 42]
  );
});

test("adaptive difficulty rewards confident fast play", () => {
  let profile = createPerformanceProfile();
  for (let index = 0; index < 8; index += 1) {
    profile = updatePerformanceProfile(profile, { matches: 1, reactionMs: 1800, activeCount: 3 });
  }

  const base = getDifficulty(24, 8, 60, 100);
  const adaptive = getDifficulty(24, 8, 60, 100, profile);

  assert.ok(profile.skill > 0);
  assert.ok(adaptive.spawnMs < base.spawnMs);
  assert.ok(adaptive.targetActive >= base.targetActive);
  assert.ok(adaptive.sumMax >= base.sumMax);
});

test("adaptive difficulty eases pressure after repeated misses", () => {
  let profile = createPerformanceProfile();
  for (let index = 0; index < 4; index += 1) {
    profile = updatePerformanceProfile(profile, { matches: 0, activeCount: 6 });
  }

  const base = getDifficulty(24, 0, 80, 150);
  const adaptive = getDifficulty(24, 0, 80, 150, profile);

  assert.ok(profile.skill < 0);
  assert.ok(adaptive.spawnMs > base.spawnMs);
  assert.ok(adaptive.targetActive < base.targetActive);
  assert.ok(adaptive.sumMax < base.sumMax);
});

test("viewport profile sets overload thresholds by screen width", () => {
  assert.equal(getViewportProfile(390).overload, 8);
  assert.equal(getViewportProfile(760).overload, 10);
  assert.equal(getViewportProfile(1200).overload, 12);
});

test("rank and hit rate helpers are stable", () => {
  assert.equal(getRank(0), "Cadet");
  assert.equal(getRank(180), "Commander");
  assert.equal(getRankProgress(20), 50);
  assert.equal(getHitRate(0, 0), 100);
  assert.equal(getHitRate(3, 4), 75);
  assert.equal(getHitRate(1, 2), 50);
  assert.equal(getHitRate(5, 4), 100);
});

test("voice input keeps natural multi-digit answers together", () => {
  assert.deepEqual(extractSpokenAnswers("twelve", 18), [12]);
  assert.deepEqual(extractSpokenAnswers("twenty one", 26), [21]);
  assert.deepEqual(extractSpokenAnswers("18", 10), [18]);
  assert.deepEqual(extractSpokenAnswers("one eight", 10), [18]);
  assert.equal(extractSpokenNumber("one two", 18), 12);
});

test("voice input splits repeated answer sequences", () => {
  assert.deepEqual(extractSpokenAnswers("5 then 9 and then 4", 10), [5, 9, 4]);
  assert.deepEqual(extractSpokenAnswers("five and nine and four", 10), [5, 9, 4]);
  assert.deepEqual(extractSpokenAnswers("594", 10), [5, 9, 4]);
  assert.deepEqual(extractSpokenAnswers("five nine four", 10), [5, 9, 4]);
});

test("voice input handles common speech recognition variants", () => {
  assert.deepEqual(extractSpokenAnswers("to", 10), [2]);
  assert.deepEqual(extractSpokenAnswers("won ate", 20), [18]);
  assert.deepEqual(extractSpokenAnswers("fore", 10), [4]);
});

test("voice input prefers alternatives matching active answers", () => {
  const selected = chooseBestSpokenAnswerCandidate(
    [
      { answers: [1], confidence: 0.96, isFinal: true, transcript: "one" },
      { answers: [9], confidence: 0.68, isFinal: true, transcript: "nine" }
    ],
    [9]
  );

  assert.equal(selected.transcript, "nine");
  assert.equal(selected.answers[0], 9);
});

test("voice input filters submissions to visible target answers", () => {
  assert.deepEqual(getMatchingSpokenAnswers([5, 9, 4], [4, 8, 5]), [5, 4]);
  assert.deepEqual(getMatchingSpokenAnswers([18], [1, 8]), []);
  assert.deepEqual(getMatchingSpokenAnswers([6, 6, 10], [6, 10]), [6, 10]);
});

test("voice input replaces previous answer when speech appends digits", () => {
  assert.deepEqual(getMatchingSpokenAnswers([57], [7], 5), [7]);
  assert.deepEqual(getMatchingSpokenAnswers([579], [9], 57), [9]);
  assert.deepEqual(getMatchingSpokenAnswers([18], [18], 1), [18]);
});
