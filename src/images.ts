import sharp from 'sharp'
import type { Image, NewImage } from './store.ts'

const FORMATS = ['png', 'jpeg', 'webp', 'heif', 'tiff']
export const SIZES = [1800, 700]
export class BadImage extends Error {}

const open = (file: Buffer) => sharp(file, { limitInputPixels: 100_000_000 })

/** The box around everything that isn't (nearly) transparent. */
async function figureBox(file: Buffer) {
  const { data, info } = await open(file).rotate().ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  const columns = new Uint32Array(info.width), rows = new Uint32Array(info.height)
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++)
    if (data[y * info.width + x]! >= 40) { columns[x]!++; rows[y]!++ }
  // Generated images often carry a stray dot in a corner. One or two pixels never count as the figure.
  const solid = (n: number) => n > 2
  const left = columns.findIndex(solid), right = columns.findLastIndex(solid), top = rows.findIndex(solid), bottom = rows.findLastIndex(solid)
  if (right < 0 || bottom < 0) throw new BadImage('That image is completely transparent.')
  let sum = 0, count = 0
  for (let y = top; y < top + (bottom - top) * .1; y++) for (let x = left; x <= right; x++)
    if (data[y * info.width + x]! >= 40) { sum += x; count++ }
  return { left, top, right, bottom, width: info.width, height: info.height, head: (sum / count - left + .5) / (right - left + 1) }
}

/** The colour behind a photo: the middle value along its left and right edges, so an item touching the edge doesn't count. */
async function edgeColour(file: Buffer) {
  const { data, info } = await open(file).rotate().flatten({ background: '#fff' }).resize({ height: 200 }).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  const middle = (channel: number) => {
    const values: number[] = []
    for (let y = 0; y < info.height; y++) for (const x of [1, info.width - 2]) values.push(data[(y * info.width + Math.max(0, x)) * info.channels + channel]!)
    return values.sort((a, b) => a - b)[values.length >> 1]!
  }
  return `#${[0, 1, 2].map(c => middle(c).toString(16).padStart(2, '0')).join('')}`
}

/** Crops an upload to the figure so every model's feet land on the same floor, and makes the web sizes. */
export async function prepare(file: Buffer): Promise<{ image: Omit<NewImage, 'key'> & { edge: string }; files: { size: number; data: Buffer }[] }> {
  const meta = await open(file).metadata().catch(() => null)
  if (!meta?.format || !FORMATS.includes(meta.format)) throw new BadImage('This is not an image this site can read. Use PNG, WebP or JPG.')
  const box = await figureBox(file)
  const crop = { left: box.left, top: box.top, width: box.right - box.left + 1, height: box.bottom - box.top + 1 }
  // Cut-outs have transparent surroundings; a photo with a background fills its frame.
  const cutout = !!meta.hasAlpha && (crop.width < box.width || crop.height < box.height)
  const files = []
  for (const size of SIZES) files.push({ size, data: await open(file).rotate().extract(crop)
    .resize({ height: size, withoutEnlargement: true }).webp({ quality: 95, alphaQuality: 100 }).toBuffer() })
  return { image: { w: crop.width, h: crop.height, cutout, cx: cutout ? Math.round(box.head * 1000) / 1000 : .5, edge: cutout ? '' : await edgeColour(file) }, files }
}

/** Link preview: figures on the studio grey, 1200 x 630. */
export async function preview(images: Image[], load: (key: string) => Promise<Buffer>) {
  const solo = images.length === 1
  const layers = await Promise.all(images.map(async (img, i) => {
    const { data, info } = await open(await load(img.key))
      .resize({ height: solo ? 1000 : 560, width: solo ? 1100 : 220, fit: 'inside' }).toBuffer({ resolveWithObject: true })
    const centre = 600 + (i - (images.length - 1) / 2) * 225
    if (!solo) return { input: data, left: Math.round(centre - info.width / 2), top: 600 - info.height }
    const input = await sharp(data).extract({ left: 0, top: 0, width: info.width, height: Math.min(info.height, 590) }).toBuffer()
    return { input, left: Math.round(centre - info.width / 2), top: 40 }
  }))
  return sharp({ create: { width: 1200, height: 630, channels: 3, background: '#ececea' } }).composite(layers).jpeg({ quality: 86 }).toBuffer()
}
