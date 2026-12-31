// The pages: embers at the left, words at the right, as in the setup inside Peruere that follows.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shapes;

namespace Peruere {
  using Path = System.Windows.Shapes.Path;

  enum Page { None, Hello, Where, Open, Doing, Halt, Fault, Done, Leave, Gone, Broken }

  sealed class Stage : Grid {
    public const double W = 1040, H = 680;
    static readonly string[] TIPS = {
      "Hold the mouse down over the embers.", "Every module can be swapped later: the voice, the models, even the engine.", "Web search is built in, and every answer names its sources.", "On your home network, your phone can use the models of this computer.",
      "A private chat is never written down, and it is gone when the app closes.", "Give it a folder, and it reads and edits the files there. It asks before anything risky.", "Tasks can run every morning, or once next week.",
      "F1 lists everything that works without the mouse.", "Mark a text in any program, press a key, and take the better version.", "Your own models can be added from any folder." };

    readonly Work work; readonly Motion motion = new Motion(); readonly Embers embers; readonly Image sharp = new Image { Stretch = Stretch.Fill }, soft = new Image { Stretch = Stretch.Fill }; readonly Grid host = new Grid(); readonly StackPanel foot = new StackPanel { Orientation = Orientation.Horizontal }; readonly TextBlock note; readonly Path spark; readonly StackPanel noteLine; readonly RotateTransform spin = new RotateTransform(); readonly RectangleGeometry lit = new RectangleGeometry();
    readonly List<Round> rounds = new List<Round>(), window = new List<Round>(); readonly List<Row> rows = new List<Row>(); readonly bool still; readonly Figure logo, whole; readonly string broken;
    Page at; double shown, now, since, tipAt, over = -1, askAt = -1, flyAt = -1; int tip; Count count; TextBlock part, room, place; readonly List<Line> lines = new List<Line>(); int reached; Border folder; Round main; bool openKnown, opened, asking; bool counted;
    /// <summary>What only the window can do.</summary>
    public Action Shut = () => { }, Lower = () => { }; public Func<string, string> Choose = _ => null; public Action<double> Taskbar = _ => { };
    public Page At { get { return at; } } public Embers Embers { get { return embers; } }

    public Stage(Work work, bool still, double dpi, string broken = null) {
      this.work = work; this.still = still; this.broken = broken; motion.Still = still; Width = W; Height = H; Background = Brushes.Black; ClipToBounds = true; UseLayoutRounding = false; TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
      var svg = Ink.File("mark.svg"); logo = Figures.Logo(svg); whole = Figures.Whole(svg); embers = new Embers(still); Scale(dpi);
      var warm = new RadialGradientBrush { GradientStops = { new GradientStop(Color.FromArgb(66, 0xb5, 0x14, 0x2e), 0), new GradientStop(Color.FromArgb(30, 0xb5, 0x14, 0x2e), 0.38), new GradientStop(Color.FromArgb(0, 0xb5, 0x14, 0x2e), 0.76) } };
      Children.Add(new Ellipse { Width = W * 0.66, Height = W * 0.66, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(-W * 0.08, 0, 0, 0), Fill = warm, IsHitTestVisible = false });
      RenderOptions.SetBitmapScalingMode(soft, BitmapScalingMode.Linear); RenderOptions.SetBitmapScalingMode(sharp, BitmapScalingMode.NearestNeighbor); soft.IsHitTestVisible = sharp.IsHitTestVisible = false; Children.Add(soft); Children.Add(sharp);
      host.Width = 446; host.HorizontalAlignment = HorizontalAlignment.Left; host.Margin = new Thickness(W * 0.52, 70, 0, 100); Children.Add(host);
      Children.Add(Mark(svg));
      note = Make.Words("", 14, Ink.Soft, null, false, 21); note.MaxWidth = 380; note.VerticalAlignment = VerticalAlignment.Center; spark = Make.Icon(Draws.STAR, 18, Ink.Line); spark.RenderTransformOrigin = new Point(0.5, 0.5); spark.RenderTransform = spin; spark.Margin = new Thickness(0, 0, 12, 0);
      noteLine = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Bottom, Height = 92, Margin = new Thickness(30, 0, 0, 8), Children = { spark, note } }; Children.Add(noteLine);
      foot.HorizontalAlignment = HorizontalAlignment.Right; foot.VerticalAlignment = VerticalAlignment.Bottom; foot.Height = 92; foot.Margin = new Thickness(0, 0, 56, 12); Children.Add(foot);
      var top = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(0, 20, 22, 0) };
      foreach (var r in new[] { new Round(Draws.LOWER, "Put it away", 34, false, () => Lower()), new Round(Draws.LEAVE, "Close", 34, false, () => Close()) }) { r.Margin = new Thickness(8, 0, 0, 0); r.Button.IsTabStop = false; ((ToolTip)r.Button.ToolTip).Placement = System.Windows.Controls.Primitives.PlacementMode.Bottom; ((ToolTip)r.Button.ToolTip).VerticalOffset = 8; window.Add(r); top.Children.Add(r); } Children.Add(top);
      MouseMove += (a, b) => embers.Mouse = b.GetPosition(this); MouseLeave += (a, b) => { embers.Mouse = null; LetGo(); };
      MouseLeftButtonDown += (a, b) => { var p = b.GetPosition(this); if (p.X < W * 0.52 && p.Y > 76) { embers.Mouse = p; embers.Held = true; } }; MouseLeftButtonUp += (a, b) => LetGo();
    }
    void LetGo() { if (!embers.Held) return; embers.Held = false; if (embers.Mouse != null) embers.Push(embers.Mouse.Value, 300, 760); }
    public void Scale(double dpi) { embers.Fit(W, H, dpi); sharp.Source = embers.Sharp; soft.Source = embers.Glow; }
    public void Start() { Show(broken != null ? Page.Broken : work.Removes ? Page.Leave : Page.Hello); }

    /// <summary>The logo of the setup: it fills with colour the further things are.</summary>
    UIElement Mark(string svg) {
      Func<double, Canvas> drawn = part => {
        var c = new Canvas { Width = 1700, Height = 1700, Opacity = part }; Func<string, Color> hex = s => (Color)ColorConverter.ConvertFromString(s); Color flame = hex("#d41836"), up = hex("#e41a3a");
        foreach (var p in Figures.Parts(svg)) {
          Brush b = p.Key.Contains("pf") ? new LinearGradientBrush { MappingMode = BrushMappingMode.Absolute, StartPoint = new Point(70, 1000), EndPoint = new Point(760, 60), GradientStops = { new GradientStop(flame, 0), new GradientStop(up, 0.3), new GradientStop(hex("#aa132b"), 1) } }
            : p.Key.Contains("pl") ? new LinearGradientBrush { MappingMode = BrushMappingMode.Absolute, StartPoint = new Point(240, 900), EndPoint = new Point(960, 640), GradientStops = { new GradientStop(hex("#f6f1f1"), 0), new GradientStop(hex("#d9d1d2"), 0.45), new GradientStop(hex("#cfc5c7"), 1) } }
            : p.Key.Contains("ps") ? new LinearGradientBrush { MappingMode = BrushMappingMode.Absolute, StartPoint = new Point(360, 1200), EndPoint = new Point(710, 950), GradientStops = { new GradientStop(hex("#9c8d91"), 0), new GradientStop(hex("#6a5a5e"), 1) } } : (Brush)new SolidColorBrush(p.Key.StartsWith("#4") ? hex("#9f1229") : up);
          var path = new Path { Data = p.Value, Fill = b }; Canvas.SetLeft(path, 343); Canvas.SetTop(path, 17); c.Children.Add(path);
        }
        return c;
      };
      var full = drawn(1); full.Clip = lit; var both = new Grid { Children = { drawn(0.28), full } };
      return new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Left, VerticalAlignment = VerticalAlignment.Top, Margin = new Thickness(30, 24, 0, 0), IsHitTestVisible = false, Children = { new Viewbox { Width = 46, Height = 46, Child = both }, With(Make.Words("Peruere", 18, Ink.White, Ink.Title, true), t => { t.Margin = new Thickness(12, 0, 0, 0); t.VerticalAlignment = VerticalAlignment.Center; }) } };
    }
    static T With<T>(T t, Action<T> what) { what(t); return t; }

    // ---- What the pages are put together from ----

    static TextBlock Head(string text) { return With(Make.Words(text, 44, Ink.White, Ink.Title, true, 50), t => t.Margin = new Thickness(0, 0, 0, 14)); }
    static TextBlock Say(string text, double below = 28) { return With(Make.Words(text, 16, Ink.Soft, null, false, 25), t => t.Margin = new Thickness(0, 0, 0, below)); }
    static UIElement Fact(string icon, string name, string says) { return With(Row.Line(Make.Icon(icon, 28, Ink.Red, 1.5), name, Make.Words(says, 14, Ink.Soft, null, false, 20), null), g => g.Margin = new Thickness(0, 0, 0, 20)); }
    /// <summary>A check of the start: dim until its turn comes, then it lights up and gets its tick.</summary>
    UIElement Checked(int turn, string icon, string name, string says) {
      var tick = Make.Icon(Draws.TICK, 19, Ink.Red, 2.6); tick.StrokeDashArray = new DoubleCollection { 8.2, 30 }; var g = Row.Line(Make.Icon(icon, 28, Ink.Red, 1.5), name, Make.Words(says, 14, Ink.Soft, null, false, 20), tick); g.Margin = new Thickness(0, 0, 0, 18);
      motion.Run(1.5 + turn * 0.42, 0.45, Motion.Out, q => { g.Opacity = 0.28 + 0.72 * q; tick.StrokeDashOffset = 8.2 * (1 - q); tick.Opacity = q > 0.01 ? 1 : 0; }, () => { if (!still && tick.IsDescendantOf(this)) { var p = tick.TransformToAncestor(this).Transform(new Point(12, 12)); for (int i = 0; i < 7; i++) embers.Spit(p.X, p.Y, 7); } }); return g;
    }
    /// <summary>Words that are typed, with a block of crimson running ahead.</summary>
    TextBlock Typed(string text, double after, double below) {
      var t = Say(" ", below); var said = new System.Windows.Documents.Run(""); var block = new System.Windows.Documents.Run(still ? "" : "\u2588") { Foreground = Ink.Line, FontSize = 13 }; t.Inlines.Clear(); t.Inlines.Add(said); t.Inlines.Add(block); System.Windows.Automation.AutomationProperties.SetName(t, text);
      motion.Run(after, text.Length * 0.034, q => q, q => said.Text = text.Substring(0, (int)Math.Round(text.Length * q)), () => motion.Run(0.9, 0.5, q => q, q => { if (q >= 1) block.Text = ""; else if (!still) block.Foreground = (int)(q * 4) % 2 == 0 ? Brushes.Transparent : Ink.Line; })); return t;
    }
    /// <summary>One module in the list while it installs.</summary>
    sealed class Line { public TextBlock Name; public Path Tick; public double On, Done; public StackPanel All; }
    UIElement Sequence() {
      lines.Clear(); var page = new StackPanel { Margin = new Thickness(0, 4, 0, 0) };
      foreach (var m in work.Modules.Concat(new[] { "Final checks" })) { var l = new Line { Name = Make.Words(m, 15, Ink.Text, null, false, 26), Tick = Make.Icon(Draws.TICK, 15, Ink.Red, 3) }; l.Tick.Margin = new Thickness(0, 5, 0, 0); l.Tick.StrokeDashArray = new DoubleCollection { 7.2, 30 }; l.Name.Margin = new Thickness(12, 0, 0, 0); l.All = new StackPanel { Orientation = Orientation.Horizontal, Opacity = 0.26, Children = { l.Tick, l.Name } }; lines.Add(l); page.Children.Add(l.All); }
      return page;
    }
    static string Bytes(double n) { return n >= 1e12 ? (n / 1e12).ToString("0.0") + " TB" : n >= 1e10 ? (n / 1e9).ToString("0") + " GB" : n >= 1e9 ? (n / 1e9).ToString("0.0") + " GB" : (n / 1e6).ToString("0") + " MB"; }
    Row Tick(string icon, string name, string says, bool ticked, Action<bool> set) { var r = new Row(icon, name, says, ticked, set); rows.Add(r); return r; }

    void Buttons(params Round[] all) {
      foreach (var r in rounds) foot.Children.Remove(r); rounds.Clear(); main = null; int i = 0;
      foreach (var r in all) { r.Margin = new Thickness(16, 0, 0, 0); r.VerticalAlignment = VerticalAlignment.Center; var turn = new ScaleTransform(1, 1); r.RenderTransformOrigin = new Point(0.5, 0.5); r.RenderTransform = turn; motion.Run(0.12 + 0.08 * i++, 0.5, Motion.Out, q => { turn.ScaleX = turn.ScaleY = 0.4 + 0.6 * q; r.Opacity = q; }); rounds.Add(r); foot.Children.Add(r); if (r.Button.IsDefault) main = r; }
    }
    void Words(params UIElement[] all) {
      foreach (var old in host.Children.Cast<UIElement>().ToList()) { var o = old; o.IsHitTestVisible = false; if (still) host.Children.Remove(o); else motion.Run(0, 0.16, q => q, q => o.Opacity = Math.Min(o.Opacity, 1 - q), () => host.Children.Remove(o)); }
      var page = new StackPanel { VerticalAlignment = VerticalAlignment.Center }; int i = 0;
      foreach (var e in all) {
        page.Children.Add(e); if (still) continue; var u = e; GradientStop a = new GradientStop(Colors.Black, 0), b = new GradientStop(Colors.Transparent, 0); u.OpacityMask = new LinearGradientBrush { StartPoint = new Point(0, 0.42), EndPoint = new Point(1, 0.58), GradientStops = { a, b } };
        motion.Run(0.14 + 0.085 * i++, 0.85, Motion.Out, q => { a.Offset = -0.25 + 1.3 * q; b.Offset = 1.3 * q; }, () => u.OpacityMask = null);
      }
      host.Children.Add(page);
    }
    void Note(string text, bool star) { note.Text = text; spark.Visibility = star ? Visibility.Visible : Visibility.Collapsed; note.Foreground = star ? Ink.Soft : Ink.Faint; }
    string Whose() { return work.Play ? "Demo. Nothing is installed." : work.Edition; }
    static string Windows() { int build; using (var k = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion")) int.TryParse(k == null ? "" : k.GetValue("CurrentBuildNumber") as string, out build); return (build >= 22000 ? "Windows 11" : "Windows 10") + ", 64-bit"; }

    // ---- The pages ----

    public void Show(Page page) {
      at = page; since = now; rows.Clear(); count = null; part = room = null; folder = null; asking = false; askAt = -1; over = -1; Note(Whose(), false); bool update = work.Found != null;
      switch (page) {
        case Page.Hello: {
          embers.Take(logo); int way = update ? work.Against() : 1; string mine = Work.Short(work.Version), theirs = Work.Short(work.Found);
          if (!update) {
            var name = Head("Peruere"); name.FontSize = 66; name.LineHeight = 70; name.Margin = new Thickness(-3, 0, 0, 2); var edition = Make.Words(work.Edition, 22, Ink.Red, Ink.Title, false, 30); edition.Margin = new Thickness(0, 0, 0, 18);
            Words(name, edition, Typed("Setup sequence initiated", 0.55, 26), Checked(0, Draws.BOX, "Package loaded", work.Files + " files, " + Bytes(work.Need)), Checked(1, Draws.DESK, "System compatible", Windows()), Checked(2, Draws.ALONE, "Access granted", "No administrator and no account needed"));
            Buttons(new Round(Draws.GO, "Continue", 66, true, () => Show(Page.Where))); break;
          }
          Words(Head(way > 0 ? "Update ready" : way == 0 ? "Already installed" : "Older version"), Say(way > 0 ? "Version " + theirs + " is installed. This package holds " + mine + "." : way == 0 ? "Version " + mine + " is on this computer. A repair replaces its files." : "Version " + theirs + " is installed, and this package holds " + mine + ". Newer chats may not open in it."),
            Fact(Draws.TALK, "Chats, settings and models", "Not touched"), Fact(Draws.DISK, "Location", Short(work.Folder)));
          Buttons(new Round(way == 0 ? Draws.TURN : Draws.GET, way == 0 ? "Repair" : "Install " + mine, 66, true, Begin)); break;
        }
        case Page.Where: {
          embers.Take(Figures.Aim); embers.Lit = work.Desk ? null : new HashSet<int>(); room = Make.Words("", 14, Ink.Soft, null, false, 20); var name = Make.Words("", 16, Ink.White, Ink.Title, true); name.TextWrapping = TextWrapping.NoWrap; name.TextTrimming = TextTrimming.CharacterEllipsis;
          var words = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 14, 0), Children = { name, room } }; var line = new Grid(); foreach (var w in new[] { new GridLength(46), new GridLength(1, GridUnitType.Star), GridLength.Auto }) line.ColumnDefinitions.Add(new ColumnDefinition { Width = w });
          var disk = Make.Icon(Draws.DISK, 28, Ink.Red, 1.5); disk.HorizontalAlignment = HorizontalAlignment.Left; var pen = Make.Icon(Draws.OWN, 22, Ink.Soft); SetColumn(words, 1); SetColumn(pen, 2); line.Children.Add(disk); line.Children.Add(words); line.Children.Add(pen);
          folder = new Border { CornerRadius = new CornerRadius(13), Background = Ink.Fill, Padding = new Thickness(16, 13, 16, 13), Child = line }; var pick = Make.Bare<Button>("Select another folder", false); pick.Content = folder; pick.ToolTip = Make.Tip("Select another folder"); pick.Margin = new Thickness(0, 0, 0, 9);
          pick.Click += (a, b) => { var chosen = Choose(work.Folder); if (chosen == null) return; work.Folder = Setup.In(chosen); Room(name); embers.Push(embers.Middle, 320, 420); }; pick.MouseEnter += (a, b) => folder.Background = Ink.Fill2; pick.MouseLeave += (a, b) => folder.Background = Ink.Fill;
          Words(Head("Select destination"), place = Say(""), pick, Tick(Draws.DESK, "Desktop icon", "The start menu always gets one.", work.Desk, on => { work.Desk = on; embers.Lit = on ? null : new HashSet<int>(); }));
          Buttons(new Round(Draws.GO, "Back", 48, false, () => Show(Page.Hello), true), new Round(Draws.GET, "Install", 66, true, Begin)); Room(name); break;
        }
        case Page.Open:
          embers.Take(Figures.On); opened = true; openKnown = false; Words(Head("Peruere is running"), Say("It has to close before its files can be replaced. If a task is still active, it asks you first."));
          Buttons(new Round(Draws.GO, "Close it and continue", 66, true, () => { work.Leave(); main.Busy = true; askAt = now; })); break;
        case Page.Doing:
          embers.Take(logo, work.Removes ? 1 : 0, work.Removes); shown = 0; counted = false; reached = 0; count = new Count { Margin = new Thickness(-6, 0, 0, 0) }; part = null; tip = 0; tipAt = now;
          if (work.Removes) { part = Say("Removing files", 0); Words(count, Head("Uninstalling"), part); Buttons(); }
          else { var head = Head("Installing " + Work.Short(work.Version)); head.FontSize = 34; head.LineHeight = 42; Words(count, head, Sequence()); Buttons(new Round(Draws.LEAVE, "Abort", 48, false, Halt)); Note(TIPS[0], true); } break;
        case Page.Halt:
          embers.Take(Figures.Wait); Words(Head("Abort the install?"), Say(update ? "Version " + Work.Short(work.Found) + " stays in place." : "Everything written so far is removed."));
          Buttons(new Round(Draws.OUT, "Abort and clean up", 48, false, () => { work.Stop(); asking = true; main.Busy = true; }), new Round(Draws.GO, "Resume", 66, true, () => { work.Pause(false); double was = shown; int far = reached; Show(Page.Doing); shown = was; reached = far; embers.Take(logo, was); })); break;
        case Page.Fault: {
          embers.Take(Figures.Stuck); var t = work.Fault as Trouble; Words(Head(t != null ? t.Title : work.Removes ? "Uninstall failed" : "Install failed"), Say(t != null ? t.Message : "Windows reported: " + (work.Fault == null ? "" : work.Fault.Message)));
          var again = new Round(Draws.TURN, "Try again", 66, true, Begin); if (work.Removes || update) Buttons(again); else Buttons(new Round(Draws.GO, "Select another folder", 48, false, () => Show(Page.Where), true), again); break;
        }
        case Page.Done:
          embers.Take(whole); embers.Push(embers.Middle, 420, 900); Words(Head(update ? "Update complete" : "Install complete"), Typed("All systems ready", 0.6, 10), Say(update ? "Version " + Work.Short(work.Version) + " is in place. Your chats are where you left them." : "The first launch sets up the name, the look, the voice and the models that fit this computer."));
          Buttons(new Round(Draws.STAR, "Launch Peruere", 66, true, () => { embers.Fly(); foreach (var r in rounds) r.IsHitTestVisible = false; Fade(); flyAt = now; })); break;
        case Page.Leave:
          embers.Take(logo); Words(Head("Uninstall Peruere?"), Say("This removes the program and its icons."), Tick(Draws.TALK, "Delete chats, settings and models", Lost(), work.DataToo, on => work.DataToo = on));
          Buttons(new Round(Draws.OUT, "Uninstall", 66, true, Begin)); break;
        case Page.Gone:
          embers.Take(Figures.Written("Offline")); Words(Head("Uninstall complete"), Say(work.DataToo ? "Chats, settings and models are deleted too." : "Chats, settings and models are kept for the next time:\n" + Places.Data[0], work.Rest ? 14 : 28), work.Rest ? Say("Files that Peruere didn't bring are still in " + work.Folder) : new TextBlock());
          Note("", false); Buttons(new Round(Draws.TICK, "Close", 66, true, () => Shut())); break;
        case Page.Broken:
          embers.Take(Figures.Stuck); Words(Head(Cargo.BROKEN), Say(broken)); Note("", false); Buttons(new Round(Draws.TICK, "Close", 66, true, () => Shut())); break;
      }
      if (main != null) main.Button.Focus(); if (still) foreach (var r in rows) r.Tick(0, true);
    }
    string Lost() { return (work.DataSize >= 0 ? Bytes(work.DataSize) + ". " : "") + "This can't be undone."; }
    void Fade() { foreach (UIElement e in new UIElement[] { host, foot, noteLine }) { var u = e; motion.Run(0, 0.4, q => q, q => u.Opacity = 1 - q); } }

    /// <summary>A long path loses its middle, never its end.</summary>
    static string Short(string path) {
      var all = path.Split('\\').ToList(); int at = 1; Func<string, double> wide = t => new FormattedText(t, System.Globalization.CultureInfo.InvariantCulture, FlowDirection.LeftToRight, new Typeface(Ink.Title, FontStyles.Normal, FontWeights.SemiBold, FontStretches.Normal), 16, Ink.White, 1).Width;
      if (wide(path) <= 318) return path;
      while (all.Count > 3 && wide(string.Join("\\", all.Take(at)) + "\\…\\" + string.Join("\\", all.Skip(at + 1))) > 318) all.RemoveAt(at);
      all[at] = "…"; return string.Join("\\", all);
    }
    /// <summary>Does it fit there? The words under the folder say it, and the way on opens only when it does.</summary>
    void Room(TextBlock name) {
      var spot = work.Look(work.Folder); long free = work.Free(work.Folder); name.Text = Short(work.Folder); name.ToolTip = Make.Tip(work.Folder); string need = Bytes(work.Need);
      room.Text = spot == Spot.Full ? need + " needed, only " + Bytes(free) + " free." : spot == Spot.Taken ? "This folder already holds other files." : spot == Spot.Data ? "The chats and models are kept here. The program needs its own folder." : spot == Spot.Closed ? "Windows only lets an administrator write here." : spot == Spot.Bad ? "It has to be a disk of this computer, and not a folder this deep." : need + " needed, " + Bytes(free) + " free.";
      bool ok = spot == Spot.Free || spot == Spot.Mine; room.Foreground = ok ? Ink.Soft : Ink.Red; main.Off = !ok; place.Text = ok ? "The default works for most. Click it to change it." : "Destination rejected. Select another folder.";
    }

    void Begin() { if (work.Found != null || work.Removes) { if (!opened && work.IsOpen()) { Show(Page.Open); return; } } opened = false; work.Begin(); Show(Page.Doing); }
    void Halt() { if (at != Page.Doing || work.Removes || work.Done > 0.96) return; work.Pause(true); Show(Page.Halt); }
    /// <summary>The cross, Alt F4 and Escape. While files move in it asks first, and while they move out it waits for the end.</summary>
    public bool Close() { if (at == Page.Doing) { Halt(); return false; } if (at == Page.Halt) return false; Shut(); return true; }

    /// <summary>One moment later. Everything on the pages follows from here.</summary>
    public void Tick(double time) {
      double dt = Math.Max(0, Math.Min(0.05, time - now)); now = time; motion.Tick(time); work.Tick(dt); bool update = work.Found != null;
      if (at == Page.Doing) {
        shown = still ? work.Done : work.Over && work.Fault == null ? Math.Min(1, shown + Math.Max(dt * 0.35, (1 - shown) * (1 - Math.Exp(-4 * dt)))) : Math.Max(shown, Motion.Near(shown, work.Done, dt, 3.2));
        embers.Part = work.Removes ? 1 - shown : shown; count.Set(Math.Min(100, shown * 100)); if (!work.Removes) Reach(dt); Taskbar(shown);
        if (work.Over && work.Fault != null) { Taskbar(-1); if (work.Fault is StillOpen) { opened = false; Show(Page.Open); } else if (work.Fault is OperationCanceledException) Shut(); else Show(Page.Fault); }
        else if (work.Over && shown >= 0.9999) { if (!counted) { counted = true; over = now; if (!work.Removes) embers.Push(embers.Middle, 420, 520); } if (now - over > (still ? 0.3 : 1.1)) { Taskbar(-1); Show(work.Removes ? Page.Gone : Page.Done); } }
        else if (!work.Removes && now - tipAt > 7) { tipAt = now; tip = (tip + 1) % TIPS.Length; motion.Run(0, 0.35, q => q, q => noteLine.Opacity = 1 - q, () => { if (at == Page.Doing) note.Text = TIPS[tip]; motion.Run(0, 0.35, q => q, q => noteLine.Opacity = q); }); }
      }
      if (at == Page.Halt && asking && work.Over) { Taskbar(-1); Shut(); }
      if (at == Page.Open && askAt >= 0) {
        if (!openKnown) { openKnown = true; ThreadPool.QueueUserWorkItem(_ => { Thread.Sleep(work.Play ? 0 : 400); try { opened = work.IsOpen(); } catch { opened = true; } openKnown = false; }); }
        if (!opened) { opened = true; Begin(); } else if (now - askAt > 14 && rounds.Count == 1) { var keep = main; Words(Head("Waiting for Peruere"), Say("A task may still be active, or its window has a question for you. The install goes on as soon as it closes.")); Buttons(new Round(Draws.OUT, "Force it to close. Unfinished work is lost", 48, false, () => work.End()), new Round(Draws.GO, "Waiting", 66, true, () => { })); main.Busy = true; }
      }
      if (at == Page.Leave && rows.Count == 1 && work.DataSize >= 0 && !counted) { counted = true; Said(rows[0], Lost()); }
      if (flyAt >= 0 && now - flyAt > (still ? 0 : 0.85)) { flyAt = -1; try { work.Launch(); } catch { /* It is in the start menu as well. */ } Shut(); }
      double full = at == Page.Hello || at == Page.Broken || at == Page.Leave ? 0.08 : at == Page.Where ? 0.22 : at == Page.Done ? 1 : at == Page.Gone ? 0 : work.Removes ? 1 - shown : 0.22 + 0.78 * shown; if (at == Page.Leave) full = 1; mark = Motion.Near(mark, full, dt, 4); lit.Rect = new Rect(0, 1700 * (1 - mark), 1700, 1700 * mark);
      if (!still) { double beat = now % 6 / 6; spin.Angle = beat * 180; }
      foreach (var r in rows) r.Tick(dt, still); foreach (var r in window) r.Tick(dt, now, still);
      foreach (var r in rounds) if (r.Tick(dt, now, still) && random.NextDouble() < 0.4) { var p = r.Middle(this); embers.Spit(p.X, p.Y, 33); }
      embers.Paint(time);
    }
    /// <summary>The list of modules follows the files. The number is a little behind them, so the last tick waits for it.</summary>
    void Reach(double dt) {
      int at = lines.FindIndex(l => l.Name.Text == Work.Module(work.Name)); if (work.Name == "" && work.Done > 0.9 || work.Over && work.Fault == null) at = counted ? lines.Count : lines.Count - 1; reached = Math.Max(reached, at);
      for (int i = 0; i < lines.Count; i++) { var l = lines[i]; l.On = still ? (i <= reached ? 1 : 0) : Motion.Near(l.On, i <= reached ? 1 : 0, dt, 10); l.Done = still ? (i < reached ? 1 : 0) : Motion.Near(l.Done, i < reached ? 1 : 0, dt, 12); l.All.Opacity = 0.26 + 0.74 * l.On; l.Tick.StrokeDashOffset = 7.2 * (1 - l.Done); l.Tick.Opacity = l.Done > 0.02 ? 1 : 0; l.Name.Foreground = i == reached ? Ink.White : Ink.Soft; }
    }
    readonly Random random = new Random(); double mark;
    static void Said(Row row, string text) { var grid = (Grid)((Border)row.Box.Content).Child; ((TextBlock)((StackPanel)grid.Children[1]).Children[1]).Text = text; }
  }
}
