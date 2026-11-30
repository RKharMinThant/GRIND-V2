import imageCompression from 'browser-image-compression'

/** Meal photos are tiny: they only need to be recognisable, and the bucket caps files at 1 MB. */
const OPTIONS: Parameters<typeof imageCompression>[1] = {
  maxSizeMB: 0.12,
  maxWidthOrHeight: 800,
  useWebWorker: true,
  fileType: 'image/jpeg',
  initialQuality: 0.7,
}

/** Shrinks a picked or captured photo to a JPEG of about 120 KB at most 800 px on the long side. */
export async function compressMealPhoto(file: File | Blob): Promise<Blob> {
  const source = file instanceof File ? file : new File([file], 'meal.jpg', { type: file.type || 'image/jpeg' })
  try {
    const out = await imageCompression(source, OPTIONS)
    return out instanceof Blob ? out : new Blob([out], { type: 'image/jpeg' })
  } catch (err) {
    console.warn('Meal photo compression failed:', err)
    throw new Error('Could not process that photo. Try another one.')
  }
}

/** Base64 of a blob, without the `data:...;base64,` prefix. */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read the photo.'))
    reader.onload = () => {
      const result = String(reader.result ?? '')
      resolve(result.slice(result.indexOf(',') + 1))
    }
    reader.readAsDataURL(blob)
  })
}
