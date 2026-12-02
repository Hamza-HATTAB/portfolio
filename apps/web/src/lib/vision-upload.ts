import type { VisionImageUploadInput } from "@portfolio/contracts"

const mimeTypes = ["image/jpeg", "image/png", "image/webp"] as const
export const imageAccept = mimeTypes.join(",")

// Keep the base64 JSON body below the Nest Express parser's default 100 KiB limit.
const uploadByteLimit = 72 * 1024

export async function prepareVisionImage(file: File): Promise<VisionImageUploadInput> {
  let mimeType = mimeTypes.find((type) => type === file.type)
  if (!mimeType) throw new Error("Choose a JPEG, PNG, or WebP image.")
  if (file.size < 24) throw new Error("The image file is empty or incomplete.")

  let image: Blob = file
  if (file.size > uploadByteLimit) {
    image = await optimizeImage(file)
    const optimizedType = mimeTypes.find((type) => type === image.type)
    if (!optimizedType) throw new Error("This browser could not encode the photo for upload.")
    mimeType = optimizedType
  }

  const imageBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(",", 2)[1])
    reader.onerror = () => reject(new Error("The selected image could not be read."))
    reader.readAsDataURL(image)
  })

  return { imageBase64, mimeType }
}

async function optimizeImage(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("The selected image could not be opened.")
  })

  try {
    const canvas = document.createElement("canvas")
    const context = canvas.getContext("2d")
    if (!context) throw new Error("Image resizing is unavailable in this browser.")

    const longestEdge = Math.max(bitmap.width, bitmap.height)
    const candidateEdges = new Set([1600, 1280, 1024, 800, 640, 540, 480, 400]
      .map((edge) => Math.min(edge, longestEdge)))
    for (const maxEdge of candidateEdges) {
      const scale = maxEdge / longestEdge
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.82, 0.68, 0.55]) {
        const encoded = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality))
        if (encoded && encoded.size <= uploadByteLimit) return encoded
      }
    }

    throw new Error("The photo is too large. Crop it around the area you want to scan and retry.")
  } finally {
    bitmap.close()
  }
}
