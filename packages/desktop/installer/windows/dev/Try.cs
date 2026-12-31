// Moves in, moves on and moves out in a folder made for it. Nothing real is touched: other folders, another key, other links.   Try.exe <empty folder>
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using Microsoft.Win32;

namespace Peruere {
  static class Try {
    static int bad; static string root;
    static void Is(bool ok, string what) { Console.WriteLine((ok ? "ok   " : "NOT  ") + what); if (!ok) bad++; }
    static byte[] Bytes(int n, int seed, bool plain) { var b = new byte[n]; if (plain) new Random(seed).NextBytes(b); else for (int i = 0; i < n; i++) b[i] = (byte)((i / 7 + seed) % 61); return b; }
    static string Make(string version, Dictionary<string, byte[]> files) {
      var src = Path.Combine(root, "src-" + version); foreach (var f in files) { var p = Path.Combine(src, f.Key); Directory.CreateDirectory(Path.GetDirectoryName(p)); File.WriteAllBytes(p, f.Value); }
      var to = Path.Combine(root, "Setup-" + version + ".exe"); Cargo.Write(System.Reflection.Assembly.GetExecutingAssembly().Location, src, files.Keys.ToList(), version, to, 1 << 20, 3); return to;
    }
    static bool Holds(string folder, Dictionary<string, byte[]> files) { return files.All(f => File.Exists(Path.Combine(folder, f.Key)) && File.ReadAllBytes(Path.Combine(folder, f.Key)).SequenceEqual(f.Value)); }
    static void Put(string setup, string folder, bool desk, CancellationToken stop = default(CancellationToken), Action<double, string> tell = null) { Setup.Install(Cargo.Of(setup), setup, folder, desk, new ManualResetEvent(true), stop, tell ?? ((a, b) => { })); }
    static Exception Fails(Action what) { try { what(); return null; } catch (Exception e) { return e; } }

    /// <summary>The same program as the setup, but its places lie in the folder of the test. It hands them on to the copy that removes.</summary>
    static int Really(string[] args) { var at = Environment.GetEnvironmentVariable("PERUERE_TRY"); Places.Key = @"Software\Peruere-Try-" + Path.GetFileName(at); Places.Home = Path.Combine(at, "home", "Peruere"); Places.Menu = Path.Combine(at, "menu", "Peruere.lnk"); Places.Desk = Path.Combine(at, "desk", "Peruere.lnk"); Places.Data = new[] { Path.Combine(at, "data") }; return Program.Main(args); }
    static int Start(string at, string program, string args) { var s = new ProcessStartInfo(program, args) { UseShellExecute = false, CreateNoWindow = true }; s.EnvironmentVariables["PERUERE_TRY"] = at; using (var p = Process.Start(s)) { if (!p.WaitForExit(30000)) { p.Kill(); return -1; } return p.ExitCode; } }
    static void Silently(string one, string two, Dictionary<string, byte[]> old, Dictionary<string, byte[]> next) {
      string at = Path.Combine(root, "silent-" + Process.GetCurrentProcess().Id), home = Path.Combine(at, "home", "Peruere"), other = Path.Combine(at, "other place"); Directory.CreateDirectory(at);
      Is(Start(at, one, "/S \"/D=" + other + "\"") == 0 && Holds(Path.Combine(other, "Peruere"), old) && File.Exists(Path.Combine(at, "menu", "Peruere.lnk")) && !File.Exists(Path.Combine(at, "desk", "Peruere.lnk")), "without a window, into a folder that was named"); Is(Start(at, two, "/S") == 0 && Holds(Path.Combine(other, "Peruere"), next) && !Directory.Exists(home), "the next version finds it there");
      Is(Start(at, Path.Combine(other, "Peruere", Places.REMOVER), "/S") == 0, "the remover hands over to a copy"); for (int i = 0; i < 60 && Directory.Exists(Path.Combine(other, "Peruere")); i++) Thread.Sleep(250); Is(!Directory.Exists(Path.Combine(other, "Peruere")) && !File.Exists(Path.Combine(at, "menu", "Peruere.lnk")), "and the copy removes everything, the remover too");
      Is(Start(at, Path.Combine(root, "torn.exe"), "/S") == 1, "a setup that was cut off says so"); Registry.CurrentUser.DeleteSubKeyTree(@"Software\Peruere-Try-" + Path.GetFileName(at), false);
    }

    [STAThread] static int Main(string[] args) {
      if (Environment.GetEnvironmentVariable("PERUERE_TRY") != null) return Really(args);
      root = Path.GetFullPath(args[0]); Directory.CreateDirectory(root); if (args.Length > 1) { Places.Key = @"Software\Peruere-Try-" + Process.GetCurrentProcess().Id; Places.Menu = Path.Combine(root, "menu", "Peruere.lnk"); Places.Desk = Path.Combine(root, "desk", "Peruere.lnk"); Places.Data = new[] { Path.Combine(root, "data") }; try { return Whole(args[1], args.Length > 2 ? args[2] : null); } finally { Registry.CurrentUser.DeleteSubKeyTree(Places.Key, false); } }
      Places.Key = @"Software\Peruere-Try-" + Process.GetCurrentProcess().Id; Places.Menu = Path.Combine(root, "menu", "Peruere.lnk"); Places.Desk = Path.Combine(root, "desk", "Peruere.lnk"); Places.Data = new[] { Path.Combine(root, "data", "peruere"), Path.Combine(root, "data", "Window") };
      try { All(); } catch (Exception e) { Is(false, "an error nobody expected: " + e); } finally { Registry.CurrentUser.DeleteSubKeyTree(Places.Key, false); }
      Console.WriteLine(bad == 0 ? "all is well" : bad + " went wrong"); return bad;
    }
    /// <summary>A real setup file, moved in and out:   Try.exe <empty folder> <setup file> [the folder it was made from]</summary>
    static int Whole(string setup, string from) {
      string home = Path.Combine(root, "home", "Peruere"); var c = Stopwatch.StartNew(); var cargo = Cargo.Of(setup); Console.WriteLine("{0} files, {1:0.0} MB, in a file of {2:0.0} MB, read in {3} ms", cargo.Files.Count, cargo.Total / 1e6, new FileInfo(setup).Length / 1e6, c.ElapsedMilliseconds);
      c.Restart(); Put(setup, home, true); Console.WriteLine("moved in: {0:0.0} s, most memory {1:0} MB", c.Elapsed.TotalSeconds, Process.GetCurrentProcess().PeakWorkingSet64 / 1e6);
      if (from != null) Is(cargo.Files.All(f => Equal(Path.Combine(from, f.Path), Path.Combine(home, f.Path))) && Directory.GetFiles(home, "*", SearchOption.AllDirectories).Length == cargo.Files.Count + 2, "every file is the same as the one it was made from");
      c.Restart(); Put(setup, home, true); Console.WriteLine("over itself: {0:0.0} s", c.Elapsed.TotalSeconds); c.Restart(); bool rest = Setup.Remove(home, false, (a, b) => { }); Console.WriteLine("moved out: {0:0.0} s", c.Elapsed.TotalSeconds); Is(!rest && !Directory.Exists(home) && !Directory.Exists(home + ".old") && !Directory.Exists(home + ".new"), "nothing is left"); return bad;
    }
    static bool Equal(string a, string b) {
      using (var x = File.OpenRead(a)) using (var y = File.OpenRead(b)) { if (x.Length != y.Length) return false; byte[] p = new byte[1 << 20], q = new byte[1 << 20]; int n; while ((n = x.Read(p, 0, p.Length)) > 0) { int m = 0; while (m < n) { int got = y.Read(q, m, n - m); if (got <= 0) return false; m += got; } for (int i = 0; i < n; i++) if (p[i] != q[i]) return false; } return true; }
    }
    static void All() {
      var me = File.ReadAllBytes(System.Reflection.Assembly.GetExecutingAssembly().Location); string home = Path.Combine(root, "home", "Peruere"), folder, version; const long NEED = 9L << 20;
      var one = new Dictionary<string, byte[]> { { "Peruere.exe", me }, { "resources\\app\\a.js", Bytes(3000000, 1, false) }, { "resources\\bundled\\voice.bin", Bytes(4200000, 2, true) }, { "resources\\empty.txt", new byte[0] }, { "only-in-one\\deep\\x.dat", Bytes(10, 3, true) }, { "zz-empty.txt", new byte[0] } };
      var two = new Dictionary<string, byte[]> { { "Peruere.exe", me }, { "resources\\app\\a.js", Bytes(2500000, 9, false) }, { "resources\\app\\new.js", Bytes(77, 8, false) } };
      string a = Make("1.0.0", one), b = Make("2.0.0", two); var cargo = Cargo.Of(a);
      Is(Cargo.Of(System.Reflection.Assembly.GetExecutingAssembly().Location) == null, "a program without a cargo says so"); Is(cargo.Version == "1.0.0" && cargo.Files.Count == one.Count && cargo.Pieces.Any(p => p.Plain) && cargo.Pieces.Any(p => !p.Plain), "the cargo names its version, files and pieces");
      Is(new FileInfo(a).Length < me.Length + 3000000 / 4 + 4200000 + 70000 + me.Length, "what can be pressed is pressed");

      Is(!Setup.Found(out folder, out version), "nothing is found before"); Is(Setup.Look(home, NEED, 60) == Spot.Free, "a folder that isn't there yet is free"); Is(Setup.In("C:\\x") == "C:\\x\\Peruere" && Setup.In("C:\\peruere\\") == "C:\\peruere", "a chosen folder gets one of our own");
      foreach (var d in Places.Data) { Directory.CreateDirectory(d); File.WriteAllText(Path.Combine(d, "chats.db"), "mine"); }
      Is(Setup.Look(Places.Data[0], NEED, 60) == Spot.Data && Setup.Look(Path.Combine(Places.Data[0], "Peruere"), NEED, 60) == Spot.Data && Setup.Look(Path.GetDirectoryName(Places.Data[0]), NEED, 60) == Spot.Data, "never into, or around, the folder with the chats");
      Is(Setup.Look(root, NEED, 60) == Spot.Data || Setup.Look(root, NEED, 60) == Spot.Taken, "a folder with other things is taken"); Is(Setup.Look("\\\\server\\share\\Peruere", NEED, 60) == Spot.Bad && Setup.Look("C:\\" + new string('x', 200), NEED, 60) == Spot.Bad, "no folder in the network, and none that lies too deep"); Is(Setup.Look(home, long.MaxValue / 2, 60) == Spot.Full, "a full disk is seen before");

      double last = 0; bool back = false; Put(a, home, true, default(CancellationToken), (p, _) => { if (p < last) back = true; last = p; });
      Is(Holds(home, one), "every file is there, byte for byte"); Is(last == 1 && !back, "the number only goes up, to the end"); Is(Links.Of(Places.Menu) == Path.Combine(home, "Peruere.exe") && File.Exists(Places.Desk), "both icons open it");
      Is(Setup.Found(out folder, out version) && folder == home && version == "1.0.0", "it is found again"); Is(File.ReadAllBytes(Path.Combine(home, Places.REMOVER)).SequenceEqual(me), "the remover is the program without the cargo"); Is(Setup.Look(home, NEED, 60) == Spot.Mine, "its folder is its own");

      var stop = new CancellationTokenSource(); var e1 = Fails(() => Put(b, home, false, stop.Token, (p, _) => stop.Cancel())); Is(e1 is OperationCanceledException && Holds(home, one) && !Directory.Exists(home + ".new") && Setup.VersionIn(home) == "1.0.0", "stopped in the middle: the old one stands as it was, nothing is left behind");
      var torn = File.ReadAllBytes(b); torn[me.Length + 40] ^= 255; var t = Path.Combine(root, "torn.exe"); File.WriteAllBytes(t, torn); var e2 = Fails(() => Put(t, home, false)); Is(e2 is Trouble && ((Trouble)e2).Title == Cargo.BROKEN && Holds(home, one) && !Directory.Exists(home + ".new"), "a damaged file is noticed, and changes nothing");
      File.WriteAllBytes(t, File.ReadAllBytes(b).Take(File.ReadAllBytes(b).Length - 5000).ToArray()); Is(Cargo.Of(t) == null && Cargo.Cut(t) && !Cargo.Cut(System.Reflection.Assembly.GetExecutingAssembly().Location), "a file that was cut off is noticed too");
      // A signature goes to the end, at a multiple of eight, and the head of the program says where. So none to seven empty bytes stand before it.
      for (int gap = 0; gap < 8; gap++) {
        var plain = File.ReadAllBytes(b); var room = new byte[plain.Length + gap + 1024]; plain.CopyTo(room, 0); int pe = BitConverter.ToInt32(room, 0x3c); BitConverter.GetBytes(room.Length - 1024).CopyTo(room, pe + 24 + 112 + 32); BitConverter.GetBytes(1024).CopyTo(room, pe + 24 + 112 + 36);
        var signed = Path.Combine(root, "signed.exe"); File.WriteAllBytes(signed, room); var c = Cargo.Of(signed); Is(c != null && c.Version == "2.0.0" && c.Pieces.Count > 0, "a signature behind the files is no hindrance");
      }

      Silently(a, b, one, two);
      File.Copy(Path.Combine(Environment.SystemDirectory, "ping.exe"), Path.Combine(home, "own-ping.exe"));
      using (var p = Process.Start(new ProcessStartInfo(Path.Combine(home, "own-ping.exe"), "-n 60 127.0.0.1") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })) {
        Is(Programs.From(home).Contains(p.Id), "a program that runs from there is seen"); Is(Fails(() => Put(b, home, false)) is StillOpen && Holds(home, one), "nothing is swapped under an open Peruere"); Is(Fails(() => Setup.Remove(home, false, (x, y) => { })) is StillOpen, "nor removed"); Programs.End(home); Is(p.WaitForExit(5000) && Programs.From(home).Count == 0, "it can be ended");
      }
      File.WriteAllText(Path.Combine(home, "resources", "my-note.txt"), "mine"); File.SetAttributes(Path.Combine(home, "resources", "app", "a.js"), FileAttributes.ReadOnly);
      Put(b, home, false); Is(Holds(home, two) && Setup.VersionIn(home) == "2.0.0", "the new version is there"); Is(!File.Exists(Path.Combine(home, "only-in-one", "deep", "x.dat")) && !Directory.Exists(Path.Combine(home, "only-in-one")), "what only the old one had is gone"); Is(File.ReadAllText(Path.Combine(home, "resources", "my-note.txt")) == "mine" && File.Exists(Path.Combine(home, "own-ping.exe")), "what somebody else put there moved along"); Is(!Directory.Exists(home + ".old") && !File.Exists(Places.Desk), "no old folder is left, and the icon nobody wants is gone");

      Directory.Move(home, home + ".old"); Is(Setup.Found(out folder, out version) && Directory.Exists(home) && version == "2.0.0", "the computer went off between the two steps: the old one comes back");
      File.AppendAllText(Path.Combine(home, Places.LIST), "..\\..\\data\\peruere\\chats.db" + Environment.NewLine + Path.Combine(Places.Data[0], "chats.db") + Environment.NewLine);
      File.WriteAllText(Places.Menu.Replace("Peruere.lnk", "Other.lnk"), "x"); var rest = Setup.Remove(home, false, (x, y) => { });
      Is(rest && Directory.GetFiles(home, "*", SearchOption.AllDirectories).Length == 2 && !File.Exists(Path.Combine(home, "Peruere.exe")), "removed, except for what somebody else put there"); Is(Places.Data.All(d => File.Exists(Path.Combine(d, "chats.db"))), "the chats stay, whatever stands in the list"); Is(!File.Exists(Places.Menu) && File.Exists(Places.Menu.Replace("Peruere.lnk", "Other.lnk")), "only our own icon is gone"); Is(Registry.CurrentUser.OpenSubKey(Places.Key) == null, "Windows no longer lists it");
      Is(Fails(() => Setup.Remove(home, false, (x, y) => { })) is Trouble, "a folder without a list is not touched");

      string third = Path.Combine(root, "third", "Peruere"); Put(b, third, true); var outside = Path.Combine(root, "outside"); Directory.CreateDirectory(outside); File.WriteAllText(Path.Combine(outside, "keep.txt"), "keep");
      using (var p = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"), "/c mklink /J \"" + Path.Combine(Places.Data[0], "door") + "\" \"" + outside + "\"") { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true })) p.WaitForExit();
      File.SetAttributes(Path.Combine(Places.Data[0], "chats.db"), FileAttributes.ReadOnly);
      Is(!Setup.Remove(third, true, (x, y) => { }) && !Directory.Exists(third) && Places.Data.All(d => !Directory.Exists(d)), "with the chats, when somebody says so"); Is(File.Exists(Path.Combine(outside, "keep.txt")), "a folder that is only linked from there stays");
    }
  }
}
