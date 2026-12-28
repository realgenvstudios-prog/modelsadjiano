export type Shot = { key: string; label: string; w: number; h: number; cutout: boolean; cx: number; kind: 'pose' | 'outfit'; from: string }
export const picture = (s: Pick<Shot, 'from' | 'key'>, size: 700 | 1800) => `${s.from}${s.key}-${size}.webp`
export type Person = { slug: string; name: string; category: string; note: string; height: number | null; size: string; age: string; hair: string; suits: string; images: Shot[] }
export type Data = { site: { name: string; tagline: string; contact: string; store: boolean; feed: boolean }; models: Person[]; open: string | null }

/** Someone a visitor can choose, and the picture their face comes from. */
export type Cast = { slug: string; name: string; face: Pick<Shot, 'key' | 'cx' | 'from'> }
/** A model image wearing a product, and who is in it. */
export type Worn = Shot & { model: Pick<Person, 'slug' | 'name' | 'category' | 'height' | 'size'> }
export type Product = { slug: string; name: string; price: string; note: string; sizes: string[]; flat: Pick<Shot, 'key' | 'w' | 'h' | 'cutout' | 'from'> & { edge: string }; worn: Worn[] }
export type StoreData = { page: 'store'; site: { name: string; contact: string }; open: string | null; products: Product[]; cast: Cast[] }
export type Photo = Omit<Shot, 'kind' | 'label'> & { id: string; edge: string; caption: string }
export type FeedData = { page: 'feed'; site: { name: string; contact: string }; open: string | null; photos: Photo[]; products: Product[]; cast: Cast[] }
export type BookData = Omit<StoreData, 'page'> & { page: 'lookbook' }
export type WelcomeData = { page: 'welcome'; site: { name: string; contact: string }; code: string; brand: string; cast: Cast[]; products: Product[] }

/** A client's flat lay, and a finished picture. The server only sends clean addresses once a job is final. */
export type Piece = { id: number; name: string; cutout: boolean; edge: string; small: string; big: string }
export type Made = Piece & { item: number | null; cx: number; status: 'new' | 'approved' | 'change'; note: string }
export type ClientJob = { id: number; title: string; stage: 'making' | 'preview' | 'final'; packs: number[]; items: Piece[]; results: Made[] }
export type ClientData = { page: 'client'; site: { name: string; contact: string }; code: string; name: string; jobs: ClientJob[] }
