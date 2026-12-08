// Seats around a poker-style table: evenly spaced along a stadium (two straight sides joined by half
// circles), clockwise from the top centre, like the old circle. Pure; positions in % of the box.
export function stadiumSeats(n: number, box: { w: number; h: number }, track: { w: number; h: number }): { left: number; top: number }[] {
  const cx = box.w / 2, cy = box.h / 2, horiz = track.w >= track.h;
  const r = Math.min(track.w, track.h) / 2, L = Math.abs(track.w - track.h);
  type Seg = { len: number; at: (u: number) => [number, number] };
  const arc = (ox: number, oy: number, a0: number, a1: number): Seg => ({ len: Math.abs(a1 - a0) * r, at: (u) => { const a = a0 + (a1 - a0) * u; return [ox + r * Math.cos(a), oy + r * Math.sin(a)]; } });
  const line = (x0: number, y0: number, x1: number, y1: number): Seg => ({ len: Math.hypot(x1 - x0, y1 - y0), at: (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u] });
  const P = Math.PI;
  const segs: Seg[] = horiz
    ? [line(cx, cy - r, cx + L / 2, cy - r), arc(cx + L / 2, cy, -P / 2, P / 2), line(cx + L / 2, cy + r, cx - L / 2, cy + r), arc(cx - L / 2, cy, P / 2, 1.5 * P), line(cx - L / 2, cy - r, cx, cy - r)]
    : [arc(cx, cy - L / 2, -P / 2, 0), line(cx + r, cy - L / 2, cx + r, cy + L / 2), arc(cx, cy + L / 2, 0, P), line(cx - r, cy + L / 2, cx - r, cy - L / 2), arc(cx, cy - L / 2, P, 1.5 * P)];
  const total = segs.reduce((s, x) => s + x.len, 0);
  return Array.from({ length: n }, (_, i) => {
    let d = (i * total) / n;
    for (const s of segs) {
      if (d <= s.len || s === segs[segs.length - 1]) { const [x, y] = s.at(s.len ? Math.min(1, d / s.len) : 0); return { left: (x / box.w) * 100, top: (y / box.h) * 100 }; }
      d -= s.len;
    }
    return { left: 50, top: 50 };
  });
}
