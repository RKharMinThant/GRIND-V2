// Barcode detection for the Scan tab. The browser's own BarcodeDetector is used when it exists;
// otherwise the `barcode-detector` ponyfill is loaded on demand, with its zxing wasm served from
// our own origin (never a CDN).

export const BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const

export type CodeReader = {
  /** The first barcode found in the frame, or null */
  read: (source: HTMLVideoElement) => Promise<string | null>
}

type DetectorCtor = new (opts: { formats: string[] }) => {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>
}

async function nativeSupportsFormats(): Promise<DetectorCtor | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorCtor & { getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector
  if (!Native) return null
  try {
    const supported = (await Native.getSupportedFormats?.()) ?? []
    // An empty list (some builds) or none of our formats: the ponyfill is the safer reader
    if (!BARCODE_FORMATS.some((f) => supported.includes(f))) return null
  } catch {
    return null
  }
  return Native
}

let ponyfill: Promise<DetectorCtor> | null = null

/** The ponyfill, with the wasm pointed at a file Vite fingerprints and serves from our origin. */
function loadPonyfill(): Promise<DetectorCtor> {
  ponyfill ??= (async () => {
    const [mod, wasm] = await Promise.all([
      import('barcode-detector/ponyfill'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ])
    const wasmUrl = wasm.default
    mod.prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path),
      },
      fireImmediately: false,
    })
    return mod.BarcodeDetector as unknown as DetectorCtor
  })().catch((e) => {
    ponyfill = null
    throw e
  })
  return ponyfill
}

export async function createCodeReader(): Promise<CodeReader> {
  const Ctor = (await nativeSupportsFormats()) ?? (await loadPonyfill())
  const detector = new Ctor({ formats: [...BARCODE_FORMATS] })
  return {
    read: async (video) => {
      const found = await detector.detect(video)
      return found[0]?.rawValue ?? null
    },
  }
}
