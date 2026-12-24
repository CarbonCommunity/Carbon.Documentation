/** How a picture goes onto a sign of another shape: it covers all of it, all of it shows, or it's pulled into shape. */
export type PictureFit = 'cover' | 'contain' | 'stretch'

interface Source {
  file: Blob
  fit: PictureFit
}

/** What a picture was made from, to fit it another way. Only known until the page is closed. */
const sources = new Map<string, Source>()
const MOST_SOURCES = 100
export const sourceOf = (picture: string) => sources.get(picture)

const ids = new Map<string, string>()

/** A short name for a picture, the same for the same one. */
export function pictureId(picture: string) {
  let id = ids.get(picture)
  if (!id) ids.set(picture, (id = `own-${ids.size + 1}`))
  return id
}

export const urlOf = (picture: string) => `data:image/png;base64,${picture}`

export function blobOf(picture: string) {
  return new Blob([Uint8Array.from(atob(picture), (x) => x.charCodeAt(0))], { type: 'image/png' })
}

function textOf(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** Makes a picture file into one for a sign: a PNG in the size the game has for it, as base64. */
export async function makePicture(file: Blob, { width, height }: { width: number; height: number }, fit: PictureFit): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    // Drawings without a size of their own.
    const [ownWidth, ownHeight] = [image.naturalWidth || width, image.naturalHeight || height]
    const across = width / ownWidth
    const down = height / ownHeight
    const scale = fit === 'cover' ? Math.max(across, down) : Math.min(across, down)
    const [w, h] = fit === 'stretch' ? [width, height] : [ownWidth * scale, ownHeight * scale]
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d')!
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('The browser couldn’t make a picture of it')
    const picture = await textOf(blob)
    sources.delete(picture)
    sources.set(picture, { file, fit })
    if (sources.size > MOST_SOURCES) sources.delete(sources.keys().next().value!)
    return picture
  } finally {
    URL.revokeObjectURL(url)
  }
}
