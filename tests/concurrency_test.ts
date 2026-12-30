// playground/concurrency_test.ts

// 1. Arka plan iş parçacığı (Worker Thread)
function worker(ch: Channel<number>) {
  let total = 0;
  for (let i = 1; i <= 5; i++) {
    total = total + i;
  }
  // 1 + 2 + 3 + 4 + 5 = 15 değerini kanala gönderir
  ch.send(total);
}

// 2. Ana İş Parçacığı (Main / Consumer)
export function testChannelConcurrency(): number {
  // Kapasitesi 2 olan thread-safe bir kanal oluştur
  const ch = new Channel<number>(2);

  // Arka planda bağımsız bir OS thread'i başlat
  const th = spawn(worker, ch);

  // Kanalda veri hazır olana kadar ana thread uyur (OS seviyesinde condition wait)
  const result = ch.recv();

  // İş parçacığını temizle
  join(th);

  return result;
}