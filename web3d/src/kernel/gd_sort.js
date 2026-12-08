// Godot 的 Array.sort / sort_custom（core/templates/sort_array.h 的 introsort）照原样翻过来。
// 它不稳定：比较结果相等的两项，排完谁先谁后取决于算法本身。JS 自带的 sort 是稳定的，结果会不一样，
// 逻辑里凡是 sort 的地方都用这里的 gdSort，Godot 版和网页版才能一步不差。
// less(a, b) 是「a 应排在 b 前面」（Godot 的 sort_custom 回调）；不给就按 < 比。
const THRESHOLD = 16;

export function gdSort(arr, less = (a, b) => a < b) {
  const n = arr.length;
  if (n === 0) return arr;
  introsort(arr, less, 0, n, bitlog(n) * 2);
  finalInsertionSort(arr, less, 0, n);
  return arr;
}

function bitlog(n) { let k = 0; while (n !== 1) { n = Math.floor(n / 2); k++; } return k; }

function median3(a, c, i, j, k) {
  const x = a[i], y = a[j], z = a[k];
  if (c(x, y)) { if (c(y, z)) return j; else if (c(x, z)) return k; else return i; }
  else if (c(x, z)) return i;
  else if (c(y, z)) return k;
  return j;
}

function pushHeap(a, c, first, hole, top, value) {
  let parent = Math.trunc((hole - 1) / 2);
  while (hole > top && c(a[first + parent], value)) { a[first + hole] = a[first + parent]; hole = parent; parent = Math.trunc((hole - 1) / 2); }
  a[first + hole] = value;
}
function adjustHeap(a, c, first, hole, len, value) {
  const top = hole;
  let second = 2 * hole + 2;
  while (second < len) {
    if (c(a[first + second], a[first + second - 1])) second--;
    a[first + hole] = a[first + second]; hole = second; second = 2 * (second + 1);
  }
  if (second === len) { a[first + hole] = a[first + second - 1]; hole = second - 1; }
  pushHeap(a, c, first, hole, top, value);
}
function popHeapTo(a, c, first, last, result, value) { a[result] = a[first]; adjustHeap(a, c, first, 0, last - first, value); }
function popHeap(a, c, first, last) { popHeapTo(a, c, first, last - 1, last - 1, a[last - 1]); }
function makeHeap(a, c, first, last) {
  if (last - first < 2) return;
  const len = last - first;
  let parent = Math.trunc((len - 2) / 2);
  for (;;) { adjustHeap(a, c, first, parent, len, a[first + parent]); if (parent === 0) return; parent--; }
}
function partialSort(a, c, first, last, middle) {
  makeHeap(a, c, first, middle);
  for (let i = middle; i < last; i++) if (c(a[i], a[first])) popHeapTo(a, c, first, middle, i, a[i]);
  while (middle - first > 1) popHeap(a, c, first, middle--);
}

// 注意 Godot 的 partitioner 拿的是「指向主元的位置」，交换时主元换了位置就跟着换。
function partition(a, c, first, last, pivot) {
  for (;;) {
    while (first !== pivot && c(a[first], a[pivot])) first++;
    last--;
    while (last !== pivot && c(a[pivot], a[last])) last--;
    if (first >= last) return first;
    if (pivot === first) pivot = last; else if (pivot === last) pivot = first;
    const t = a[first]; a[first] = a[last]; a[last] = t;
    first++;
  }
}

function introsort(a, c, first, last, depth) {
  while (last - first > THRESHOLD) {
    if (depth === 0) { partialSort(a, c, first, last, last); return; }
    depth--;
    const cut = partition(a, c, first, last, median3(a, c, first, first + Math.trunc((last - first) / 2), last - 1));
    introsort(a, c, cut, last, depth);
    last = cut;
  }
}

function unguardedLinearInsert(a, c, last, value) {
  let next = last - 1;
  while (c(value, a[next])) { a[last] = a[next]; last = next; next--; }
  a[last] = value;
}
function linearInsert(a, c, first, last) {
  const val = a[last];
  if (c(val, a[first])) { for (let i = last; i > first; i--) a[i] = a[i - 1]; a[first] = val; }
  else unguardedLinearInsert(a, c, last, val);
}
function insertionSort(a, c, first, last) {
  if (first === last) return;
  for (let i = first + 1; i !== last; i++) linearInsert(a, c, first, i);
}
function finalInsertionSort(a, c, first, last) {
  if (last - first > THRESHOLD) {
    insertionSort(a, c, first, first + THRESHOLD);
    for (let i = first + THRESHOLD; i !== last; i++) unguardedLinearInsert(a, c, i, a[i]);
  } else insertionSort(a, c, first, last);
}
