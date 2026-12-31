export const products = {
  georadar: { name: "GeoRadar FR", area: "geo", entry: "brands" },
  rayonpulse: { name: "RayonPulse AI", area: "rayon", entry: "stores" },
  allergenscan: { name: "AllergenScan FR", area: "allergen", entry: "establishments" },
} as const

export type Product = keyof typeof products
