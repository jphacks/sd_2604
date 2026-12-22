/** 場所の見出し。main を大きく出し、sub（住所）を添える */
export interface PlaceLabel {
  main: string
  sub: string | null
}

/**
 * 場所の名前と住所から、見出しを作る。
 * 名前があれば名前を主にして住所を添え、名前がない（住所で決めた・名前が住所と同じ）ときは住所だけにする。
 */
export function getPlaceLabel(name?: string | null, address?: string | null): PlaceLabel | null {
  const trimmedName = name?.trim() ?? ''
  const trimmedAddress = address?.trim() ?? ''
  if (trimmedName && trimmedName !== trimmedAddress) return { main: trimmedName, sub: trimmedAddress || null }
  if (trimmedAddress) return { main: trimmedAddress, sub: null }
  return null
}

/** 1 行で書くとき。「名前（住所）」か「住所」 */
export function formatPlaceLabel(label: PlaceLabel): string {
  return label.sub ? `${label.main}（${label.sub}）` : label.main
}
