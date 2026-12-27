import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getMenu } from "@/lib/core/catalog";
import type { ProfileLike } from "@/lib/core/types";
import { AppError } from "@/lib/errors";
import RestaurantDetail from "@/components/RestaurantDetail";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  try {
    const restaurant = await prisma.restaurant.findUnique({
      where: { id },
      select: { name: true, cuisine: true, city: true },
    });
    if (restaurant) {
      return {
        title: restaurant.name + " — " + restaurant.cuisine + " in " + restaurant.city,
        description: "Menu, prices, allergens and delivery estimate for " + restaurant.name + " in " + restaurant.city + ".",
      };
    }
  } catch {
    // Fall through to a generic title if the lookup fails.
  }
  return { title: "Restaurant menu" };
}

const GUEST_PROFILE: ProfileLike = { diet: "nonveg", allergens: [], city: null };

export default async function RestaurantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let data;
  try {
    data = await getMenu(id, GUEST_PROFILE);
  } catch (error) {
    if (error instanceof AppError && error.status === 404) notFound();
    throw error;
  }
  return <RestaurantDetail initialRestaurant={data.restaurant} initialDishes={data.dishes} />;
}
