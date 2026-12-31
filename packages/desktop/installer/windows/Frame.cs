// The window around the pages: black, without the frame of Windows, as large as the screen allows.
using System;
using System.Diagnostics;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Shell;

namespace Peruere {
  sealed class Frame : Window {
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int what, ref int value, int size);
    public readonly Stage Stage; readonly Stopwatch clock = Stopwatch.StartNew(); readonly double fit; double last = -1, pause; bool free;
    public Frame(Work work, string broken, string title) {
      Title = title; WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.CanMinimize; Background = Brushes.Black; WindowStartupLocation = WindowStartupLocation.CenterScreen; UseLayoutRounding = false;
      // On a small screen everything gets smaller together.
      var area = SystemParameters.WorkArea; fit = Math.Min(1, Math.Min((area.Width - 16) / Peruere.Stage.W, (area.Height - 16) / Peruere.Stage.H)); Width = Peruere.Stage.W * fit; Height = Peruere.Stage.H * fit;
      using (var s = Assembly.GetExecutingAssembly().GetManifestResourceStream("icon.ico")) Icon = BitmapFrame.Create(s, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
      WindowChrome.SetWindowChrome(this, new WindowChrome { CaptionHeight = 72 * fit, ResizeBorderThickness = new Thickness(0), GlassFrameThickness = new Thickness(0, 0, 0, 1), CornerRadius = new CornerRadius(0), UseAeroCaptionButtons = false });
      bool still = !SystemParameters.ClientAreaAnimation; Stage = new Stage(work, still, 1, broken) { LayoutTransform = new ScaleTransform(fit, fit) }; Content = Stage;
      Stage.Shut = () => Dispatcher.BeginInvoke(new Action(() => { free = true; Close(); })); Stage.Lower = () => WindowState = WindowState.Minimized; Stage.Choose = at => Folders.Choose(new WindowInteropHelper(this).Handle, "Select destination", at);
      TaskbarItemInfo = new TaskbarItemInfo(); Stage.Taskbar = q => { TaskbarItemInfo.ProgressState = q < 0 ? TaskbarItemProgressState.None : TaskbarItemProgressState.Normal; TaskbarItemInfo.ProgressValue = Math.Max(0, q); };
      KeyDown += (a, e) => { if (e.Key == System.Windows.Input.Key.Escape) Stage.Close(); }; Application.Current.SessionEnding += (a, e) => free = true;
      // Without a graphics card that draws for Windows, half as many pictures are enough.
      pause = RenderCapability.Tier >> 16 == 0 ? 0.030 : 0.0145;
      Loaded += (a, e) => { Stage.Scale(PresentationSource.FromVisual(this).CompositionTarget.TransformToDevice.M11 * fit); Stage.Tick(clock.Elapsed.TotalSeconds); Stage.Start(); CompositionTarget.Rendering += Next; if (ShowActivated) Activate(); };
    }
    void Next(object from, EventArgs e) { double now = clock.Elapsed.TotalSeconds; if (now - last < pause || WindowState == WindowState.Minimized && now - last < 0.25) return; last = now; Stage.Tick(now); }
    protected override void OnDpiChanged(DpiScale old, DpiScale now) { base.OnDpiChanged(old, now); Stage.Scale(now.DpiScaleX * fit); }
    protected override void OnSourceInitialized(EventArgs e) {
      base.OnSourceInitialized(e); var h = new WindowInteropHelper(this).Handle;
      // Dark for Windows too, round corners, and an edge of dark crimson, so the black window has an end on a black desktop.
      foreach (var a in new[] { new[] { 20, 1 }, new[] { 33, 2 }, new[] { 34, 0x00190c34 } }) { int value = a[1]; try { DwmSetWindowAttribute(h, a[0], ref value, 4); } catch { /* Windows 10 knows only the first. */ } }
    }
    protected override void OnClosing(System.ComponentModel.CancelEventArgs e) { if (!free) { e.Cancel = true; Stage.Close(); } base.OnClosing(e); }
  }
}
