/** Chuỗi từ điển có `mã` -> <code>. */
export function Rich({ text }: { text: string }) {
  return text.split("`").map((part, i) =>
    // biome-ignore lint/suspicious/noArrayIndexKey: chuỗi tĩnh
    i % 2 ? <code key={i}>{part}</code> : part,
  );
}
