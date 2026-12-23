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
    return { overload: 8, minShip: 62, maxShip: 112 };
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

const DIGIT_WORDS = {
  zero: 0,
  oh: 0,
  won: 1,
  one: 1,
  to: 2,
  two: 2,
  too: 2,
  tree: 3,
  three: 3,
  fore: 4,
  four: 4,
  for: 4,
  five: 5,
  sicks: 6,
  six: 6,
  seven: 7,
  ate: 8,
  eight: 8,
  niner: 9,
  nine: 9
};

const NUMBER_WORDS = {
  ...DIGIT_WORDS,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90
};

const VOICE_FILLER_WORDS = new Set(["answer", "equals", "equal", "is", "number", "please", "submit", "go"]);
const VOICE_SEQUENCE_SPLIT = /\b(?:then|next|after|afterward|afterwards|again)\b|[,;]+/i;

function tokenizeVoiceText(text) {
  return text.toLowerCase().replace(/-/g, " ").match(/\d+|[a-z]+/g) ?? [];
}

function parseSingleDigitToken(token) {
  if (/^\d$/.test(token)) return Number(token);
  return token in DIGIT_WORDS ? DIGIT_WORDS[token] : null;
}

function parseVoiceNumberTokens(tokens) {
  const meaningfulTokens = tokens.filter((token) => !VOICE_FILLER_WORDS.has(token));
  if (meaningfulTokens.length === 0) return null;

  if (meaningfulTokens.length === 1 && /^\d+$/.test(meaningfulTokens[0])) {
    return Number(meaningfulTokens[0]);
  }

  const singleDigits = meaningfulTokens.map(parseSingleDigitToken);
  if (singleDigits.length > 1 && singleDigits.every((digit) => digit !== null)) {
    return Number(singleDigits.join(""));
  }

  let current = 0;
  let heardNumber = false;

  for (const token of meaningfulTokens) {
    if (token === "and") continue;

    if (/^\d+$/.test(token)) {
      current += Number(token);
      heardNumber = true;
      continue;
    }

    if (token === "hundred" && heardNumber) {
      current = Math.max(1, current) * 100;
      continue;
    }

    if (token in NUMBER_WORDS) {
      current += NUMBER_WORDS[token];
      heardNumber = true;
    }
  }

  return heardNumber ? current : null;
}

function parseVoiceNumberText(text) {
  return parseVoiceNumberTokens(tokenizeVoiceText(text));
}

function normalizeVoiceAnswers(answers) {
  return answers
    .filter((answer) => Number.isFinite(answer) && answer >= 0)
    .map((answer) => Math.min(Math.round(answer), 999));
}

function getSingleDigitSequence(tokens) {
  const meaningfulTokens = tokens.filter((token) => !VOICE_FILLER_WORDS.has(token) && token !== "and");
  const digits = meaningfulTokens.map(parseSingleDigitToken);
  return digits.length > 1 && digits.every((digit) => digit !== null) ? digits : [];
}

export function extractSpokenAnswers(transcript, maxExpectedAnswer = 100) {
  const text = transcript.trim();
  if (!text) return [];

  const explicitParts = text.split(VOICE_SEQUENCE_SPLIT).map((part) => part.trim()).filter(Boolean);
  if (explicitParts.length > 1) {
    const explicitAnswers = normalizeVoiceAnswers(explicitParts.map(parseVoiceNumberText));
    if (explicitAnswers.length > 0) return explicitAnswers;
  }

  const andParts = text.split(/\band\b/i).map((part) => part.trim()).filter(Boolean);
  if (andParts.length > 1) {
    const answers = normalizeVoiceAnswers(andParts.map(parseVoiceNumberText));
    if (answers.length === andParts.length && answers.every((answer) => answer < 10)) {
      return answers;
    }
  }

  const tokens = tokenizeVoiceText(text);
  const directAnswer = parseVoiceNumberTokens(tokens);
  const digitSequence = getSingleDigitSequence(tokens);
  if (digitSequence.length > 2 && Number(digitSequence.join("")) > maxExpectedAnswer) {
    return digitSequence;
  }

  if (tokens.length === 1 && /^\d{3}$/.test(tokens[0]) && Number(tokens[0]) > maxExpectedAnswer) {
    return tokens[0].split("").map(Number);
  }

  return directAnswer === null ? [] : normalizeVoiceAnswers([directAnswer]);
}

export function extractSpokenNumber(transcript, maxExpectedAnswer = 100) {
  return extractSpokenAnswers(transcript, maxExpectedAnswer)[0] ?? null;
}

export function chooseBestSpokenAnswerCandidate(candidates, activeAnswers = []) {
  const activeAnswerSet = new Set(activeAnswers);

  return candidates.reduce((best, candidate, index) => {
    if (!candidate.answers?.length) return best;

    const activeHits = candidate.answers.filter((answer) => activeAnswerSet.has(answer)).length;
    const firstAnswerHit = activeAnswerSet.has(candidate.answers[0]) ? 1 : 0;
    const confidence = Number.isFinite(candidate.confidence) ? candidate.confidence : 0;
    const finalBonus = candidate.isFinal ? 0.25 : 0;
    const score = activeHits * 10 + firstAnswerHit * 2 + confidence + finalBonus;
    const rankedCandidate = { ...candidate, score, candidateIndex: index };

    if (!best) return rankedCandidate;
    if (rankedCandidate.score > best.score) return rankedCandidate;
    if (rankedCandidate.score === best.score && rankedCandidate.candidateIndex < best.candidateIndex) {
      return rankedCandidate;
    }
    return best;
  }, null);
}

export function getMatchingSpokenAnswers(answers, activeAnswers = [], previousAnswer = null) {
  const activeAnswerSet = new Set(activeAnswers);
  const seenAnswers = new Set();
  const exactMatches = answers.filter((answer) => {
    if (!activeAnswerSet.has(answer) || seenAnswers.has(answer)) return false;
    seenAnswers.add(answer);
    return true;
  });

  if (exactMatches.length > 0 || previousAnswer === null) return exactMatches;

  const previousText = String(previousAnswer);
  const suffixMatches = [];

  for (const answer of answers) {
    const answerText = String(answer);
    if (answerText.length <= previousText.length || !answerText.startsWith(previousText)) continue;

    const suffixText = answerText.slice(previousText.length);
    const suffixDigits = suffixText.split("").map(Number).filter((digit) => Number.isInteger(digit));

    for (const digit of suffixDigits) {
      if (!activeAnswerSet.has(digit) || seenAnswers.has(digit)) continue;
      seenAnswers.add(digit);
      suffixMatches.push(digit);
    }
  }

  return suffixMatches;
}
