export interface CuisineMeta {
  name: string;
  blurb: string;
  image: string;
  alt: string;
}

const IMAGES: Record<string, string[]> = {
  "South Indian": ["/img/south-indian.jpg", "/img/south-indian-2.jpg"],
  Biryani: ["/img/biryani.jpg", "/img/biryani-2.jpg"],
  "North Indian": ["/img/north-indian.jpg", "/img/north-indian-2.jpg", "/img/north-indian-3.jpg"],
  Chinese: ["/img/chinese.jpg", "/img/chinese-2.jpg"],
  "Street Food": ["/img/street-food.jpg", "/img/street-food-2.jpg"],
  Healthy: ["/img/healthy.jpg", "/img/healthy-2.jpg", "/img/healthy-3.jpg"],
  Desserts: ["/img/desserts.jpg", "/img/desserts-2.jpg", "/img/desserts-3.jpg"],
  Seafood: ["/img/seafood.jpg", "/img/seafood-2.jpg"],
};

const ALTS: Record<string, string> = {
  "South Indian": "Dosa and South Indian tiffin",
  Biryani: "Biryani served with sides",
  "North Indian": "North Indian curry with bread",
  Chinese: "Indo-Chinese noodles and dim sum",
  "Street Food": "Indian street food snacks",
  Healthy: "Fresh salads and grain bowls",
  Desserts: "Desserts and sweet treats",
  Seafood: "Grilled seafood platter",
};

export const CUISINE_META: CuisineMeta[] = [
  { name: "Biryani", blurb: "Slow-cooked, layered and generous.", image: "/img/biryani.jpg", alt: ALTS.Biryani },
  { name: "South Indian", blurb: "Crisp dosas, soft idlis, all-day tiffin.", image: "/img/south-indian.jpg", alt: ALTS["South Indian"] },
  { name: "North Indian", blurb: "Butter-laden curries and hot breads.", image: "/img/north-indian.jpg", alt: ALTS["North Indian"] },
  { name: "Street Food", blurb: "Chaat, rolls and bites best eaten standing up.", image: "/img/street-food.jpg", alt: ALTS["Street Food"] },
  { name: "Chinese", blurb: "Indo-Chinese noodles and comforting classics.", image: "/img/chinese.jpg", alt: ALTS.Chinese },
  { name: "Healthy", blurb: "Bowls and plates that go easy on the oil.", image: "/img/healthy.jpg", alt: ALTS.Healthy },
  { name: "Desserts", blurb: "Sweet finishes, from gulab jamun to brownies.", image: "/img/desserts.jpg", alt: ALTS.Desserts },
  { name: "Seafood", blurb: "Coastal curries, grills and rice plates.", image: "/img/seafood.jpg", alt: ALTS.Seafood },
];

function hashString(value: string): number {
  let h = 0;
  for (let i = 0; i < value.length; i++) h = (h * 31 + value.charCodeAt(i)) >>> 0;
  return h;
}

export function cuisineImage(cuisine: string, seed = ""): string {
  const list = IMAGES[cuisine] ?? ["/img/hero-main.jpg"];
  return list[hashString(seed || cuisine) % list.length];
}

export function cuisineAlt(cuisine: string): string {
  return ALTS[cuisine] ?? "Indian food";
}

export function dishImage(cuisine: string, name = ""): string {
  const n = name.toLowerCase();
  const has = (words: string[]) => words.some((w) => n.includes(w));
  let bucket = cuisine;
  if (has(["gulab", "jamun", "rasmalai", "kheer", "halwa", "jalebi", "brownie", "cake", "custard", "ice cream", "icecream", "chikki", "rasgulla", "payasam", "kulfi", "phirni", "sweet"])) bucket = "Desserts";
  else if (has(["dosa", "idli", "vada", "uttapam", "upma", "pongal", "sambar", "rasam"])) bucket = "South Indian";
  else if (has(["biryani", "pulao", "mandi"])) bucket = "Biryani";
  else if (has(["noodle", "manchurian", "chilli", "momos", "dim sum", "spring roll", "hakka", "schezwan", "kung pao", "fried rice"])) bucket = "Chinese";
  else if (has(["fish", "prawn", "shrimp", "crab", "seafood", "salmon"])) bucket = "Seafood";
  else if (has(["chaat", "pani puri", "pav bhaji", "vada pav", "dabeli", "samosa", "roll", "kathi", "tikki", "bhel", "misal"])) bucket = "Street Food";
  else if (has(["salad", "bowl", "soup", "quinoa", "sprout"])) bucket = "Healthy";
  else if (has(["paneer", "butter chicken", "dal", "naan", "roti", "curry", "makhani", "chole", "rajma", "korma", "tikka", "tandoori", "kofta", "palak"])) bucket = "North Indian";
  else if (n.includes("rice")) bucket = "Biryani";
  const list = IMAGES[bucket] ?? IMAGES[cuisine] ?? ["/img/hero-main.jpg"];
  return list[hashString(name || cuisine) % list.length];
}
