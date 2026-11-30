/** PNG out of a canvas. */
export function canvasToPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png')
  })
}

export function canShareFiles(file: File): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Opens the share sheet with the image, or saves it when the device can't share files. Returns what happened. */
export async function shareImage(blob: Blob, filename: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: 'image/png' })
  if (canShareFiles(file)) {
    try {
      // Files only: a title or text hides Save Image and Instagram in the iOS share sheet
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (e) {
      // Closing the share sheet is a choice, not a failure
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      throw e
    }
  }
  downloadBlob(blob, filename)
  return 'downloaded'
}

export function canCopyImage(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.clipboard?.write && typeof ClipboardItem !== 'undefined'
}

/** Puts the PNG on the clipboard. Returns false when this browser can't. */
export async function copyImage(blob: Blob): Promise<boolean> {
  if (!canCopyImage()) return false
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return false
    throw e
  }
}
