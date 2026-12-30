// playground/string_test.ts
export function formatGreeting(name: string, count: number): string {
  const intro = "Merhaba " + name;
  const message = `${intro}! Toplam işlem sayısı: ${count}`;
  return message;
}