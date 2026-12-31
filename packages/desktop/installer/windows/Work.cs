// What a page may ask to be done: for real, or only played for a look at the pages.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;

namespace Peruere {
  abstract class Work {
    /// <summary>`Found` is the version that lives in `Folder` already. `Need` is what the files take on the disk.</summary>
    public string Version = "", Found, Folder; public long Need; public bool Desk = true, Removes, DataToo, Rest, Play; public long DataSize = -1;
    /// <summary>The modules in the order in which they come, and how many files there are.</summary>
    public List<string> Modules = new List<string>(); public int Files;
    public volatile string Name = ""; public volatile bool Over; public volatile Exception Fault; double done; public double Done { get { return Volatile.Read(ref done); } set { Volatile.Write(ref done, value); } }
    public abstract Spot Look(string folder); public abstract long Free(string folder);
    public abstract bool IsOpen(); public abstract void Leave(); public abstract void End();
    public abstract void Begin(); public abstract void Pause(bool on); public abstract void Stop(); public abstract void Launch(); public virtual void Tick(double dt) { }
    static readonly string[][] BUNDLED = { new[] { "engine", "Model engine" }, new[] { "hearing", "Listening module" }, new[] { "pictures", "Image engine" }, new[] { "speech", "Transcription module" }, new[] { "voice", "Voice module" } };
    /// <summary>Which module a file belongs to. Empty for the few that belong to none.</summary>
    public static string Module(string path) {
      const string small = "resources\\bundled\\"; if (path.StartsWith(small, StringComparison.OrdinalIgnoreCase)) { foreach (var b in BUNDLED) if (path.StartsWith(small + b[0] + "\\", StringComparison.OrdinalIgnoreCase)) return b[1]; return ""; }
      return path.StartsWith("resources\\", StringComparison.OrdinalIgnoreCase) ? "Core system" : "Interface";
    }
    protected void Holds(IEnumerable<string> paths) { foreach (var p in paths) { Files++; var m = Module(p); if (m != "" && !Modules.Contains(m)) Modules.Add(m); } }
    /// <summary>Before 1.0 it is a preview for everybody. 0.1.0 is called 0.1.</summary>
    public static string Short(string version) { return version != null && version.Split('.').Length == 3 && version.EndsWith(".0") ? version.Substring(0, version.Length - 2) : version; }
    public string Edition { get { return (Version.StartsWith("0.") ? "Public Preview " : "Version ") + Short(Version); } }
    /// <summary>Older, the same or newer than what is there: -1, 0, 1.</summary>
    public int Against() { Version a, b; return System.Version.TryParse(Version, out a) && System.Version.TryParse(Found ?? "", out b) ? Math.Sign(a.CompareTo(b)) : string.Equals(Version, Found) ? 0 : 1; }
  }

  sealed class RealWork : Work {
    readonly Cargo cargo; readonly string self; readonly ManualResetEvent goes = new ManualResetEvent(true); CancellationTokenSource stop = new CancellationTokenSource(); readonly int longest;
    public RealWork(Cargo cargo, string self) {
      this.cargo = cargo; this.self = self; Version = cargo.Version; Need = cargo.Total; longest = cargo.Files.Max(f => f.Path.Length); Holds(cargo.Files.Select(f => f.Path)); string folder, version;
      if (Setup.Found(out folder, out version)) { Folder = folder; Found = version; Desk = File.Exists(Places.Desk); } else Folder = Places.Home;
    }
    /// <summary>Moving out of this folder.</summary>
    public RealWork(string folder) { Removes = true; Folder = folder; Version = Found = Setup.VersionIn(folder); ThreadPool.QueueUserWorkItem(_ => DataSize = Places.Data.Sum(d => Setup.Size(d))); }
    public override Spot Look(string folder) { return Setup.Look(folder, Need, longest); } public override long Free(string folder) { return Setup.Free(folder); }
    public override bool IsOpen() { return Programs.From(Folder).Count > 0; } public override void Leave() { Setup.Leave(Folder); } public override void End() { Programs.End(Folder); }
    public override void Begin() {
      Over = false; Fault = null; Done = 0; Name = ""; goes.Set(); stop = new CancellationTokenSource();
      new Thread(() => {
        try { if (Removes) Rest = Setup.Remove(Folder, DataToo, (p, n) => { Done = p; Name = n; }); else Setup.Install(cargo, self, Folder, Desk, goes, stop.Token, (p, n) => { Done = p; Name = n; }); }
        catch (Exception e) { Fault = e; }
        Over = true;
      }) { Priority = ThreadPriority.BelowNormal }.Start();
    }
    public override void Pause(bool on) { if (on) goes.Reset(); else goes.Set(); } public override void Stop() { stop.Cancel(); } public override void Launch() { Setup.Open(Folder); }
  }

  /// <summary>The setup without anything in it. It shows every page and installs nothing.</summary>
  sealed class PlayWork : Work {
    static readonly string[] Names = { "Peruere.exe", "resources\\app\\out\\main\\index.js", "resources\\bundled\\engine\\e.zip", "resources\\bundled\\hearing\\h.onnx", "resources\\bundled\\pictures\\p.dll", "resources\\bundled\\speech\\s.gguf", "resources\\bundled\\voice\\v.bin" };
    public double Lasts = 16, Room = 214e9; public Spot Says = Spot.Free; public bool Open; public Exception Breaks; double t; bool goes, paused, stopped;
    public PlayWork() { Play = true; Version = "0.1.0"; Need = 1210000000; Folder = Places.Home; DataSize = 48600000000; Holds(Names); Files = 498; }
    public override Spot Look(string folder) { return Says; } public override long Free(string folder) { return (long)Room; } public override bool IsOpen() { return Open; } public override void Leave() { } public override void End() { Open = false; }
    public override void Begin() { Over = false; Fault = null; Done = 0; t = 0; goes = true; paused = stopped = false; } public override void Pause(bool on) { paused = on; } public override void Stop() { stopped = true; } public override void Launch() { }
    public override void Tick(double dt) {
      if (!goes || paused && !stopped) return; t += dt; double q = Math.Min(1, t / Lasts); Done = q < 1 ? 0.97 * (q + 0.018 * Math.Sin(q * 26)) : 1; if (Done < 0) Done = 0; Name = Names[(int)Math.Min(Names.Length - 1, q * Names.Length)];
      if (stopped) Fault = new OperationCanceledException(); else if (Breaks != null && q > 0.6) { Fault = Breaks; Breaks = null; } if (stopped || Fault != null || q >= 1) { goes = false; Over = true; }
    }
  }
}
