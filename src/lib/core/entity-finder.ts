import { normalizeAllergen, normalizeAllergens } from "./guardrails";
import type { DishLike, ProfileLike } from "./types";

export type EntityKind = "allergen" | "diet";

export interface EntityMention {
  surface: string;
  canonical: string;
  kind: EntityKind;
  start: number;
  end: number;
}

export interface EntityViolation {
  code: string;
  message: string;
  canonical: string;
}

export const CANONICAL_ALLERGENS: string[] = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
];

const ALLERGEN_WORDS: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  mungphali: "peanut",
  almond: "tree_nut",
  almonds: "tree_nut",
  cashew: "tree_nut",
  cashews: "tree_nut",
  pistachio: "tree_nut",
  pistachios: "tree_nut",
  walnut: "tree_nut",
  walnuts: "tree_nut",
  hazelnut: "tree_nut",
  hazelnuts: "tree_nut",
  pecan: "tree_nut",
  pecans: "tree_nut",
  paneer: "dairy",
  cheese: "dairy",
  ghee: "dairy",
  milk: "dairy",
  doodh: "dairy",
  butter: "dairy",
  cream: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  yoghurt: "dairy",
  wheat: "gluten",
  maida: "gluten",
  flour: "gluten",
  bread: "gluten",
  toast: "gluten",
  soy: "soy",
  soya: "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  omelette: "egg",
  omelettes: "egg",
  omelet: "egg",
  omelets: "egg",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  shellfish: "shellfish",
};

const DIET_WORDS: Record<string, string> = {
  chicken: "meat",
  mutton: "meat",
  pork: "meat",
  beef: "meat",
  fish: "meat",
  meat: "meat",
  onion: "onion",
  onions: "onion",
  garlic: "garlic",
};

const MULTI_WORDS: Record<string, string> = {
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
};

interface LexiconHit {
  canonical: string;
  kind: EntityKind;
}

const SINGLE_WORD_LEXICON: Map<string, LexiconHit> = new Map(
  [
    ...Object.entries(ALLERGEN_WORDS).map(
      ([word, canonical]): [string, LexiconHit] => [
        word,
        { canonical, kind: "allergen" },
      ],
    ),
    ...Object.entries(DIET_WORDS).map(
      ([word, canonical]): [string, LexiconHit] => [
        word,
        { canonical, kind: "diet" },
      ],
    ),
  ],
);

const MULTI_WORD_LEXICON: Map<string, LexiconHit> = new Map(
  Object.entries(MULTI_WORDS).map(([phrase, canonical]): [string, LexiconHit] => [
    phrase,
    { canonical, kind: "allergen" },
  ]),
);

interface WordToken {
  lower: string;
  start: number;
  end: number;
}

/**
 * Maximal letter sequences act as word boundaries: "eggplant" and
 * "flourless" are single tokens and therefore never match "egg"/"flour",
 * while hyphen/underscore/space separators still split adjacent words.
 */
function tokenizeWords(text: string): WordToken[] {
  const tokens: WordToken[] = [];
  for (const match of text.matchAll(/[A-Za-z]+/g)) {
    const surface = match[0];
    const start = match.index ?? 0;
    tokens.push({ lower: surface.toLowerCase(), start, end: start + surface.length });
  }
  return tokens;
}

export function extractEntities(text: string): EntityMention[] {
  if (!text) return [];
  const tokens = tokenizeWords(text);
  const mentions: EntityMention[] = [];
  let i = 0;
  while (i < tokens.length) {
    const current = tokens[i] as WordToken;
    const next = tokens[i + 1];
    // Longest match first: try the two-token phrase before the single word.
    if (next) {
      const hit = MULTI_WORD_LEXICON.get(`${current.lower} ${next.lower}`);
      if (hit) {
        mentions.push({
          surface: text.slice(current.start, next.end),
          canonical: hit.canonical,
          kind: hit.kind,
          start: current.start,
          end: next.end,
        });
        i += 2;
        continue;
      }
    }
    const hit = SINGLE_WORD_LEXICON.get(current.lower);
    if (hit) {
      mentions.push({
        surface: text.slice(current.start, current.end),
        canonical: hit.canonical,
        kind: hit.kind,
        start: current.start,
        end: current.end,
      });
    }
    i += 1;
  }
  return mentions;
}

export function detectAllergens(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const mention of extractEntities(text)) {
    if (mention.kind !== "allergen") continue;
    if (!seen.has(mention.canonical)) {
      seen.add(mention.canonical);
      result.push(mention.canonical);
    }
  }
  return result;
}

export function explicitMissingAllergens(
  dishName: string,
  dishAllergens: string[],
  profileAllergens: string[],
): string[] {
  const declared = new Set(normalizeAllergens(dishAllergens ?? []));
  const profile = new Set(normalizeAllergens(profileAllergens ?? []));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const detected of detectAllergens(dishName)) {
    const canonical = normalizeAllergen(detected);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    if (profile.has(canonical) && !declared.has(canonical)) {
      result.push(canonical);
    }
  }
  return result;
}

export function entityViolationsForDish(
  profile: ProfileLike,
  dish: DishLike,
): EntityViolation[] {
  return explicitMissingAllergens(
    dish.name,
    dish.allergens ?? [],
    profile.allergens ?? [],
  ).map((canonical) => ({
    code: "ALLERGEN_CONFLICT",
    message: `Dish name indicates ${canonical}, an allergen you must avoid (not declared in allergens)`,
    canonical,
  }));
}

// Naive Bayes classifier (pure, deterministic)

export interface NaiveBayesModel {
  allergens: string[];
  // tokenCounts[allergen][token] = occurrences in dishes labelled present.
  // Absent-class token counts share this record under `absent:${token}` keys
  // because the specified interface has a single token-count map per allergen.
  tokenCounts: Record<string, Record<string, number>>;
  presentCounts: Record<string, number>;
  absentCounts: Record<string, number>;
  vocabSize: number;
  totalPresent: Record<string, number>;
  totalAbsent: Record<string, number>;
}

export function tokenizeNaiveBayes(text: string): string[] {
  const unigrams = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const bigrams: string[] = [];
  for (let i = 0; i + 1 < unigrams.length; i += 1) {
    bigrams.push(`${unigrams[i] as string}_${unigrams[i + 1] as string}`);
  }
  return [...unigrams, ...bigrams];
}

export function trainNaiveBayes(
  dishes: { name: string; allergens: string[] }[],
): NaiveBayesModel {
  const canonicalSet = new Set(CANONICAL_ALLERGENS);
  const presentAllergens = new Set<string>();
  const vocab = new Set<string>();
  const tokenized = dishes.map((dish) => {
    const tokens = tokenizeNaiveBayes(dish.name ?? "");
    for (const token of tokens) vocab.add(token);
    const allergens = new Set(
      normalizeAllergens(dish.allergens ?? []).filter((a) => canonicalSet.has(a)),
    );
    for (const allergen of allergens) presentAllergens.add(allergen);
    return { tokens, allergens };
  });

  const allergens = CANONICAL_ALLERGENS.filter((a) => presentAllergens.has(a));
  const model: NaiveBayesModel = {
    allergens,
    tokenCounts: {},
    presentCounts: {},
    absentCounts: {},
    vocabSize: vocab.size,
    totalPresent: {},
    totalAbsent: {},
  };
  for (const allergen of allergens) {
    model.tokenCounts[allergen] = {};
    model.presentCounts[allergen] = 0;
    model.absentCounts[allergen] = 0;
    model.totalPresent[allergen] = 0;
    model.totalAbsent[allergen] = 0;
  }

  for (const dish of tokenized) {
    for (const allergen of allergens) {
      const counts = model.tokenCounts[allergen] as Record<string, number>;
      if (dish.allergens.has(allergen)) {
        model.presentCounts[allergen] = (model.presentCounts[allergen] ?? 0) + 1;
        for (const token of dish.tokens) {
          counts[token] = (counts[token] ?? 0) + 1;
          model.totalPresent[allergen] = (model.totalPresent[allergen] ?? 0) + 1;
        }
      } else {
        model.absentCounts[allergen] = (model.absentCounts[allergen] ?? 0) + 1;
        for (const token of dish.tokens) {
          const key = `absent:${token}`;
          counts[key] = (counts[key] ?? 0) + 1;
          model.totalAbsent[allergen] = (model.totalAbsent[allergen] ?? 0) + 1;
        }
      }
    }
  }
  return model;
}

function sigmoid(logOdds: number): number {
  if (logOdds >= 0) {
    return 1 / (1 + Math.exp(-logOdds));
  }
  const exp = Math.exp(logOdds);
  return exp / (1 + exp);
}

export function predictAllergenProbabilities(
  model: NaiveBayesModel,
  text: string,
): Record<string, number> {
  const tokens = tokenizeNaiveBayes(text);
  const alpha = 1;
  const result: Record<string, number> = {};
  for (const allergen of model.allergens) {
    const present = model.presentCounts[allergen] ?? 0;
    const absent = model.absentCounts[allergen] ?? 0;
    const totalDocs = present + absent;
    if (totalDocs === 0) {
      result[allergen] = 0;
      continue;
    }
    const counts = model.tokenCounts[allergen] ?? {};
    const totalPresent = model.totalPresent[allergen] ?? 0;
    const totalAbsent = model.totalAbsent[allergen] ?? 0;
    const denomPresent = totalPresent + alpha * model.vocabSize;
    const denomAbsent = totalAbsent + alpha * model.vocabSize;
    let logPresent = Math.log(present / totalDocs);
    let logAbsent = Math.log(absent / totalDocs);
    for (const token of tokens) {
      if (denomPresent > 0) {
        logPresent += Math.log(((counts[token] ?? 0) + alpha) / denomPresent);
      }
      if (denomAbsent > 0) {
        logAbsent += Math.log(((counts[`absent:${token}`] ?? 0) + alpha) / denomAbsent);
      }
    }
    result[allergen] = sigmoid(logPresent - logAbsent);
  }
  return result;
}