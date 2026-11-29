export interface ImageDimensions {
  width: number
  height: number
}

/**
 * Probe a local image File's pixel dimensions using Image decoding without leaking object URLs.
 * Returns null if the browser cannot decode the file (e.g. corrupt or unsupported file).
 */
export function probeImageDimensions(file: File): Promise<ImageDimensions | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const dims = { width: img.naturalWidth, height: img.naturalHeight }
      URL.revokeObjectURL(objectUrl)
      resolve(dims)
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      resolve(null)
    }
    img.src = objectUrl
  })
}
