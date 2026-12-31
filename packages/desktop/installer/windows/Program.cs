// One program with three uses. With the app behind it: it installs. As "Remove Peruere.exe" beside the list of what was installed: it removes. With neither: it only shows its pages.
//   /S  without a window   /D=<folder>  where to
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;

namespace Peruere {
  static class Program {
    const string TITLE = "Peruere Setup"; const int DONE = 0, WRONG = 1, NOT_THERE = 2, OPEN = 3;
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string kind, string title);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr window, int how);

    [STAThread] public static int Main(string[] args) {
      string self = Assembly.GetExecutingAssembly().Location, here = Path.GetDirectoryName(self), broken = null, to = args.Where(a => a.StartsWith("/D=")).Select(a => a.Substring(3)).FirstOrDefault(), leaves = After(args, "--out"); bool silent = args.Contains("/S"); Cargo cargo = null;
      try { cargo = Cargo.Of(self); if (cargo == null && Cargo.Cut(self)) broken = Cargo.DAMAGED; } catch (Trouble t) { broken = t.Message; }
      if (broken != null && silent) return WRONG;
      if (cargo == null && broken == null && leaves == null && Setup.VersionIn(here) != null) return Aside(self, here, silent);
      bool first; using (new Mutex(true, "Local\\Peruere-Setup", out first)) {
        if (!first) { var other = FindWindow(null, TITLE); if (other != IntPtr.Zero) { ShowWindow(other, 9); SetForegroundWindow(other); } return OPEN; }
        int before; if (int.TryParse(After(args, "--after"), out before)) try { using (var p = Process.GetProcessById(before)) p.WaitForExit(10000); } catch { /* It has ended already. */ }
        if (silent) return leaves != null ? Quietly(leaves, () => Setup.Remove(leaves, false, (a, b) => { })) : cargo == null ? WRONG : In(cargo, self, to);
        Work work = leaves != null ? new RealWork(leaves) : cargo != null ? (Work)new RealWork(cargo, self) : new PlayWork { Removes = args.Contains("--leaving"), Found = args.Contains("--leaving") ? "0.1.0" : null };
        if (to != null && work.Found == null) work.Folder = Setup.In(to);
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose }; app.DispatcherUnhandledException += (a, e) => { e.Handled = true; MessageBox.Show("Something went wrong in this window:\n\n" + e.Exception.Message, TITLE); app.Shutdown(WRONG); };
        return app.Run(new Frame(work, broken, TITLE));
      }
    }
    static string After(string[] args, string name) { int i = Array.IndexOf(args, name); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }

    /// <summary>A program can't delete itself. So a copy of it does the removing, from the folder for things that don't last.</summary>
    static int Aside(string self, string folder, bool silent) {
      foreach (var old in Directory.EnumerateDirectories(Path.GetTempPath(), "peruere-out-*")) try { File.Delete(Path.Combine(old, Places.REMOVER)); Directory.Delete(old); } catch { /* It is still at work. */ }
      var to = Path.Combine(Path.GetTempPath(), "peruere-out-" + Guid.NewGuid().ToString("N").Substring(0, 8)); Directory.CreateDirectory(to); var copy = Path.Combine(to, Places.REMOVER); File.Copy(self, copy);
      using (Process.Start(new ProcessStartInfo(copy, "--out \"" + folder + "\" --after " + Process.GetCurrentProcess().Id + (silent ? " /S" : "")) { UseShellExecute = false, WorkingDirectory = to })) return DONE;
    }
    static int In(Cargo cargo, string self, string to) {
      string folder, version; bool there = Setup.Found(out folder, out version); if (!there) folder = to != null ? Setup.In(to) : Places.Home;
      var spot = Setup.Look(folder, cargo.Total, cargo.Files.Max(f => f.Path.Length)); if (spot != Spot.Free && spot != Spot.Mine) return NOT_THERE;
      return Quietly(folder, () => Setup.Install(cargo, self, folder, there && File.Exists(Places.Desk), new ManualResetEvent(true), CancellationToken.None, (a, b) => { }));
    }
    /// <summary>An open Peruere is asked to close, and gets a minute for it.</summary>
    static int Quietly(string folder, Action what) {
      for (int i = 0; i < 2; i++) try { what(); return DONE; } catch (StillOpen) { if (i > 0) return OPEN; Setup.Leave(folder); for (int s = 0; s < 120 && Programs.From(folder).Count > 0; s++) Thread.Sleep(500); } catch { return WRONG; }
      return OPEN;
    }
  }
}
