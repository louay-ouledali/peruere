import { AnnotationMode, getDocument, PDFWorker } from 'pdfjs-dist'
import Work from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'

/** Draws the first page. It happens in a worker without any rights, and a file that takes too long is given up. */
export async function firstPage(data: Uint8Array<ArrayBuffer>, canvas: HTMLCanvasElement, width: number): Promise<void> {
  const port = new Work(), worker = PDFWorker.create({ port })
  let late: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, no) => { late = setTimeout(() => no(new Error('This page takes too long to draw.')), 10_000); port.onerror = () => no(new Error('This page can’t be drawn.')) })
  try {
    await Promise.race([limit, (async () => {
      const pdf = await getDocument({ data, worker, enableXfa: false, disableFontFace: false, maxImageSize: 4e7, verbosity: 0 }).promise, page = await pdf.getPage(1)
      const own = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: Math.min(4, (width * Math.min(2, devicePixelRatio)) / own.width) })
      canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height)
      await page.render({ canvas, viewport: view, annotationMode: AnnotationMode.DISABLE }).promise
    })()])
  } finally { clearTimeout(late); worker.destroy(); port.terminate() }
}
