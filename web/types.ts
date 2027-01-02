export type Shot = { key: string; label: string; w: number; h: number; cutout: boolean; cx: number; kind: 'pose' | 'outfit'; from: string }
export const picture = (s: Pick<Shot, 'from' | 'key'>, size: 700 | 1800) => `${s.from}${s.key}-${size}.webp`
export type Person = { slug: string; name: string; category: string; note: string; height: number | null; size: string; age: string; hair: string; suits: string; images: Shot[] }
export type Data = { site: { name: string; tagline: string; contact: string; store: boolean; feed: boolean; book: boolean }; models: Person[]; open: string | null }

/** Someone a visitor can choose, and the picture their face comes from. */
export type Cast = { slug: string; name: string; face: Pick<Shot, 'key' | 'cx' | 'from'> }
/** A model image wearing a product, and who is in it. */
export type Worn = Shot & { model: Pick<Person, 'slug' | 'name' | 'category' | 'height' | 'size'> }
export type Product = { slug: string; name: string; price: string; note: string; sizes: string[]; caption: string; cover: '' | 'close' | 'full' | 'group' | 'flat'; likes: number | null; size: '' | 'one' | 'four'
  /** Whether the store sells it, so the feed can link there. */
  shop: boolean; flat: Pick<Shot, 'key' | 'w' | 'h' | 'cutout' | 'from'> & { edge: string }; worn: Worn[] }
/** The wording set in the admin. */
export type Words = Record<'storeLine' | 'storeHint' | 'feedLine' | 'feedHint' | 'feedBio' | 'feedFollowers' | 'feedFollowing' | 'feedEndTitle' | 'feedEndText' | 'bookLine' | 'bookTitle' | 'bookHint' | 'bookEndTitle' | 'bookEndText', string>
type Site = { name: string; contact: string; words: Words }
export type StoreData = { page: 'store'; site: Site; open: string | null; products: Product[]; cast: Cast[] }
type Pic = Omit<Shot, 'kind' | 'label'> & { edge: string }
/** A post of their own pictures: the cover, and any more to swipe to. */
export type Photo = Pic & { id: string; caption: string; likes: number | null; more: Pic[] }
export type FeedData = { page: 'feed'; site: Site; open: string | null; order: string[]; photos: Photo[]; products: Product[]; cast: Cast[] }
export type BookData = Omit<StoreData, 'page'> & { page: 'lookbook' }
export type WelcomeData = { page: 'welcome'; site: { name: string; contact: string }; code: string; brand: string; doors: string[]; cast: Cast[]; products: Product[] }

/** A client's flat lay, and a finished picture. The server only sends clean addresses once a job is final. */
export type Piece = { id: number; name: string; cutout: boolean; edge: string; small: string; big: string }
export type Made = Piece & { item: number | null; cx: number; status: 'new' | 'approved' | 'change'; note: string }
export type ClientJob = { id: number; title: string; stage: 'making' | 'preview' | 'final'; at: string; waiting: boolean; message: string; models: string[]; packs: number[]; items: Piece[]; results: Made[] }
export type ClientData = { page: 'client'; site: { name: string; contact: string }; code: string; name: string; account: 'mine' | 'add' | 'new' | ''; jobs: ClientJob[] }
export type Note = { id: number; theirs: boolean; body: string; at: string; seen: boolean }
export type Me = { name: string; contact: string; jobs: ClientJob[]; notes: Note[] }
export type AccountData = { page: 'account'; view: 'in' | 'reset' | 'expired'; site: { name: string; contact: string }; cast: Cast[]; me: Me | null }
