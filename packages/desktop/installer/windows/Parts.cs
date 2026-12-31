// What the pages are made of: colours, drawings, round buttons, rows with a tick, the number that rolls, and words that light up.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Shapes;

namespace Peruere {
  using Path = System.Windows.Shapes.Path;
  /// <summary>The colours and letters of the black theme (styles.css).</summary>
  static class Ink {
    public static Brush Of(string hex, double part = 1) { var c = (Color)ColorConverter.ConvertFromString(hex); c.A = (byte)Math.Round(255 * part); var b = new SolidColorBrush(c); b.Freeze(); return b; }
    public static readonly Brush White = Of("#ffffff"), Text = Of("#f6f6f8"), Soft = Of("#bcbcc5"), Faint = Of("#92929c"), Crimson = Of("#b5142e"), Up = Of("#c71633"), Line = Of("#e61e3e"), Red = Of("#eb4b64"), Fill = Of("#ffffff", 0.055), Fill2 = Of("#ffffff", 0.1), Fill3 = Of("#ffffff", 0.18), Raise = Of("#0e0e10"), Chosen = Of("#b5142e", 0.24);
    static string Here { get { return "pack://application:,,,/" + Assembly.GetExecutingAssembly().GetName().Name + ";component/fonts/"; } }
    public static readonly FontFamily Title = new FontFamily(new Uri(Here), "./#Outfit, Segoe UI"), Body = new FontFamily(new Uri(Here), "./#Inter, Segoe UI");
    public static string File(string name) { using (var r = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(name))) return r.ReadToEnd(); }
  }

  /// <summary>The drawings of the setup (renderer/src/setup/icons.tsx). Filled ones are strokes of flame, the others lines.</summary>
  static class Draws {
    public const string GO = "M1.600 13.900c4.100-2.900 8.300-3.600 13-2.700-1.200-2.300-2.700-4.500-5.100-6.900 5.500 1.400 9.900 4 12.900 7.800-3.600 3.500-7.700 6.100-13.200 7.600 2.400-2 4.100-3.900 5.300-5.900-4.200-1.100-8.200-1-12.900.1z",
      GET = "M10.500 1.500c2.900 3.600 3.500 7.300 2.700 11.500 2.100-1 4-2.400 6.100-4.600-1.200 4.900-3.500 8.600-6.900 11.300-3.100-3.200-5.400-6.900-6.700-11.700 1.800 2.100 3.500 3.600 5.200 4.700.9-3.700.8-7.100-.4-11.200z M4 21.200c5.300-1.300 10.700-1.300 16 0-5.300 1.100-10.700 1.100-16 0z",
      STAR = "M12 0c1 8 4 11 12 12-8 1-11 4-12 12-1-8-4-11-12-12 8-1 11-4 12-12Z",
      OUT = "M3.200 3.600c5.700 2.100 12 8.400 17.600 16.900-7.900-4.700-14-10.800-17.600-16.900z M20.900 3.300c-2.300 6.300-8.500 12.900-17.300 17.400 4.600-7.700 10.700-13.900 17.300-17.400z",
      TURN = "M19.500 12.400a7.700 7.700 0 1 1-2.300-5.900l2.300 2.200M19.700 3.700v5h-5", TICK = "m5 12.500 4.600 4.600L19 7.500", DISK = "M5 4h14l2.500 9v5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-5zM2.500 13h19M17.500 16.600h.01", OWN = "M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500", TALK = "M4 5h16v11H10l-5 4v-4H4zM8 9h8M8 12h5",
      DESK = "M3 4.500h18v12H3zM9 20.500h6M12 16.500v4M7 8.500h3v3H7z", ALONE = "M12 3l8 3v5.500c0 4.600-3.200 8-8 9.500-4.800-1.500-8-4.900-8-9.500V6zM8.700 12l2.400 2.400 4.300-4.700", NET = "M3 9.500a14 14 0 0 1 4-2.500M21 9.500A14 14 0 0 0 11 5.900M6.500 13.500a9 9 0 0 1 4-2.200M12 19h.01M4 3l16 18", LEAVE = "M6 6l12 12M18 6L6 18", LOWER = "M6 17h12", BOX = "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8";
  }

  /// <summary>Everything that moves hangs on one clock, so it can also be looked at picture by picture.</summary>
  sealed class Motion {
    sealed class Run1 { public double At, Long; public Func<double, double> Ease; public Action<double> Set; public Action Then; }
    readonly List<Run1> runs = new List<Run1>(); readonly List<Action<double>> live = new List<Action<double>>(); public double Now; public bool Still;
    public static double Out(double q) { return 1 - Math.Pow(1 - q, 3.6); } public static double Both(double q) { return q * q * (3 - 2 * q); }
    public void Run(double after, double lasts, Func<double, double> ease, Action<double> set, Action then = null) { if (Still) { set(1); if (then != null) then(); return; } set(0); runs.Add(new Run1 { At = Now + after, Long = lasts, Ease = ease, Set = set, Then = then }); }
    public Action Live(Action<double> each) { live.Add(each); return () => live.Remove(each); }
    public void Tick(double now) {
      double dt = Math.Max(0, Math.Min(0.05, now - Now)); Now = now;
      foreach (var r in runs.ToArray()) { double q = (now - r.At) / r.Long; if (q < 0) continue; r.Set(r.Ease(Math.Min(1, q))); if (q >= 1) { runs.Remove(r); if (r.Then != null) r.Then(); } }
      foreach (var l in live.ToArray()) l(dt);
    }
    public void Clear() { runs.Clear(); }
    /// <summary>A value that follows its goal softly.</summary>
    public static double Near(double from, double to, double dt, double fast) { return from + (to - from) * (1 - Math.Exp(-fast * dt)); }
  }

  static class Make {
    public static TextBlock Words(string text, double size, Brush ink, FontFamily font = null, bool heavy = false, double line = 0) {
      var t = new TextBlock { Text = text, FontSize = size, Foreground = ink, FontFamily = font ?? Ink.Body, FontWeight = heavy ? FontWeights.SemiBold : font == Ink.Title ? FontWeights.Medium : FontWeights.Normal, TextWrapping = TextWrapping.Wrap };
      if (line > 0) { t.LineHeight = line; t.LineStackingStrategy = LineStackingStrategy.BlockLineHeight; } return t;
    }
    public static bool Filled(string d) { return d == Draws.GO || d == Draws.GET || d == Draws.STAR || d == Draws.OUT; }
    public static Path Icon(string d, double size, Brush ink, double wide = 1.6) {
      var p = new Path { Data = Geometry.Parse(d), Width = 24, Height = 24, Stretch = Stretch.None, LayoutTransform = new ScaleTransform(size / 24, size / 24), VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Center };
      if (Filled(d)) p.Fill = ink; else { p.Stroke = ink; p.StrokeThickness = wide; p.StrokeStartLineCap = p.StrokeEndLineCap = PenLineCap.Round; p.StrokeLineJoin = PenLineJoin.Round; } return p;
    }
    static Style Ring(string shape) { return (Style)XamlReader.Parse("<Style xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='Control'><Setter Property='Template'><Setter.Value><ControlTemplate>" + shape + "</ControlTemplate></Setter.Value></Setter></Style>"); }
    /// <summary>A button without the looks of Windows: only what is put into it. `round` is for the ring around it when the keyboard is on it.</summary>
    public static T Bare<T>(string name, bool round) where T : System.Windows.Controls.Primitives.ButtonBase, new() {
      var b = new T { Cursor = Cursors.Hand, Background = Brushes.Transparent, HorizontalContentAlignment = HorizontalAlignment.Stretch, SnapsToDevicePixels = false }; var f = new FrameworkElementFactory(typeof(ContentPresenter));
      b.Template = new ControlTemplate(typeof(T)) { VisualTree = f }; b.FocusVisualStyle = Ring(round ? "<Ellipse Stroke='#e61e3e' StrokeThickness='2' Margin='-5'/>" : "<Rectangle Stroke='#e61e3e' StrokeThickness='2' RadiusX='16' RadiusY='16' Margin='-4'/>");
      AutomationProperties.SetName(b, name); return b;
    }
    public static ToolTip Tip(string text) { return (ToolTip)new ToolTip { Content = Words(text, 13, Ink.Text), Template = (ControlTemplate)XamlReader.Parse("<ControlTemplate xmlns='http://schemas.microsoft.com/winfx/2006/xaml/presentation' TargetType='ToolTip'><Border Background='#1c1c20' CornerRadius='8' Padding='11,7'><ContentPresenter/></Border></ControlTemplate>"), HasDropShadow = false, Placement = System.Windows.Controls.Primitives.PlacementMode.Top, VerticalOffset = -8 }; }
  }

  /// <summary>A round button that is only a drawing. What it does stands in its tooltip, and is read out.</summary>
  sealed class Round : Grid {
    public readonly Button Button; readonly Ellipse disc, light; readonly Path icon; readonly TranslateTransform slide = new TranslateTransform(); readonly RotateTransform turn = new RotateTransform(0); readonly ScaleTransform size = new ScaleTransform(1, 1); readonly double wide; readonly bool main; readonly string draws; double on, press; public bool Busy, Off; double beat;
    public Round(string drawing, string says, double wide, bool main, Action act, bool back = false) {
      this.wide = wide; this.main = main; draws = drawing; Width = Height = wide; Button = Make.Bare<Button>(says, true); Button.ToolTip = Make.Tip(says); Button.IsDefault = main; ToolTipService.SetInitialShowDelay(Button, 250);
      double glow = wide * 2.3; var shine = new RadialGradientBrush { GradientStops = { new GradientStop(Color.FromArgb(150, 0xe6, 0x1e, 0x3e), 0.25), new GradientStop(Color.FromArgb(0, 0xe6, 0x1e, 0x3e), 1) } };
      light = new Ellipse { Width = glow, Height = glow, Margin = new Thickness(-(glow - wide) / 2), Fill = shine, IsHitTestVisible = false, Opacity = 0 };
      disc = new Ellipse { Fill = main ? Ink.Crimson : Ink.Fill2 }; icon = Make.Icon(drawing, wide * (main ? 0.48 : 0.46), Ink.White); icon.RenderTransformOrigin = new Point(0.5, 0.5); icon.RenderTransform = new TransformGroup { Children = { turn, new ScaleTransform(back ? -1 : 1, 1), slide } }; icon.IsHitTestVisible = false;
      var g = new Grid { Width = wide, Height = wide, Children = { disc, icon }, RenderTransformOrigin = new Point(0.5, 0.5), RenderTransform = size }; Button.Content = g; Button.Click += (a, b) => { if (!Busy && !Off) act(); };
      if (main) Children.Add(light); Children.Add(Button); this.back = back;
    }
    readonly bool back;
    /// <summary>Returns true when a spark should leave its edge.</summary>
    public bool Tick(double dt, double now, bool still) {
      bool over = !Off && (Button.IsMouseOver || Button.IsKeyboardFocused); on = Motion.Near(on, over ? 1 : 0, dt, 11); press = Motion.Near(press, Button.IsPressed ? 1 : 0, dt, 26); beat = Motion.Near(beat, Busy ? 1 : 0, dt, 8);
      size.ScaleX = size.ScaleY = 1 + on * 0.06 - press * 0.1; light.Opacity = still ? on * 0.8 : on * 0.75 + (main && !Off ? 0.16 + 0.1 * Math.Sin(now * 1.9) : 0); disc.Fill = main && Off ? Ink.Fill2 : main ? (over ? Ink.Up : Ink.Crimson) : over ? Ink.Fill3 : Ink.Fill2;
      if (draws == Draws.GO) slide.X = on * (back ? -3 : 4); if (draws == Draws.GET) slide.Y = on * 3; if (draws == Draws.STAR || draws == Draws.TURN || draws == Draws.OUT) turn.Angle = on * 90; icon.Opacity = Off ? 0.35 : 1 - beat * (still ? 0.4 : 0.5 + 0.35 * Math.Sin(now * 5.5));
      return main && over && !still;
    }
    public Point Middle(Visual of) { return TransformToAncestor(of).Transform(new Point(wide / 2, wide / 2)); }
  }

  /// <summary>One line with a drawing, words and a box to tick.</summary>
  sealed class Row : Grid {
    public readonly CheckBox Box; readonly Border back; readonly Border square; readonly Path tick, icon; readonly TranslateTransform slide = new TranslateTransform(); double on, over;
    public Row(string drawing, string name, string says, bool ticked, Action<bool> set) {
      Box = Make.Bare<CheckBox>(name + ". " + says, false); Box.IsChecked = ticked; icon = Make.Icon(drawing, 28, Ink.Soft, 1.5);
      tick = Make.Icon(Draws.TICK, 15, Ink.White, 3.4); tick.StrokeDashArray = new DoubleCollection { 6.2, 20 }; square = new Border { Width = 24, Height = 24, CornerRadius = new CornerRadius(7), Child = tick, Background = Ink.Fill2 };
      back = new Border { CornerRadius = new CornerRadius(13), Padding = new Thickness(16, 13, 16, 13), RenderTransform = slide, Child = Line(icon, name, Make.Words(says, 14, Ink.Soft, null, false, 20), square) }; Box.Content = back; Children.Add(Box); on = ticked ? 1 : 0;
      Box.Click += (a, b) => set(Box.IsChecked == true); Tick(0, true);
    }
    public static Grid Line(UIElement icon, string name, UIElement says, UIElement end) {
      var g = new Grid(); foreach (var w in new[] { new GridLength(46), new GridLength(1, GridUnitType.Star), GridLength.Auto }) g.ColumnDefinitions.Add(new ColumnDefinition { Width = w });
      ((FrameworkElement)icon).HorizontalAlignment = HorizontalAlignment.Left; var words = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 14, 0) }; words.Children.Add(Make.Words(name, 16, Ink.White, Ink.Title, true)); if (says != null) words.Children.Add(says);
      Grid.SetColumn(words, 1); g.Children.Add(icon); g.Children.Add(words); if (end != null) { Grid.SetColumn(end, 2); g.Children.Add(end); } return g;
    }
    public void Tick(double dt, bool still) {
      bool ticked = Box.IsChecked == true, hover = Box.IsMouseOver; on = still ? (ticked ? 1 : 0) : Motion.Near(on, ticked ? 1 : 0, dt, 12); over = Motion.Near(over, hover ? 1 : 0, dt, 12); slide.X = -4 * over;
      tick.StrokeDashOffset = 6.2 * (1 - on); tick.Opacity = on > 0.02 ? 1 : 0; square.Background = ticked ? Ink.Crimson : Ink.Fill2; back.Background = ticked ? Ink.Chosen : hover ? Ink.Fill2 : Ink.Fill; icon.Stroke = ticked ? Ink.Red : Ink.Soft;
    }
  }

  /// <summary>The number that rolls like the counter of an old meter.</summary>
  sealed class Count : Canvas {
    const double SIZE = 112, CELL = 70, HIGH = 128, DOWN = 12; readonly TextBlock[,] digits = new TextBlock[3, 2]; readonly Canvas[] cells = new Canvas[3]; readonly TextBlock sign; double shown;
    public Count() {
      Height = HIGH; ClipToBounds = false; var fade = new LinearGradientBrush { StartPoint = new Point(0, 0), EndPoint = new Point(0, 1), GradientStops = { new GradientStop(Colors.Transparent, 0), new GradientStop(Colors.Black, 0.17), new GradientStop(Colors.Black, 0.87), new GradientStop(Colors.Transparent, 1) } }; fade.Freeze();
      for (int i = 0; i < 3; i++) { var c = cells[i] = new Canvas { Width = CELL, Height = HIGH, ClipToBounds = true, OpacityMask = fade, Background = Brushes.Transparent }; for (int k = 0; k < 2; k++) { var t = digits[i, k] = Make.Words("0", SIZE, Ink.White, Ink.Title, true, HIGH); t.Width = CELL; t.TextAlignment = TextAlignment.Center; c.Children.Add(t); } Children.Add(c); }
      sign = Make.Words("%", 46, Ink.Red, Ink.Title, true); Canvas.SetTop(sign, 56); Children.Add(sign); AutomationProperties.SetName(this, "How much is done"); Set(0);
    }
    /// <summary>From 0 to 100.</summary>
    public void Set(double v) {
      shown = v; double carry = Snap(v - Math.Floor(v)); int whole = (int)Math.Floor(v); double at = 0;
      for (int i = 2; i >= 0; i--) {
        int power = i == 2 ? 100 : i == 1 ? 10 : 1; double roll = i == 0 ? carry : whole % power == power - 1 ? carry : 0; int d = whole / power % 10;
        // A place that isn't used yet has no width. It opens while the first number rolls in.
        double open = i == 0 ? 1 : whole >= power ? 1 : whole == power - 1 ? roll : 0; cells[i].Width = CELL * open; cells[i].Opacity = open; Canvas.SetLeft(cells[i], at); at += CELL * open;
        digits[i, 0].Text = d.ToString(); digits[i, 1].Text = ((d + 1) % 10).ToString(); Canvas.SetTop(digits[i, 0], DOWN - roll * HIGH); Canvas.SetTop(digits[i, 1], DOWN + (1 - roll) * HIGH); if (i > 0 && whole < power) digits[i, 0].Opacity = 0; else digits[i, 0].Opacity = 1;
      }
      Canvas.SetLeft(sign, at + 8);
    }
    static double Snap(double f) { return f < 0.45 ? 0 : Motion.Both((f - 0.45) / 0.55); }
    public double Shown { get { return shown; } }
  }
}
