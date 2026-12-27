import Link from "next/link";
import { Icon } from "@/components/Icons";
import { cuisineAlt, cuisineImage } from "@/lib/ui/cuisine";
import { inr } from "@/lib/ui/format";

export interface RestaurantCardData {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  etaMinutes: number;
  isOpen: boolean;
  openHours: string;
  minDishPrice: number | null;
}

export default function RestaurantCard({ restaurant }: { restaurant: RestaurantCardData }) {
  const r = restaurant;
  return (
    <Link href={"/restaurants/" + r.id} className="rest-card">
      <div className="rest-media">
        <img src={cuisineImage(r.cuisine, r.id)} alt={cuisineAlt(r.cuisine)} loading="lazy" />
        <span className={r.isOpen ? "rest-status open" : "rest-status closed"}>
          {r.isOpen ? "Open now" : "Closed"}
        </span>
        <span className="rest-rating" aria-label={"Rated " + r.rating.toFixed(1) + " out of 5"}>
          <Icon name="star" size={13} />
          {r.rating.toFixed(1)}
        </span>
      </div>
      <div className="rest-body">
        <div className="rest-title-row">
          <h3>{r.name}</h3>
          <Icon name="chevron-right" size={18} />
        </div>
        <p className="rest-sub">
          {r.cuisine} <span aria-hidden="true">·</span> {r.city}
        </p>
        <p className="rest-desc">{r.description}</p>
        <div className="rest-meta-row">
          <span>
            <Icon name="clock" size={15} /> {r.etaMinutes} min
          </span>
          <span>
            <Icon name="wallet" size={15} /> From {r.minDishPrice !== null ? inr(r.minDishPrice) : "—"}
          </span>
          {r.openHours ? <span className="rest-hours">{r.openHours}</span> : null}
        </div>
      </div>
    </Link>
  );
}
