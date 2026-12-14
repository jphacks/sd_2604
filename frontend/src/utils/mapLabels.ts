import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl'

// 日本語の名前があればそれを、なければその土地での名前を出す
const LOCAL_NAME_FIELD: ExpressionSpecification = ['coalesce', ['get', 'name:ja'], ['get', 'name']]
const LOCAL_NAME_FIELD_JSON = JSON.stringify(LOCAL_NAME_FIELD)

/**
 * 地図の地名を日本語だけにする（#68）。
 * OpenFreeMap の liberty は「CHUO 2-CHOME 中央二丁目」のようにローマ字と併記するので、地名を出す文字のレイヤーを書き換える。
 * 道路番号（ref）のように名前以外を出すレイヤーは触らない。何度呼んでも、書き換えるのは最初の 1 回だけ。
 */
export function showLocalPlaceNames(map: MapLibreMap): void {
  for (const layerId of map.getLayersOrder()) {
    if (map.getLayer(layerId)?.type !== 'symbol') continue
    const field = JSON.stringify(map.getLayoutProperty(layerId, 'text-field') ?? null)
    if (!field.includes('"name') || field === LOCAL_NAME_FIELD_JSON) continue
    map.setLayoutProperty(layerId, 'text-field', LOCAL_NAME_FIELD)
  }
}
