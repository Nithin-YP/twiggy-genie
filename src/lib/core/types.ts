export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export interface ProfileLike {
  diet: string;
  allergens: string[];
  city?: string | null;
  budget?: number | null;
  addressText?: string | null;
  lat?: number | null;
  lng?: number | null;
}

export interface DishLike {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

export interface RestaurantLike {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  lat: number;
  lng: number;
  rating: number;
  isOpen: boolean;
}

export interface PricedLine {
  price: number;
  qty: number;
}

export interface PricingResult {
  subtotal: number;
  tax: number;
  deliveryFee: number;
  total: number;
}

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";
