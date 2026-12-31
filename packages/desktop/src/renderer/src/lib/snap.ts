const LOOKS = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'font-family', 'font-size', 'font-weight', 'text-anchor', 'dominant-baseline'] as const
/** A drawing of the page as a picture, with the colours it has right now and the ground of the page behind it. Twice as large, so it stays sharp. */
export async function snap(svg: SVGSVGElement, scale = 2): Promise<Blob> {
  const { width, height } = svg.getBoundingClientRect(), copy = svg.cloneNode(true) as SVGSVGElement, now = [svg, ...svg.querySelectorAll('*')], then = [copy, ...copy.querySelectorAll('*')]
  // A picture of its own knows nothing of the styles of the page.
  now.forEach((x, i) => { const st = getComputedStyle(x), to = then[i] as SVGElement; for (const l of LOOKS) { const v = st.getPropertyValue(l); if (v) to.style.setProperty(l, v) } })
  const box = svg.viewBox.baseVal
  if (!box?.width) copy.setAttribute('viewBox', `0 0 ${width} ${height}`)
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); copy.setAttribute('width', String(width)); copy.setAttribute('height', String(height))
  const img = new Image()
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`
  await img.decode()
  const edge = 16, canvas = document.createElement('canvas')
  canvas.width = Math.ceil((width + 2 * edge) * scale); canvas.height = Math.ceil((height + 2 * edge) * scale)
  const c = canvas.getContext('2d')!
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ground').trim() || '#fff'; c.fillRect(0, 0, canvas.width, canvas.height)
  c.drawImage(img, edge * scale, edge * scale, width * scale, height * scale)
  const blob = await new Promise<Blob | null>((ok) => { canvas.toBlob(ok, 'image/png') })
  if (!blob) throw new Error('No picture could be made of this.')
  return blob
}
export const canCopyPictures = (): boolean => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write
export const copyPicture = async (svg: SVGSVGElement): Promise<void> => navigator.clipboard.write([new ClipboardItem({ 'image/png': await snap(svg) })])
