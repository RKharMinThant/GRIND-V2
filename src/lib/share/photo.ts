import { PHOTO_BUCKET, supabase } from '../supabase'
import type { DrawableImage } from './canvas'

/** Decodes a blob without touching the network. ImageBitmap first, an object URL image as the fallback. */
export async function decodeImage(blob: Blob): Promise<DrawableImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob)
    } catch {
      /* try the image element */
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return img
  } finally {
    // Decoded pixels stay with the element after the URL is revoked
    URL.revokeObjectURL(url)
  }
}

/**
 * The log photo as a same-origin bitmap. Downloaded through the Supabase client rather than
 * drawn from a signed URL, because a cross-origin image would taint the canvas.
 * Rejects when the file can't be fetched or decoded (HEIC in Chrome, say).
 */
export async function loadLogPhoto(path: string): Promise<DrawableImage> {
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).download(path)
  if (error || !data) throw new Error('Could not download the photo')
  return decodeImage(data)
}
