export class ObjectPool<T> {
  private readonly factory: () => T;
  private readonly resetFn: (item: T) => void;
  private readonly inactive: T[] = [];
  public readonly active: T[] = [];

  constructor(factory: () => T, resetFn: (item: T) => void, initialCapacity = 32) {
    this.factory = factory;
    this.resetFn = resetFn;
    for (let i = 0; i < initialCapacity; i++) {
      this.inactive.push(this.factory());
    }
  }

  public acquire(): T {
    const item = this.inactive.length > 0 ? this.inactive.pop()! : this.factory();
    this.resetFn(item);
    this.active.push(item);
    return item;
  }

  public releaseAt(index: number): void {
    const lastIdx = this.active.length - 1;
    const item = this.active[index];
    if (index !== lastIdx) {
      this.active[index] = this.active[lastIdx];
    }
    this.active.pop();
    this.inactive.push(item);
  }

  public clear(): void {
    while (this.active.length > 0) {
      this.inactive.push(this.active.pop()!);
    }
  }
}
