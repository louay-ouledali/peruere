// The embers, as the setup inside Peruere has them (renderer/src/setup/embers.ts): some 3,400 sparks that take the shape of what a page asks for.
// Here they also build the logo while the files move in, fall off it when they move out, and come to a mouse that is held down.
using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Peruere {
  enum Effect { Fire, Scan, Ripple, Stars }
  /// <summary>Drawn in red (the colour), green (light) and blue (warm). `Group` says which part of the figure a point belongs to.</summary>
  sealed class Figure { public double W = 400, H = 400; public Effect Effect; public bool Wide; public Action<DrawingContext> Draw; public Func<double, double, int> Group; }

  sealed class Embers {
    const int MANY = 3400, STEP = 2, SOFT = 4;
    enum Way { Set, Whirl, Fall }
    sealed class Ember { public double X, Y, R, S, SX, SY, TX, TY, Wait, Long, Bend, Lift, OX, OY, VX, VY, Order, Turn; public int K, G; public Way Way; }
    struct Spark { public double X, Y, At, Long, V, W, S; }

    readonly Ember[] all = new Ember[MANY]; readonly List<Spark> sparks = new List<Spark>(); readonly Random random = new Random(7);
    readonly bool still; double w, h, scale, now, last, since, boxW, boxH, big = 1, flown = -1; Point mid; Figure figure; bool falls;
    /// <summary>The sparks, and the light they throw around them.</summary>
    public WriteableBitmap Sharp, Glow; int[] soft, soft2; Int32Rect was;
    /// <summary>Where the mouse is, and whether it is held down.</summary>
    public Point? Mouse; public bool Held;
    /// <summary>How much of the figure stands, from its foot up. The rest circles around it, or has fallen.</summary>
    public double Part = 1; public ISet<int> Lit;
    static readonly int[] RED = { 0xe6, 0x1e, 0x3e }, LIGHT = { 0xf6, 0xf1, 0xf1 }, WARM = { 0xff, 0x8a, 0x4a };

    public Embers(bool still) { this.still = still; for (int i = 0; i < MANY; i++) all[i] = new Ember { R = random.NextDouble(), S = 1.1 + Math.Pow(random.NextDouble(), 2) * 1.9, Turn = random.NextDouble() * Math.PI * 2 }; }
    public void Fit(double width, double height, double dpi) {
      bool first = Sharp == null; w = width; h = height; scale = Math.Min(2, dpi);
      Sharp = new WriteableBitmap((int)Math.Ceiling(w * scale), (int)Math.Ceiling(h * scale), 96, 96, PixelFormats.Pbgra32, null);
      Glow = new WriteableBitmap((int)Math.Ceiling(w / SOFT), (int)Math.Ceiling(h / SOFT), 96, 96, PixelFormats.Pbgra32, null);
      soft = new int[Glow.PixelWidth * Glow.PixelHeight * 3]; soft2 = new int[soft.Length]; was = new Int32Rect(0, 0, Sharp.PixelWidth, Sharp.PixelHeight);
      if (first) foreach (var p in all) { p.X = w * random.NextDouble(); p.Y = h * (1 + random.NextDouble() * 0.4); }
    }

    /// <summary>`part`: how much of it stands at the start. `leaves`: what doesn't stand falls down instead of circling.</summary>
    public void Take(Figure f, double part = 1, bool leaves = false) {
      figure = f; since = now; Part = part; falls = leaves; flown = -1;
      var points = Points(f); if (points.Count == 0) return;
      for (int i = points.Count - 1; i > 0; i--) { int j = random.Next(i + 1); var t = points[i]; points[i] = points[j]; points[j] = t; }
      double bx = w * (f.Wide ? 0.035 : 0.08), by = h * 0.16, bw = w * (f.Wide ? 0.43 : 0.34), bh = h * 0.64, s = Math.Min(bw / f.W, bh / f.H), ox = bx + (bw - f.W * s) / 2, oy = by + (bh - f.H * s) / 2;
      var to = new double[MANY][]; for (int i = 0; i < MANY; i++) { var p = points[i % points.Count]; to[i] = new[] { ox + (p[0] + random.NextDouble() * STEP) * s, oy + (p[1] + random.NextDouble() * STEP) * s, p[2], f.Group == null ? 0 : f.Group(p[0], p[1]) }; }
      // Neighbours stay neighbours, so the cloud flows from one figure into the next.
      Array.Sort(to, (a, b) => (a[0] + a[1] * 0.25).CompareTo(b[0] + b[1] * 0.25)); Array.Sort(all, (a, b) => (a.X + a.Y * 0.25).CompareTo(b.X + b.Y * 0.25));
      big = Math.Max(0.85, Math.Min(1.7, s * f.W / 340)); mid = new Point(bx + bw / 2, by + bh / 2); boxW = f.W * s; boxH = f.H * s;
      for (int i = 0; i < MANY; i++) { var p = all[i]; p.TX = to[i][0]; p.TY = to[i][1]; p.K = (int)to[i][2]; p.G = (int)to[i][3]; }
      // The order in which they come: from the foot up, with a ragged edge like a flame.
      var up = all.OrderByDescending(p => p.TY + (p.R - 0.5) * boxH * 0.14).ToArray(); for (int i = 0; i < MANY; i++) { up[i].Order = (i + 1.0) / MANY; Go(up[i], up[i].Order <= Part ? Way.Set : Way.Whirl, false); }
    }
    static List<double[]> Points(Figure f) {
      var v = new DrawingVisual(); using (var g = v.RenderOpen()) f.Draw(g);
      var b = new RenderTargetBitmap((int)f.W, (int)f.H, 96, 96, PixelFormats.Pbgra32); b.Render(v); var px = new byte[(int)f.W * (int)f.H * 4]; b.CopyPixels(px, (int)f.W * 4, 0);
      var list = new List<double[]>();
      for (int y = 0; y < (int)f.H; y += STEP) for (int x = 0; x < (int)f.W; x += STEP) { int i = (y * (int)f.W + x) * 4; if (px[i + 3] > 110) list.Add(new double[] { x, y, px[i + 2] > px[i + 1] && px[i + 2] > px[i] ? 0 : px[i + 1] >= px[i] ? 1 : 2 }); }
      return list;
    }
    void Go(Ember p, Way way, bool quick) {
      p.Way = way; p.SX = p.X; p.SY = p.Y; p.Wait = now + random.NextDouble() * (quick ? 0.09 : 0.42); p.Long = quick ? 0.75 + p.R * 0.35 : 0.9 + p.R * 0.5; p.Bend = (p.R - 0.5) * (quick ? 90 : 190); p.Lift = quick ? 20 + p.R * 50 : 60 + p.R * 130;
      if (way == Way.Fall) { p.VX = (p.R - 0.5) * 60; p.VY = -20 - random.NextDouble() * 60; p.OX = p.OY = 0; }
    }
    /// <summary>Everything flies up: the end.</summary>
    public void Fly() { flown = now; foreach (var p in all) { p.VX = (p.X - mid.X) * (0.8 + random.NextDouble() * 1.6); p.VY = -120 - random.NextDouble() * 640; p.SX = p.X; p.SY = p.Y; } }
    /// <summary>A push from one point. What stands comes back by itself.</summary>
    public void Push(Point at, double wide, double hard) {
      if (still) return;
      foreach (var p in all) { double dx = p.X - at.X, dy = p.Y - at.Y, r = Math.Sqrt(dx * dx + dy * dy) + 1; if (r > wide || p.Way == Way.Fall) continue; double push = hard * (1 - r / wide) * (0.6 + 0.8 * p.R); p.VX += dx / r * push; p.VY += dy / r * push; }
      for (int i = 0; i < 22; i++) Spit(at.X, at.Y, 6);
    }
    public Point Middle { get { return mid; } }
    /// <summary>One spark from the edge of a button.</summary>
    public void Spit(double x, double y, double r) { if (still || sparks.Count > 160) return; double a = random.NextDouble() * Math.PI * 2; sparks.Add(new Spark { X = x + Math.Cos(a) * r, Y = y + Math.Sin(a) * r, At = now, Long = 0.5 + random.NextDouble() * 0.8, V = 40 + random.NextDouble() * 90, W = random.NextDouble() * 6, S = 1.4 + random.NextDouble() * 2 }); }

    /// <summary>Paints the moment `t`, in seconds.</summary>
    public unsafe void Paint(double t) {
      double dt = Math.Max(0, Math.Min(0.05, t - last)); last = now = t; if (figure == null) return;
      Sharp.Lock();
      try {
        int* px = (int*)Sharp.BackBuffer; int width = Sharp.PixelWidth, height = Sharp.PixelHeight, line = Sharp.BackBufferStride / 4;
        for (int y = was.Y; y < was.Y + was.Height; y++) { int* row = px + y * line; for (int x = was.X; x < was.X + was.Width; x++) row[x] = 0; }
        Array.Clear(soft, 0, soft.Length); int x0 = width, y0 = height, x1 = 0, y1 = 0;
        foreach (var p in all) {
          double a = Step(p, t, dt); if (a <= 0) continue; var c = p.K == 0 ? RED : p.K == 1 ? LIGHT : WARM;
          Dot(px, line, width, height, p.X, p.Y, p.S * big, c, Math.Min(1, Math.Max(0.05, a)), ref x0, ref y0, ref x1, ref y1);
        }
        if (!still) {
          if (sparks.Count < 46 && flown < 0 && random.NextDouble() < 0.32) { var p = all[random.Next(MANY)]; if (p.Way != Way.Fall) sparks.Add(new Spark { X = p.X, Y = p.Y, At = t, Long = 1.3 + random.NextDouble() * 2.2, V = 24 + random.NextDouble() * 60, W = random.NextDouble() * 6, S = 1 + random.NextDouble() * 1.8 }); }
          sparks.RemoveAll(s => t - s.At >= s.Long);
          foreach (var s in sparks) { double q = (t - s.At) / s.Long; Dot(px, line, width, height, s.X + Math.Sin(t * 1.7 + s.W) * 14 * q, s.Y - s.V * q * s.Long, s.S, WARM, (1 - q) * 0.85, ref x0, ref y0, ref x1, ref y1); }
        }
        var next = x1 > x0 && y1 > y0 ? new Int32Rect(x0, y0, x1 - x0, y1 - y0) : new Int32Rect(0, 0, 0, 0); var both = was.IsEmpty || was.Width == 0 ? next : next.Width == 0 ? was : Union(was, next);
        if (both.Width > 0) Sharp.AddDirtyRect(both); was = next;
      } finally { Sharp.Unlock(); }
      Shine();
    }
    static Int32Rect Union(Int32Rect a, Int32Rect b) { int x = Math.Min(a.X, b.X), y = Math.Min(a.Y, b.Y); return new Int32Rect(x, y, Math.Max(a.X + a.Width, b.X + b.Width) - x, Math.Max(a.Y + a.Height, b.Y + b.Height) - y); }

    /// <summary>Moves one ember on, and says how bright it is.</summary>
    double Step(Ember p, double t, double dt) {
      if (flown >= 0) { double q = t - flown; p.X = p.SX + p.VX * q; p.Y = p.SY + p.VY * q + 260 * q * q; return 1 - q / 0.95; }
      if (p.Way != Way.Fall) { var way = p.Order <= Part ? Way.Set : falls ? Way.Fall : Way.Whirl; if (way != p.Way) Go(p, way, true); }
      if (p.Way == Way.Fall) { double q = t - p.Wait; if (q < 0) return 0.9; p.X = p.SX + p.VX * q + Math.Sin(q * 3 + p.R * 9) * 6; p.Y = p.SY + p.VY * q + 170 * q * q; return p.Y > h ? 0 : 0.95 - q * 0.62; }
      double x, y, a;
      if (p.Way == Way.Whirl) {
        // A flat ring that turns around the logo, and gets thinner the more of the logo stands.
        double r = Math.Max(boxW, boxH) * (0.515 + 0.018 * Math.Sin(p.Turn * 3 + t * 0.7) + (p.R - 0.5) * 0.075), turn = p.Turn + t * (0.42 + p.R * 0.3); x = mid.X + Math.Cos(turn) * r; y = mid.Y + Math.Sin(turn) * r; a = 0.34 + 0.3 * Math.Sin(t * 2.4 + p.R * 30);
      } else { x = p.TX; y = p.TY; a = 1; }
      double go = still ? 1 : Math.Max(0, Math.Min(1, (t - p.Wait) / p.Long)), e = go < 0.5 ? 4 * go * go * go : 1 - Math.Pow(-2 * go + 2, 3) / 2, arc = Math.Sin(e * Math.PI);
      if (go < 1) { x = p.SX + (x - p.SX) * e + arc * p.Bend; y = p.SY + (y - p.SY) * e - arc * p.Lift; a = 0.55 + 0.45 * Math.Sin(p.R * 30 + t * 14); }
      else if (p.Way == Way.Set && !still) a = Alive(p, ref x, ref y, t);
      if (!still) Pull(p, x, y, go, dt);
      p.X = x + p.OX; p.Y = y + p.OY; return a;
    }
    /// <summary>What a figure does once it stands.</summary>
    double Alive(Ember p, ref double x, ref double y, double t) {
      double dx = x - mid.X, dy = y - mid.Y;
      switch (figure.Effect) {
        case Effect.Scan: { double band = (((t - since) * 0.55) % 1.35) * (boxH + 60) - 30, far = Math.Abs(dy + boxH / 2 - band); return 0.6 + 0.6 * Math.Max(0, 1 - far / 40) + 0.1 * Math.Sin(t * 6 + p.R * 40); }
        case Effect.Ripple: { double r = Math.Sqrt(dx * dx + dy * dy) + 1, wave = Math.Sin(r * 0.05 - t * 2.6), push = wave * 1.6 * (p.G > 0 ? 1 : 0.15); x += dx / r * push; y += dy / r * push; return p.G > 0 ? 0.45 + 0.55 * Math.Max(0, wave) : 0.85 + 0.15 * Math.Sin(t * 2 + p.R * 9); }
        case Effect.Stars: { bool on = Lit == null || p.G == 0 || Lit.Contains(p.G); double sway = p.G > 0 ? 3 : 0; x += Math.Sin(t * 0.9 + p.G * 2.1) * sway; y += Math.Cos(t * 0.8 + p.G * 1.7) * sway; return on ? 0.76 + 0.26 * Math.Sin(t * 2.2 + p.G * 2 - y * 0.02 + p.R * 3) : 0.13; }
        default: x += Math.Sin(t * 1.3 + p.R * 40) * 0.7; y += Math.Cos(t * 1.1 + p.R * 30) * 0.7; return 0.78 + 0.3 * Math.Sin(t * 2.1 - y * 0.022 + p.R * 5);
      }
    }
    /// <summary>The mouse: they make room for it, and come to it while it is held down. Let go, they spring back.</summary>
    void Pull(Ember p, double x, double y, double go, double dt) {
      double ax = -p.OX * 58 - p.VX * 6.5, ay = -p.OY * 58 - p.VY * 6.5;
      if (Mouse != null && go >= 1) {
        double dx = Mouse.Value.X - (x + p.OX), dy = Mouse.Value.Y - (y + p.OY), r = Math.Sqrt(dx * dx + dy * dy) + 0.01;
        if (Held) { double reach = 330; if (r < reach) { double pull = 11500 * (1 - r / reach) * (0.5 + p.R); ax += dx / r * pull - dy / r * pull * 0.5; ay += dy / r * pull + dx / r * pull * 0.5; } }
        else if (r < 70) { double push = (70 - r) * 52; ax -= dx / r * push; ay -= dy / r * push; }
      }
      p.VX += ax * dt; p.VY += ay * dt; p.OX += p.VX * dt; p.OY += p.VY * dt;
    }

    unsafe void Dot(int* px, int line, int width, int height, double x, double y, double s, int[] c, double a, ref int x0, ref int y0, ref int x1, ref int y1) {
      double half = s * scale / 2, l = x * scale - half, t = y * scale - half, r = l + half * 2, b = t + half * 2; int fx = Math.Max(0, (int)Math.Floor(l)), fy = Math.Max(0, (int)Math.Floor(t)), tx = Math.Min(width, (int)Math.Ceiling(r)), ty = Math.Min(height, (int)Math.Ceiling(b)); if (fx >= tx || fy >= ty) return;
      for (int j = fy; j < ty; j++) {
        double v = Math.Min(j + 1, b) - Math.Max(j, t); int* row = px + j * line;
        for (int i = fx; i < tx; i++) {
          int k = (int)(256 * a * v * (Math.Min(i + 1, r) - Math.Max(i, l))); if (k <= 0) continue; int at = row[i];
          int rest = 256 - (k * 13 >> 4);
          // Mostly laid over what is there and only a little added to it. Added up, red upon red would turn into purple.
          int cb = Math.Min(255, ((at & 255) * rest + c[2] * k) >> 8), cg = Math.Min(255, ((at >> 8 & 255) * rest + c[1] * k) >> 8), cr = Math.Min(255, ((at >> 16 & 255) * rest + c[0] * k) >> 8); row[i] = Math.Max(cr, Math.Max(cg, cb)) << 24 | cr << 16 | cg << 8 | cb;
        }
      }
      if (fx < x0) x0 = fx; if (fy < y0) y0 = fy; if (tx > x1) x1 = tx; if (ty > y1) y1 = ty;
      int gw = Glow.PixelWidth, gx = (int)(x / SOFT), gy = (int)(y / SOFT); if (gx >= 0 && gy >= 0 && gx < gw && gy < Glow.PixelHeight) { int g = (gy * gw + gx) * 3, k = (int)(a * s * s * (c == LIGHT ? 4.2 : 8.5)); soft[g] += c[0] * k; soft[g + 1] += c[1] * k; soft[g + 2] += c[2] * k; }
    }
    /// <summary>The light around the sparks: the same picture, sixteen times smaller and blurred.</summary>
    unsafe void Shine() {
      int gw = Glow.PixelWidth, gh = Glow.PixelHeight; for (int i = 0; i < 2; i++) { Blur(soft, soft2, gw, gh, 3, gw * 3, 5); Blur(soft2, soft, gh, gw, gw * 3, 3, 5); }
      Glow.Lock();
      try {
        int line = Glow.BackBufferStride / 4; int* px = (int*)Glow.BackBuffer;
        for (int y = 0, i = 0; y < gh; y++) for (int x = 0; x < gw; x++, i += 3) {
          int r = soft[i] >> 6, g = soft[i + 1] >> 6, b = soft[i + 2] >> 6, most = Math.Max(r, Math.Max(g, b));
          // All three get weaker together, or a strong light would lose its colour.
          if (most > 150) { r = r * 150 / most; g = g * 150 / most; b = b * 150 / most; most = 150; } px[y * line + x] = most << 24 | r << 16 | g << 8 | b;
        }
        Glow.AddDirtyRect(new Int32Rect(0, 0, gw, gh));
      } finally { Glow.Unlock(); }
    }
    /// <summary>The mean of the neighbours along one direction, for red, green and blue.</summary>
    static void Blur(int[] from, int[] to, int n, int lines, int step, int next, int r) {
      int full = 2 * r + 1;
      for (int l = 0; l < lines; l++) for (int c = 0; c < 3; c++) {
        int o = l * next + c, sum = 0; for (int i = 0; i < Math.Min(r, n); i++) sum += from[o + i * step];
        for (int i = 0; i < n; i++) { if (i + r < n) sum += from[o + (i + r) * step]; if (i - r - 1 >= 0) sum -= from[o + (i - r - 1) * step]; to[o + i * step] = sum / full; }
      }
    }
  }

  static class Figures {
    static readonly Brush RED = Solid(255, 0, 0), LIGHT = Solid(0, 255, 0), WARM = Solid(0, 0, 255);
    static Brush Solid(byte r, byte g, byte b) { var s = new SolidColorBrush(Color.FromRgb(r, g, b)); s.Freeze(); return s; }
    static Pen Line(Brush b, double wide) { return new Pen(b, wide) { StartLineCap = PenLineCap.Round, EndLineCap = PenLineCap.Round, LineJoin = PenLineJoin.Round }; }
    static Geometry Star(double x, double y, double r) {
      var f = new PathFigure { StartPoint = new Point(x, y - r), IsClosed = true };
      for (int i = 0; i < 4; i++) { double b = i * Math.PI / 2 - Math.PI / 4, c = i * Math.PI / 2; f.Segments.Add(new QuadraticBezierSegment(new Point(x + Math.Cos(b) * r * 0.16, y + Math.Sin(b) * r * 0.16), new Point(x + Math.Cos(c) * r, y + Math.Sin(c) * r), false)); }
      return new PathGeometry(new[] { f });
    }
    /// <summary>The coloured parts of the logo, out of its own drawing.</summary>
    public static List<KeyValuePair<string, Geometry>> Parts(string svg) { return Regex.Matches(svg.Substring(svg.LastIndexOf("</g>")), "<path fill=\"([^\"]+)\" d=\"([^\"]+)\"").Cast<Match>().Select(m => new KeyValuePair<string, Geometry>(m.Groups[1].Value, Geometry.Parse(m.Groups[2].Value))).ToList(); }
    public static Figure Logo(string svg) {
      var parts = Parts(svg);
      return new Figure { W = 340, H = 400, Draw = g => { g.PushTransform(new MatrixTransform(0.2353, 0, 0, 0.2353, 51, 2)); foreach (var p in parts) g.DrawGeometry(p.Key.Contains("pl") ? LIGHT : p.Key.Contains("ps") ? WARM : RED, null, p.Value); g.Pop(); } };
    }
    static Geometry Arc(double r, double from, double to) { Func<double, Point> at = a => new Point(200 + Math.Cos(a) * r, 200 + Math.Sin(a) * r); return new PathGeometry(new[] { new PathFigure(at(from), new[] { new ArcSegment(at(to), new Size(r, r), 0, to - from > Math.PI, SweepDirection.Clockwise, true) }, false) }); }
    /// <summary>The destination is locked on. The small star above it is the icon on the desktop.</summary>
    public static readonly Figure Aim = new Figure { Effect = Effect.Stars, Group = (x, y) => x > 312 && y < 96 ? 1 : 0, Draw = g => {
      for (int i = 0; i < 4; i++) { double a = i * Math.PI / 2; g.DrawGeometry(null, Line(RED, 13), Arc(134, a + 0.3, a + Math.PI / 2 - 0.3)); g.DrawLine(Line(LIGHT, 11), new Point(200 + Math.Cos(a) * 108, 200 + Math.Sin(a) * 108), new Point(200 + Math.Cos(a) * 172, 200 + Math.Sin(a) * 172)); }
      g.DrawGeometry(LIGHT, null, Star(200, 200, 74)); g.DrawGeometry(WARM, null, Star(350, 52, 42));
    } };
    /// <summary>All there: the logo, and the ring that turned around it stands still and closed.</summary>
    public static Figure Whole(string svg) {
      var parts = Parts(svg);
      return new Figure { W = 460, H = 460, Draw = g => {
        g.DrawEllipse(null, Line(RED, 9), new Point(230, 230), 218, 218); g.PushTransform(new MatrixTransform(0.212, 0, 0, 0.212, 124, 53)); foreach (var p in parts) g.DrawGeometry(p.Key.Contains("pl") ? LIGHT : p.Key.Contains("ps") ? WARM : RED, null, p.Value); g.Pop();
      } };
    }
    /// <summary>Something is still on.</summary>
    public static readonly Figure On = new Figure { Effect = Effect.Ripple, Group = (x, y) => Math.Sqrt((x - 200) * (x - 200) + (y - 200) * (y - 200)) > 140 ? 1 : 0, Draw = g => {
      g.DrawGeometry(null, Line(RED, 22), Geometry.Parse("M139 126 A96 96 0 1 0 261 126")); g.DrawGeometry(null, Line(LIGHT, 22), Geometry.Parse("M200 84 V190")); g.DrawEllipse(null, Line(WARM, 7), new Point(200, 200), 168, 168);
    } };
    /// <summary>It stopped.</summary>
    public static readonly Figure Stuck = new Figure { Effect = Effect.Fire, Draw = g => { g.DrawGeometry(RED, null, Geometry.Parse("M200 20 C246 86 250 176 212 268 H188 C150 176 154 86 200 20 Z")); g.DrawGeometry(LIGHT, null, Star(200, 336, 50)); } };
    public static readonly Figure Wait = new Figure { Effect = Effect.Scan, Draw = g => { g.DrawRoundedRectangle(RED, null, new Rect(112, 84, 58, 232), 26, 26); g.DrawRoundedRectangle(LIGHT, null, new Rect(230, 84, 58, 232), 26, 26); } };
    public static Figure Written(string text) {
      return new Figure { W = 640, H = 230, Wide = true, Draw = g => {
        double size = 190; FormattedText t; do { t = new FormattedText(text, System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface(Ink.Title, FontStyles.Normal, FontWeights.SemiBold, FontStretches.Normal), size, LIGHT, 1); size -= 4; } while (t.Width > 610 && size > 26);
        var paint = new LinearGradientBrush(Color.FromRgb(0, 255, 0), Color.FromRgb(255, 0, 0), 90); paint.GradientStops[0].Offset = 0.42; paint.GradientStops[1].Offset = 0.62; t.SetForegroundBrush(paint); g.DrawText(t, new Point(320 - t.Width / 2, 118 - t.Height / 2));
      } };
    }
  }
}
