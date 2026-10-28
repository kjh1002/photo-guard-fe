/** 2D 컨텍스트. 브라우저가 캔버스 메모리를 더 내주지 못하면 getContext 가 null 을 주므로 단언 대신 검사한다 */
export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d')
  if (!g) throw new Error('사진을 그릴 수 없어요. 다른 탭을 닫고 다시 시도해 주세요.')
  return g
}
