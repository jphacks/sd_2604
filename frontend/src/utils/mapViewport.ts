/** 地図の端から少し内側にあるか。端ぎりぎりだと、ピンが切れたりボタンに隠れたりする（#83） */
export function isWellInside(x: number, y: number, width: number, height: number, margin = 48): boolean {
  return x >= margin && x <= width - margin && y >= margin && y <= height - margin
}
