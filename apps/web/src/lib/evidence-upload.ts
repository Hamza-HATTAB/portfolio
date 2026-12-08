import { apiRequest, jsonRequest, workspaceApi } from "./api"

export const imageAccept = "image/jpeg,image/png,image/webp"

export async function uploadEvidence(wid: string, product: "rayon" | "allergen", file: File) {
  if (!imageAccept.split(",").includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
    throw new Error("Choisissez une image JPEG, PNG ou WebP de 10 Mo au maximum.")
  }
  const path = `${workspaceApi(wid)}/assets`
  const asset = await apiRequest<{ id: string }>(path, jsonRequest("POST", { product, mime: file.type, byteLength: file.size }))
  return apiRequest<{ id: string; sha256: string }>(`${path}/${encodeURIComponent(asset.id)}/content`, {
    method: "PUT", headers: { "Content-Type": file.type }, body: file,
  })
}
