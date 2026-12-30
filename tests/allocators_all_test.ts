// playground/allocators_all_test.ts

// 1. Çıplak C Seviyesi malloc, free ve alloca
export function testRawMemory(): boolean {
  const heapPtr = malloc(64);
  free(heapPtr);

  // Stack üzerinde geçici 128 bayt
  const stackPtr = alloca(128);

  return true;
}

// 2. Arena Allocator (Bump + Reset + RAII)
export function testArena(): boolean {
  using arena = new Arena(1024);

  const b1 = arena.alloc(32);
  const b2 = arena.alloc(64);

  arena.reset(); // Başa sar

  const b3 = arena.alloc(128);
  return true;
}

// 3. Pool Allocator (Slab / Chunk Reuse)
export function testPool(): boolean {
  // Her biri 32 bayt olan 4 blokluk havuz
  using pool = new Pool(32, 4);

  const p1 = pool.alloc();
  const p2 = pool.alloc();

  // p1 bloğunu havuza iade et (tekil free serbesttir!)
  pool.free(p1);

  // Havuzdan tekrar iste (p1 bloğu anında yeniden tahsis edilir)
  const p3 = pool.alloc();

  return true;
}

// 4. FixedBuffer Allocator
export function testFixedBuffer(): boolean {
  using fb = new FixedBuffer(512);

  const f1 = fb.alloc(64);
  fb.reset();
  const f2 = fb.alloc(128);

  return true;
}