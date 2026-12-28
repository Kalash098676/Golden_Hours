// A priority queue built on a binary min-heap: the smallest priority comes out
// first. The heap is an array where item i has its children at 2i+1 and 2i+2,
// and a parent is never larger than its children. push and pop are O(log n).

export class PriorityQueue {
  #heap = [];
  #sequence = 0;

  get size() {
    return this.#heap.length;
  }

  push(value, priority) {
    // Equal priorities leave in the order they arrived, so runs are repeatable.
    this.#heap.push({ value, priority, sequence: this.#sequence++ });
    this.#moveUp(this.#heap.length - 1);
  }

  /** Removes and returns the value with the smallest priority. */
  pop() {
    if (this.#heap.length === 0) return undefined;
    const top = this.#heap[0];
    const last = this.#heap.pop();
    if (this.#heap.length > 0) {
      this.#heap[0] = last;
      this.#moveDown(0);
    }
    return top.value;
  }

  #comesBefore(i, j) {
    const a = this.#heap[i];
    const b = this.#heap[j];
    return a.priority !== b.priority ? a.priority < b.priority : a.sequence < b.sequence;
  }

  #swap(i, j) {
    [this.#heap[i], this.#heap[j]] = [this.#heap[j], this.#heap[i]];
  }

  #moveUp(i) {
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.#comesBefore(i, parent)) return;
      this.#swap(i, parent);
      i = parent;
    }
  }

  #moveDown(i) {
    while (true) {
      let smallest = i;
      for (const child of [2 * i + 1, 2 * i + 2]) {
        if (child < this.#heap.length && this.#comesBefore(child, smallest)) smallest = child;
      }
      if (smallest === i) return;
      this.#swap(i, smallest);
      i = smallest;
    }
  }
}
