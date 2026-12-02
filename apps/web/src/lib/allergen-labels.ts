import type { EuAllergen } from "@portfolio/contracts"

export const allergenLabels: Record<EuAllergen, string> = {
  GLUTEN: "Gluten",
  CRUSTACEANS: "Crustaceans",
  EGGS: "Eggs",
  FISH: "Fish",
  PEANUTS: "Peanuts",
  SOYBEANS: "Soybeans",
  MILK: "Milk",
  NUTS: "Tree nuts",
  CELERY: "Celery",
  MUSTARD: "Mustard",
  SESAME: "Sesame",
  SULPHITES: "Sulphites",
  LUPIN: "Lupin",
  MOLLUSCS: "Molluscs",
}

export const allergenOptions = Object.keys(allergenLabels) as EuAllergen[]
