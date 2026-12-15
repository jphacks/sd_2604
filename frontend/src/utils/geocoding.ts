import type { Destination } from '../types/index'

/** 目的地検索の候補。UI に表示してユーザーに選んでもらう */
export interface PlaceCandidate {
  id: string
  name: string
  address: string
  lat: number
  lng: number
}

interface SourceCandidate extends PlaceCandidate {
  source: 'photon' | 'gsi'
  /** 検索元 API が返した順位 (0 始まり) */
  rank: number
  isStation: boolean
  isAddress: boolean
  isLowValue: boolean
}

interface SearchContext {
  query: string
  tokens: string[]
  isStationQuery: boolean
  isAddressLike: boolean
  near: Destination | null
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: {
    osm_type?: string
    osm_id?: number
    osm_key?: string
    osm_value?: string
    name?: string
    state?: string
    county?: string
    city?: string
    district?: string
    locality?: string
  }
}

interface GsiFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: { title?: string }
}

// OSM ベースの検索 (Photon) と国土地理院の住所検索を併用する。
// Nominatim は「仙台駅」のような駅名や番地付き住所を引けないため使わない。
const PHOTON_URL = 'https://photon.komoot.io/api/'
const GSI_URL = 'https://msearch.gsi.go.jp/address-search/AddressSearch'
const JAPAN_BBOX = '122,20,154,46'
const MAX_CANDIDATES = 5

// よく使われる略称。Photon は略称では店舗を引けない
const QUERY_ALIASES: Array<[RegExp, string]> = [
  [/スタバ/g, 'スターバックス'],
  [/ファミマ/g, 'ファミリーマート'],
  [/ミスド/g, 'ミスタードーナツ'],
  [/マクド(?!ナルド)/g, 'マクドナルド'],
  [/ドンキ(?!ホーテ)/g, 'ドン・キホーテ'],
]

// 名前は一致しても待ち合わせ場所としては不適切な地物 (通路・案内板・駐輪場など)
const LOW_VALUE_TAGS = new Set([
  'amenity:atm',
  'amenity:bench',
  'amenity:bicycle_parking',
  'amenity:bicycle_rental',
  'amenity:parking',
  'amenity:parking_entrance',
  'amenity:ticket_validator',
  'amenity:toilets',
  'amenity:vending_machine',
  'emergency:assembly_point',
  'emergency:defibrillator',
  'emergency:fire_hydrant',
  'information:board',
  'information:map',
  'landuse:construction',
  'public_transport:platform',
  'public_transport:stop_position',
  'railway:platform',
  'railway:stop',
  'railway:subway_entrance',
  'railway:train_station_entrance',
  'shop:vacant',
  'tourism:information',
])

const PREFECTURE_PATTERN = /^(北海道|東京都|京都府|大阪府|.{2,3}県)/

function normalizePlaceText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000・･]+/g, '')
    .replace(/[‐‑‒–—−]/g, '-')
}

function expandAliases(query: string): string {
  return QUERY_ALIASES.reduce((text, [pattern, replacement]) => text.replace(pattern, replacement), query)
}

function isAddressLikeQuery(query: string): boolean {
  return /\d/.test(query) && /[都道府県市区町村郡]|丁目|番地/.test(query)
}

function bigrams(value: string): string[] {
  if (value.length < 2) return value ? [value] : []
  const grams: string[] = []
  for (let index = 0; index < value.length - 1; index += 1) {
    grams.push(value.slice(index, index + 2))
  }
  return grams
}

/** 2 文字ずつの重なりで文字列の近さを 0〜1 で測る (Dice 係数)。日本語の表記ゆれに強い */
function similarity(a: string, b: string): number {
  const gramsA = bigrams(a)
  const gramsB = bigrams(b)
  if (gramsA.length === 0 || gramsB.length === 0) return 0

  const counts = new Map<string, number>()
  for (const gram of gramsA) counts.set(gram, (counts.get(gram) ?? 0) + 1)

  let overlap = 0
  for (const gram of gramsB) {
    const count = counts.get(gram) ?? 0
    if (count > 0) {
      overlap += 1
      counts.set(gram, count - 1)
    }
  }
  return (2 * overlap) / (gramsA.length + gramsB.length)
}

function distanceKm(a: Destination, b: Destination): number {
  const toRad = (degrees: number) => (degrees * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.asin(Math.sqrt(h))
}

function joinAddress(parts: Array<string | undefined>): string {
  const result: string[] = []
  for (const part of parts) {
    const value = part?.trim()
    if (value && !result.includes(value)) result.push(value)
  }
  return result.join('')
}

/** GeoJSON の [経度, 緯度] を検証して取り出す */
function readPoint(coordinates: unknown): Destination | null {
  if (!Array.isArray(coordinates)) return null
  const [lng, lat] = coordinates as unknown[]
  if (typeof lat !== 'number' || typeof lng !== 'number') return null
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  return { lat, lng }
}

function toPhotonCandidate(feature: PhotonFeature, rank: number): SourceCandidate | null {
  const point = readPoint(feature.geometry?.coordinates)
  const props = feature.properties
  const rawName = props?.name?.trim()
  if (!point || !props || !rawName) return null
  const { lat, lng } = point

  const tag = `${props.osm_key ?? ''}:${props.osm_value ?? ''}`
  const isStation = tag === 'railway:station' || tag === 'railway:halt'
  const name = isStation && !rawName.endsWith('駅') ? `${rawName}駅` : rawName
  // 「一丁目」だけの locality は町名が欠けていて誤解を招くので住所に含めない
  const locality = props.locality && !/^[0-9一二三四五六七八九十]+丁目$/.test(props.locality) ? props.locality : undefined
  const county = props.county && !props.county.endsWith('振興局') ? props.county : undefined

  return {
    id: `photon:${props.osm_type ?? ''}${props.osm_id ?? `${lat},${lng}`}`,
    name,
    address: joinAddress([props.state, county, props.city, props.district, locality]),
    lat,
    lng,
    source: 'photon',
    rank,
    isStation,
    isAddress: false,
    isLowValue: LOW_VALUE_TAGS.has(tag) || (props.osm_key === 'highway' && props.osm_value !== 'bus_stop'),
  }
}

function toGsiCandidate(feature: GsiFeature, rank: number): SourceCandidate | null {
  const point = readPoint(feature.geometry?.coordinates)
  const title = feature.properties?.title?.trim()
  if (!point || !title) return null
  const { lat, lng } = point

  const isAddress = PREFECTURE_PATTERN.test(title)
  return {
    id: `gsi:${title}:${lat},${lng}`,
    name: title,
    address: isAddress ? title : '',
    lat,
    lng,
    source: 'gsi',
    rank,
    isStation: false,
    isAddress,
    isLowValue: false,
  }
}

async function fetchJson<T>(url: URL, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url.toString(), { signal })
  if (!response.ok) throw new Error(`Place search failed: ${response.status}`)
  return (await response.json()) as T
}

async function searchPhoton(
  query: string,
  near: Destination | null,
  signal: AbortSignal | undefined,
  options: { limit: number; osmTag?: string },
): Promise<SourceCandidate[]> {
  const url = new URL(PHOTON_URL)
  url.searchParams.set('q', query)
  url.searchParams.set('limit', String(options.limit))
  url.searchParams.set('bbox', JAPAN_BBOX)
  if (options.osmTag) url.searchParams.set('osm_tag', options.osmTag)
  if (near) {
    // 近さの優先付けに使うだけなので、外部に送る座標は約 1km の精度に丸める
    url.searchParams.set('lat', near.lat.toFixed(2))
    url.searchParams.set('lon', near.lng.toFixed(2))
  }

  const data = await fetchJson<{ features?: PhotonFeature[] }>(url, signal)
  return (data.features ?? [])
    .map((feature, index) => toPhotonCandidate(feature, index))
    .filter((candidate): candidate is SourceCandidate => candidate !== null)
}

async function searchGsi(query: string, signal: AbortSignal | undefined): Promise<SourceCandidate[]> {
  const url = new URL(GSI_URL)
  url.searchParams.set('q', query)

  const data = await fetchJson<GsiFeature[]>(url, signal)
  if (!Array.isArray(data)) return []
  return data
    .slice(0, 10)
    .map((feature, index) => toGsiCandidate(feature, index))
    .filter((candidate): candidate is SourceCandidate => candidate !== null)
}

/** 地理院の検索は部分一致で無関係な地名 (「東京駅」→「北海道札幌市東区」) も返すため、名前が合うものだけ残す */
function isRelevantGsiResult(candidate: SourceCandidate, context: SearchContext): boolean {
  if (context.isAddressLike && candidate.isAddress) return true
  const name = normalizePlaceText(candidate.name)
  return name.includes(context.query) || similarity(context.query, name) >= 0.5
}

function scoreCandidate(candidate: SourceCandidate, context: SearchContext): number {
  const name = normalizePlaceText(candidate.name)
  const fullText = normalizePlaceText(candidate.name + candidate.address)

  let score = 100 * similarity(context.query, name)
  if (name === context.query) score += 40
  else if (name.includes(context.query)) score += 15

  // 「スターバックス 仙台」のように空白で区切られた語が名前か住所に含まれているか
  if (context.tokens.length > 1) {
    const covered = context.tokens.filter((token) => fullText.includes(token)).length
    score += (30 * covered) / context.tokens.length
  }

  if (context.isStationQuery && candidate.isStation) score += 40
  if (context.isAddressLike && candidate.isAddress) score += 60
  if (candidate.isLowValue) score -= 40
  score += Math.max(0, 6 - candidate.rank)

  if (context.near) {
    const km = distanceKm(context.near, candidate)
    if (km < 2) score += 15
    else if (km < 10) score += 10
    else if (km < 50) score += 5
  }

  return score
}

/** 地理院の施設名検索は住所を返さないので、近く (500m 以内) の OSM 候補の住所で補う */
function withFallbackAddress(candidate: SourceCandidate, found: SourceCandidate[]): SourceCandidate {
  if (candidate.address) return candidate

  let nearest: SourceCandidate | null = null
  let nearestKm = 0.5
  for (const other of found) {
    if (other.source !== 'photon' || !other.address) continue
    const km = distanceKm(candidate, other)
    if (km < nearestKm) {
      nearest = other
      nearestKm = km
    }
  }
  return nearest ? { ...candidate, address: nearest.address } : candidate
}

function isDuplicate(a: PlaceCandidate, b: PlaceCandidate): boolean {
  const nameA = normalizePlaceText(a.name)
  const nameB = normalizePlaceText(b.name)
  const km = distanceKm(a, b)
  if (nameA === nameB) return km < (nameA.endsWith('駅') ? 1 : 0.2)
  return km < 0.2 && (nameA.includes(nameB) || nameB.includes(nameA))
}

/**
 * 場所名・住所から目的地の候補を探す。関連度の高い順に最大 5 件返す。
 * 検索先がすべて失敗したときは例外を投げる (該当なしは空配列)。
 */
export async function searchPlaces(
  rawQuery: string,
  options: { near?: Destination | null; signal?: AbortSignal } = {},
): Promise<PlaceCandidate[]> {
  const trimmed = rawQuery.normalize('NFKC').trim()
  if (!trimmed) return []

  const expanded = expandAliases(trimmed)
  const near = options.near ?? null
  const context: SearchContext = {
    query: normalizePlaceText(expanded),
    tokens: expanded.split(/[\s\u3000]+/).map(normalizePlaceText).filter(Boolean),
    isStationQuery: expanded.endsWith('駅') && expanded.length > 1,
    isAddressLike: isAddressLikeQuery(trimmed),
    near,
  }

  const requests: Array<Promise<SourceCandidate[]>> = [
    searchPhoton(expanded, near, options.signal, { limit: 15 }),
    searchGsi(trimmed, options.signal),
  ]
  if (context.isStationQuery) {
    // OSM の駅は「仙台」のように「駅」を付けずに登録されているので、駅に絞って別に引く
    requests.push(searchPhoton(expanded.slice(0, -1).trim(), near, options.signal, { limit: 5, osmTag: 'railway:station' }))
  }

  const settled = await Promise.allSettled(requests)
  if (settled.every((result) => result.status === 'rejected')) {
    throw new Error('All place search requests failed')
  }

  const found = settled.flatMap((result) => (result.status === 'fulfilled' ? result.value : []))
  const pool = found
    .filter((candidate) => candidate.source !== 'gsi' || isRelevantGsiResult(candidate, context))
    .map((candidate) => ({ candidate: withFallbackAddress(candidate, found), score: scoreCandidate(candidate, context) }))
    .sort((a, b) => b.score - a.score)

  const topScore = pool[0]?.score ?? 0
  const picked: PlaceCandidate[] = []
  for (const { candidate, score } of pool) {
    if (picked.length >= MAX_CANDIDATES) break
    if (score < topScore * 0.3) break
    if (picked.some((existing) => isDuplicate(existing, candidate))) continue
    picked.push({
      id: candidate.id,
      name: candidate.name,
      address: candidate.address,
      lat: candidate.lat,
      lng: candidate.lng,
    })
  }
  return picked
}

/** 地図で選んだ地点の名前の候補と住所（lookUpPlaceAt の結果） */
export interface PointPlace {
  /** その地点の住所。わからなければ空 */
  address: string
  /** 名前の候補。どれも座標は選んだ地点のまま（名前だけを使い、ピンは動かさない）。住所は address にまとめ、候補には持たせない。最後に住所だけの候補が付く */
  candidates: PlaceCandidate[]
  /** 初めに選んでおく候補。駅か、選んだ地点にごく近い場所。なければ住所の候補 */
  suggested: PlaceCandidate | null
}

const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse'
const GSI_REVERSE_URL = 'https://mreversegeocoder.gsi.go.jp/reverse-geocoder/LonLatToAddress'
// 選んだ地点から、名前の候補にする範囲。駅は建物が大きいので広めに見る
const NAME_RADIUS_KM = 0.12
const STATION_RADIUS_KM = 0.15
// これより近い場所は、その場所を選んだとみなして、初めからその名前にする
const ON_THE_SPOT_KM = 0.025
const STATION_TAGS = new Set(['railway:station', 'railway:halt', 'railway:stop', 'public_transport:station'])
const MAX_POINT_NAMES = 4

interface PhotonReverseFeature extends PhotonFeature {
  properties?: PhotonFeature['properties'] & { street?: string; housenumber?: string; countrycode?: string }
}

/** 国土地理院の逆ジオコーダーが返す町名（「中央一丁目」など）。日本の外や海の上では null */
async function lookUpGsiTownName(point: Destination, signal: AbortSignal | undefined): Promise<string | null> {
  const url = new URL(GSI_REVERSE_URL)
  url.searchParams.set('lat', point.lat.toFixed(6))
  url.searchParams.set('lon', point.lng.toFixed(6))
  const data = await fetchJson<{ results?: { lv01Nm?: string } }>(url, signal)
  const town = data.results?.lv01Nm?.trim()
  return town && town !== '－' ? town : null
}

async function lookUpPhotonNearby(point: Destination, signal: AbortSignal | undefined): Promise<PhotonReverseFeature[]> {
  const url = new URL(PHOTON_REVERSE_URL)
  url.searchParams.set('lat', point.lat.toFixed(6))
  url.searchParams.set('lon', point.lng.toFixed(6))
  url.searchParams.set('limit', '15')
  url.searchParams.set('radius', '1')
  // 端末の言語（Accept-Language）によらず、その土地での名前（日本なら日本語）で返してもらう。指定しないと英語で返ることがある（#68）
  url.searchParams.set('lang', 'default')
  const data = await fetchJson<{ features?: PhotonReverseFeature[] }>(url, signal)
  return data.features ?? []
}

/**
 * 地図で選んだ地点の名前の候補と住所を調べる（#85）。
 * 名前は近くにある駅やお店などから、住所は近くの地物の市区町村と、地理院の町名から作る。
 * 検索先がどちらも失敗したときは例外を投げる。
 */
export async function lookUpPlaceAt(point: Destination, options: { signal?: AbortSignal } = {}): Promise<PointPlace> {
  const [photon, gsi] = await Promise.allSettled([
    lookUpPhotonNearby(point, options.signal),
    lookUpGsiTownName(point, options.signal),
  ])
  if (photon.status === 'rejected' && gsi.status === 'rejected') throw new Error('All place lookups failed')

  const features = photon.status === 'fulfilled' ? photon.value : []
  const town = gsi.status === 'fulfilled' ? gsi.value : null

  const located = features
    .map((feature) => ({ feature, at: readPoint(feature.geometry?.coordinates) }))
    .filter((entry): entry is { feature: PhotonReverseFeature; at: Destination } => entry.at !== null)
    .map((entry) => ({ ...entry, km: distanceKm(point, entry.at) }))
    .sort((a, b) => a.km - b.km)

  // 住所は、いちばん近い地物の市区町村に、地理院の町名（なければ近くの地物の町名）を足す
  const nearest = located[0]?.feature.properties
  const nearestLocality = located[0] && located[0].km < 0.15 ? nearest?.locality : undefined
  const county = nearest?.county && !nearest.county.endsWith('振興局') ? nearest.county : undefined
  const address = nearest
    ? joinAddress([nearest.state, county, nearest.city, nearest.district, town ?? nearestLocality])
    : ''

  const named: Array<{ candidate: PlaceCandidate; km: number; isStation: boolean }> = []
  for (const { feature, km } of located) {
    const props = feature.properties
    const rawName = props?.name?.trim()
    if (!props || !rawName) continue
    const tag = `${props.osm_key ?? ''}:${props.osm_value ?? ''}`
    const isStation = STATION_TAGS.has(tag)
    if (km > (isStation ? STATION_RADIUS_KM : NAME_RADIUS_KM)) continue
    if (!isStation && (LOW_VALUE_TAGS.has(tag) || props.osm_key === 'highway')) continue

    const name = isStation && !rawName.endsWith('駅') ? `${rawName}駅` : rawName
    if (named.some((entry) => normalizePlaceText(entry.candidate.name) === normalizePlaceText(name))) continue
    named.push({
      candidate: { id: `point:${props.osm_type ?? ''}${props.osm_id ?? name}`, name, address: '', lat: point.lat, lng: point.lng },
      km,
      isStation,
    })
  }

  // 駅を先に、それ以外は近い順に並べる
  named.sort((a, b) => Number(b.isStation) - Number(a.isStation) || a.km - b.km)
  const picked = named.slice(0, MAX_POINT_NAMES)
  const addressCandidate: PlaceCandidate | null = address
    ? { id: `point:address:${address}`, name: address, address, lat: point.lat, lng: point.lng }
    : null

  const suggested =
    picked.find((entry) => entry.isStation)?.candidate ??
    picked.find((entry) => entry.km <= ON_THE_SPOT_KM)?.candidate ??
    addressCandidate ??
    picked[0]?.candidate ??
    null

  return {
    address,
    candidates: [...picked.map((entry) => entry.candidate), ...(addressCandidate ? [addressCandidate] : [])],
    suggested,
  }
}
