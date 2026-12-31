const findingReasons = new Map([
  ["Shelf price differs", "Le prix affiché diffère du prix de référence relevé lors de la capture."],
  ["The shelf price differs from the captured regular price.", "Le prix affiché diffère du prix de référence relevé lors de la capture."],
  ["Missing loyalty condition", "Le prix fidélité est affiché sans préciser les conditions d’accès."],
  ["The loyalty price is displayed without its eligibility condition.", "Le prix fidélité est affiché sans préciser les conditions d’accès."],
  ["SKU was not observed", "Référence absente de la photo. Vérifiez le stock en rayon."],
  ["SKU was not observed. Confirm whether a stock check is needed.", "Référence absente de la photo. Vérifiez le stock en rayon."],
  ["Shelf price matches", "Le prix affiché correspond à l’offre enregistrée."],
  ["The shelf price matches the captured offer.", "Le prix affiché correspond à l’offre enregistrée."],
  ["Loyalty price is displayed with its eligibility condition.", "Le prix fidélité est affiché avec les conditions d’accès."],
  ["The displayed loyalty price does not match an active loyalty offer.", "Le prix fidélité affiché ne correspond à aucune offre fidélité active."],
  ["The shelf price or captured regular price is unavailable.", "Le prix en rayon ou le prix de référence lors de la capture est indisponible."],
  ["The displayed promotion does not match the active unconditional offer.", "La promotion affichée ne correspond pas à l’offre sans condition en cours."],
  ["The visible pack size is unreadable or contradicts the product match.", "Le format visible est illisible ou incompatible avec la référence identifiée."],
  ["A trusted barcode or an unambiguous product name and exact pack size are required.", "Un code-barres fiable ou un nom sans ambiguïté avec le format exact est nécessaire."],
])

export function formatFindingReason(reason: string) {
  const facings = /^Observed (\d+) facings\. Bay minimum is (\d+)\.$/.exec(reason)
  if (!facings) return findingReasons.get(reason) ?? reason
  const [, observed, minimum] = facings
  const units = observed === "1" ? "produit de face observé" : "produits de face observés"
  return `${observed} ${units}, pour un minimum de ${minimum}.`
}

const errorLabels = {
  NETWORK_ERROR: "Connexion au service impossible",
  SHELF_EXTRACTION_FAILED: "Lecture de la photo du rayon impossible",
  LABEL_EXTRACTION_FAILED: "Lecture de l’étiquette impossible",
} as const

export function formatErrorCode(code: string) {
  return Object.hasOwn(errorLabels, code) ? errorLabels[code as keyof typeof errorLabels] : code
}

export const statusLabelsFr = { CLEAR: "Aucun écart relevé" } as const

export const sourceLabelsFr = {
  REPLAY: "Démonstration",
  LIVE: "En direct",
  FALLBACK: "Extraction de secours",
  UNKNOWN: "Source inconnue",
} as const

export const formatOperatorName = (name: string) => name === "Demo operator" ? "Opérateur de démonstration" : name
export const formatWorkspaceName = (name: string) => name === "Legacy demo" ? "Espace de démonstration" : name

const integerFr = new Intl.NumberFormat("fr-FR")
const signedEuros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", signDisplay: "exceptZero" })

export const formatSignedCents = (cents: number) => signedEuros.format(cents / 100)

export function formatMicroEur(value: string | bigint) {
  const micro = BigInt(value)
  const zero = BigInt(0)
  const cent = BigInt(10_000)
  const negative = micro < zero
  const absolute = negative ? -micro : micro
  if (absolute > zero && absolute < cent) return negative ? "> −0,01 €" : "< 0,01 €"
  const cents = (absolute + cent / BigInt(2)) / cent
  const fraction = String(cents % BigInt(100)).padStart(2, "0")
  return `${negative ? "−" : ""}${integerFr.format(cents / BigInt(100))},${fraction}\u00a0€`
}
