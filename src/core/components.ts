/**
 * 4-连通域标注（BFS），供宽度检测按笔画/沟槽逐域报告最细处。
 * 返回 labels：0 = 背景，1..k = 连通域编号。
 */
export function labelComponents(feature: Uint8Array, N: number): Uint16Array {
  const labels = new Uint16Array(N * N);
  let next = 1;
  const stack: number[] = [];
  for (let start = 0; start < N * N; start++) {
    if (!feature[start] || labels[start]) continue;
    labels[start] = next;
    stack.length = 0;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % N;
      const y = (i / N) | 0;
      if (x > 0) {
        const j = i - 1;
        if (feature[j] && !labels[j]) { labels[j] = next; stack.push(j); }
      }
      if (x < N - 1) {
        const j = i + 1;
        if (feature[j] && !labels[j]) { labels[j] = next; stack.push(j); }
      }
      if (y > 0) {
        const j = i - N;
        if (feature[j] && !labels[j]) { labels[j] = next; stack.push(j); }
      }
      if (y < N - 1) {
        const j = i + N;
        if (feature[j] && !labels[j]) { labels[j] = next; stack.push(j); }
      }
    }
    next++;
    if (next >= 65535) break;
  }
  return labels;
}
