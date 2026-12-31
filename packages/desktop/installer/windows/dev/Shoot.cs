// Pictures of the pages, moment by moment, without a window on the screen.   Shoot.exe <folder> <scene> [every]
using System;
using System.IO;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Peruere {
  static class Shoot {
    static string to; static Stage stage; static double t; const double DPI = 1.5;
    static void Save(string name) { stage.UpdateLayout(); var b = new RenderTargetBitmap((int)(Stage.W * DPI), (int)(Stage.H * DPI), 96 * DPI, 96 * DPI, PixelFormats.Pbgra32); b.Render(stage); var e = new PngBitmapEncoder(); e.Frames.Add(BitmapFrame.Create(b)); using (var f = File.Create(Path.Combine(to, name + ".png"))) e.Save(f); }
    static void Go(double seconds, string film = null, double every = 0) { double end = t + seconds, next = t; while (t < end - 1e-9) { t += 1 / 60.0; stage.Tick(t); if (film != null && t >= next) { next += every; Save(film + "-" + (int)Math.Round(t * 1000)); } } }
    static void Click(int i) { var b = Find(stage, i); b.RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); }
    static System.Windows.Controls.Button Find(DependencyObject at, int i) { var all = new System.Collections.Generic.List<System.Windows.Controls.Button>(); Walk(at, all); return all[all.Count - 1 - i]; }
    static void Walk(DependencyObject at, System.Collections.Generic.List<System.Windows.Controls.Button> all) { for (int k = 0; k < VisualTreeHelper.GetChildrenCount(at); k++) { var c = VisualTreeHelper.GetChild(at, k); var b = c as System.Windows.Controls.Button; if (b != null) all.Add(b); Walk(c, all); } }
    /// <summary>The round button that Enter would press.</summary>
    static void Press() { var all = new System.Collections.Generic.List<System.Windows.Controls.Button>(); Walk(stage, all); all.FindLast(b => b.IsDefault).RaiseEvent(new RoutedEventArgs(System.Windows.Controls.Primitives.ButtonBase.ClickEvent)); }
    static void Open(PlayWork w, bool still = false, string broken = null) { stage = new Stage(w, still, DPI, broken); stage.Measure(new Size(Stage.W, Stage.H)); stage.Arrange(new Rect(0, 0, Stage.W, Stage.H)); stage.UpdateLayout(); t = 0; stage.Tick(0); stage.Start(); stage.UpdateLayout(); }

    [STAThread] static int Main(string[] args) {
      to = args[0]; Directory.CreateDirectory(to); new Application(); Places.Home = "C:\\Users\\Sam\\AppData\\Local\\Programs\\Peruere"; Places.Data = new[] { "C:\\Users\\Sam\\AppData\\Local\\peruere" };
      switch (args[1]) {
        case "new": Open(new PlayWork()); Go(3.4); Save("01-hello"); stage.Show(Page.Where); Go(2.6); Save("02-where"); Click(2); break;
        case "pages":
          Open(new PlayWork()); Go(0.5); Save("a1-rising"); Go(1.3); Save("a1b-typing"); Go(3); Save("a2-hello"); stage.Show(Page.Where); Go(0.55); Save("a3-turning"); Go(2.2); Save("a4-where");
          var w = new PlayWork { Lasts = 9 }; Open(w); Go(1); w.Begin(); stage.Show(Page.Doing); Go(1.2); Save("b1-begin"); Go(3.2); Save("b2-half"); Go(3.4); Save("b3-most"); while (stage.At == Page.Doing && t < 30) Go(0.1); Go(0.25); Save("b4-turn"); Go(2.5); Save("b5-home"); break;
        case "others":
          Open(new PlayWork { Found = "0.0.9" }); Go(3); Save("c1-update"); Open(new PlayWork { Found = "0.1.0" }); Go(3); Save("c2-same"); Open(new PlayWork { Says = Spot.Full, Room = 0.4e9 }); Go(0.5); stage.Show(Page.Where); Go(3); Save("c3-full");
          Open(new PlayWork { Open = true, Found = "0.0.9" }); Go(0.3); stage.Show(Page.Open); Go(3); Save("c4-open"); var h = new PlayWork(); Open(h); h.Begin(); stage.Show(Page.Doing); Go(6); stage.Close(); Go(3); Save("c5-stop"); var f = new PlayWork { Breaks = new Trouble("Disk full", "Free some space, or select a folder on another disk. Nothing was changed."), Lasts = 3 }; Open(f); f.Begin(); stage.Show(Page.Doing); Go(6); Save("c6-fault");
          Open(new PlayWork(), false, Cargo.DAMAGED); Go(3); Save("c7-broken"); break;
        case "leave": var r = new PlayWork { Removes = true, Lasts = 6, Found = "0.1.0" }; Open(r); Go(3); Save("d1-leave"); r.Begin(); stage.Show(Page.Doing); Go(1.6); Save("d2-out"); Go(2.4); Save("d3-out"); while (stage.At == Page.Doing && t < 30) Go(0.1); Go(3); Save("d4-gone"); break;
        case "still": var s = new PlayWork { Lasts = 4 }; Open(s, true); Go(0.4); Save("e1-hello"); stage.Show(Page.Where); Go(0.4); Save("e2-where"); s.Begin(); stage.Show(Page.Doing); Go(2); Save("e3-half"); break;
        case "hold": Open(new PlayWork()); Go(3); stage.Embers.Mouse = new Point(230, 300); stage.Embers.Held = true; Go(0.5); Save("f1-held"); Go(0.7); Save("f2-held"); stage.Embers.Held = false; stage.Embers.Push(new Point(230, 300), 300, 760); Go(0.12); Save("f3-let-go"); Go(1.2); Save("f4-back"); break;
        // The real window, far outside the screen, without the taskbar and without taking the keyboard.
        case "window": {
          Folders.Ready(); var play = new PlayWork { Lasts = 2 }; var win = new Frame(play, null, "Peruere Setup, a look") { WindowStartupLocation = WindowStartupLocation.Manual, Left = -9000, Top = -9000, ShowInTaskbar = false, ShowActivated = false }; stage = win.Stage; int step = 0; var seen = new System.Collections.Generic.List<string>();
          var timer = new System.Windows.Threading.DispatcherTimer { Interval = TimeSpan.FromMilliseconds(700) }; timer.Tick += (a, e) => {
            seen.Add(stage.At.ToString()); step++; if (step == 1) { Save("w1-window"); Console.WriteLine("{0} x {1}, embers {2} wide", win.ActualWidth, win.ActualHeight, stage.Embers.Sharp.PixelWidth); Press(); } else if (step == 2) Press(); else if (step == 3) win.Close(); else if (step == 4) { Save("w2-asked"); Press(); } else if (stage.At == Page.Done && step > 6) { Save("w3-done"); Press(); timer.Stop(); }
            if (step > 20) { Console.WriteLine("it never came to its end"); Environment.Exit(1); } };
          win.Closed += (a, e) => { Console.WriteLine(string.Join(" ", seen)); }; timer.Start(); new System.Windows.Threading.DispatcherTimer(TimeSpan.FromSeconds(25), System.Windows.Threading.DispatcherPriority.Normal, (a, e) => { Console.WriteLine("it didn't close"); Environment.Exit(1); }, win.Dispatcher).Start(); Application.Current.ShutdownMode = ShutdownMode.OnMainWindowClose; return Application.Current.Run(win);
        }
        case "cost": Open(new PlayWork { Lasts = 60 }); Go(2); foreach (var p in new[] { Page.Hello, Page.Where, Page.Doing }) { stage.Show(p); Go(2); var c = System.Diagnostics.Stopwatch.StartNew(); Go(5); Console.WriteLine(p + ": " + (c.Elapsed.TotalMilliseconds / 300).ToString("0.00") + " ms a picture"); } break;
        case "film": double every = double.Parse(args[2], System.Globalization.CultureInfo.InvariantCulture); var m = new PlayWork { Lasts = 7 }; Open(m); Go(3.2, "film", every); stage.Show(Page.Where); Go(2.6, "film", every); m.Begin(); stage.Show(Page.Doing); while (stage.At == Page.Doing && t < 30) Go(every, "film", every); Go(2.8, "film", every); Click(0); Go(0.8, "film", every); break;
      }
      return 0;
    }
  }
}
