// Seats around a poker-style table: evenly spaced along a stadium (two straight sides joined by half
// circles), clockwise from the top centre, like the old circle. Pure; positions in % of the box.

/** A point on the stadium track at fraction t of its length (0 = top centre, clockwise), with the
 *  direction of travel in degrees (clockwise from +x). Coordinates in the box's own units. */
export function stadiumPath(box: { w: number; h: number }, track: { w: number; h: number }): (t: number) => { x: number; y: number; deg: number } {
  const cx = box.w / 2, cy = box.h / 2, horiz = track.w >= track.h;
  const r = Math.min(track.w, track.h) / 2, L = Math.abs(track.w - track.h);
  type Seg = { len: number; at: (u: number) => [number, number, number] };
  const arc = (ox: number, oy: number, a0: number, a1: number): Seg => ({ len: Math.abs(a1 - a0) * r, at: (u) => { const a = a0 + (a1 - a0) * u; return [ox + r * Math.cos(a), oy + r * Math.sin(a), ((a + Math.PI / 2) * 180) / Math.PI]; } });
  const line = (x0: number, y0: number, x1: number, y1: number): Seg => ({ len: Math.hypot(x1 - x0, y1 - y0), at: (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u, (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI] });
  const P = Math.PI;
  const segs: Seg[] = horiz
    ? [line(cx, cy - r, cx + L / 2, cy - r), arc(cx + L / 2, cy, -P / 2, P / 2), line(cx + L / 2, cy + r, cx - L / 2, cy + r), arc(cx - L / 2, cy, P / 2, 1.5 * P), line(cx - L / 2, cy - r, cx, cy - r)]
    : [arc(cx, cy - L / 2, -P / 2, 0), line(cx + r, cy - L / 2, cx + r, cy + L / 2), arc(cx, cy + L / 2, 0, P), line(cx - r, cy + L / 2, cx - r, cy - L / 2), arc(cx, cy - L / 2, P, 1.5 * P)];
  const total = segs.reduce((s, x) => s + x.len, 0);
  return (t) => {
    let d = (((t % 1) + 1) % 1) * total;
    for (const s of segs) {
      if (d <= s.len || s === segs[segs.length - 1]) { const [x, y, deg] = s.at(s.len ? Math.min(1, d / s.len) : 0); return { x, y, deg }; }
      d -= s.len;
    }
    return { x: cx, y: cy, deg: 0 };
  };
}

export function stadiumSeats(n: number, box: { w: number; h: number }, track: { w: number; h: number }): { left: number; top: number }[] {
  const at = stadiumPath(box, track);
  return Array.from({ length: n }, (_, i) => { const p = at(i / n); return { left: (p.x / box.w) * 100, top: (p.y / box.h) * 100 }; });
}
