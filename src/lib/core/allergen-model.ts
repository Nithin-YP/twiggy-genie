import { prisma } from "@/lib/db";
import { trainNaiveBayes, type NaiveBayesModel } from "./entity-finder";

let cached: Promise<NaiveBayesModel> | null = null;

export function getAllergenModel(): Promise<NaiveBayesModel> {
  if (!cached) {
    const pending: Promise<NaiveBayesModel> = (async () => {
      const dishes = await prisma.dish.findMany({
        select: { name: true, allergens: true },
      });
      return trainNaiveBayes(
        dishes.map((dish) => ({
          name: dish.name,
          allergens: Array.isArray(dish.allergens)
            ? dish.allergens.map(String)
            : [],
        })),
      );
    })();
    cached = pending;
    // Do not cache a rejection forever: allow a later call to retry.
    pending.catch(() => {
      if (cached === pending) cached = null;
    });
  }
  return cached;
}

export function resetAllergenModelForTests(): void {
  cached = null;
}