import type { Destination } from '../types/index'

/**
 * 映す場所がわからない（目的地も現在地もない）ときの地図の真ん中と縮尺。特定の場所ではなく、日本全体を映す。
 * 縮尺は MapLibre（512px のタイル）のもの。Leaflet（256px のタイル）では 1 足す
 */
export const OVERVIEW_CENTER: Destination = { lat: 37.5, lng: 137.5 }
export const OVERVIEW_ZOOM = 4

/** 目的地などの場所を映すときの縮尺（MapLibre） */
export const PLACE_ZOOM = 14
