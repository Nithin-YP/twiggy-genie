import { notFound } from "next/navigation";
import { getMenu } from "@/lib/core/catalog";
import type { ProfileLike } from "@/lib/core/types";
import { AppError } from "@/lib/errors";
import RestaurantDetail from "@/components/RestaurantDetail";

export const dynamic = "force-dynamic";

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
